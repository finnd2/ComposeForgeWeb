/**
 * `check-exports` — documentation that cannot rot.
 *
 * Two-way check against `docs/API.md`:
 *   • every exported symbol from `src/core/*` must be documented, and
 *   • every documented symbol must still exist.
 *
 * This is the same principle as the golden files: the guard is a test, not a habit. An agent (or a
 * human) adding a public function now gets an actionable reminder instead of silently growing an
 * undocumented surface that the next refactor cannot safely touch.
 *
 * `--write` regenerates the symbol index in place, preserving hand-written prose sections.
 */
import fs from 'node:fs';
import path from 'node:path';
import { abs, c, table } from './lib/registry.mjs';

interface Args {
  flags: Record<string, string | boolean>;
  root: string;
}

const API_DOC = 'docs/API.md';
const SCAN_DIRS = ['src/core'];
const SCAN_FILES = ['src/hooks/useDocument.ts'];

/** Symbols that are exported only for tests or barrelling and would be noise in a public API doc. */
const IGNORED = new Set(['default', 'WIDGET_MAP', 'BLOCK_MAP']);

export default async function checkExports({ flags, root }: Args): Promise<number> {
  const symbols = collectSymbols(root);
  const existing = fs.existsSync(abs(root, API_DOC)) ? fs.readFileSync(abs(root, API_DOC), 'utf8') : '';
  const documented = documentedSymbols(existing);

  if (flags.write) {
    fs.mkdirSync(abs(root, 'docs'), { recursive: true });
    fs.writeFileSync(abs(root, API_DOC), renderDoc(symbols, existing));
    console.log(c.green(`Wrote ${API_DOC} — ${symbols.length} exported symbols indexed.`));
    console.log(c.dim('Hand-written sections outside the index marker were preserved.'));
    return 0;
  }

  const undocumented = symbols.filter((s) => !documented.has(s.name));
  const stale = [...documented].filter((name) => !symbols.some((s) => s.name === name));

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok: undocumented.length === 0 && stale.length === 0,
          symbols: symbols.length,
          undocumented: undocumented.map((s) => s.name),
          stale,
        },
        null,
        2,
      ),
    );
    return undocumented.length === 0 && stale.length === 0 ? 0 : 1;
  }

  console.log('');
  console.log(c.bold('API surface check'));
  console.log(`  ${symbols.length} exported symbols in core, ${documented.size} documented`);
  console.log('');

  if (undocumented.length === 0 && stale.length === 0) {
    console.log(c.green(`Every exported symbol is documented in ${API_DOC}.`));
    console.log('');
    return 0;
  }

  if (undocumented.length > 0) {
    console.log(c.red(`${undocumented.length} undocumented export(s):`));
    console.log(
      table(
        ['symbol', 'file', 'line'],
        undocumented.map((s) => [s.name, s.file, s.line]),
      ),
    );
    console.log('');
    console.log('  Fix: add the symbol to the index table in docs/API.md, or run');
    console.log('       node scripts/run.mjs check-exports --write');
    console.log('');
  }

  if (stale.length > 0) {
    console.log(c.red(`${stale.length} documented symbol(s) no longer exist:`));
    for (const name of stale) console.log(`    ${name}`);
    console.log('');
    console.log('  Fix: remove them from docs/API.md — a doc that names a deleted function is worse');
    console.log('       than no doc, because it is trusted.');
    console.log('');
  }

  return 1;
}

interface SymbolEntry {
  name: string;
  kind: string;
  file: string;
  line: number;
}

/**
 * Light regex extraction. A TS parser here would be more correct and far less useful: the goal is to
 * catch *forgotten registration*, and an exported symbol that a regex misses is a symbol the compiler
 * would also have caught through its import.
 */
function collectSymbols(root: string): SymbolEntry[] {
  const files: string[] = [];
  const walk = (rel: string) => {
    const full = abs(root, rel);
    if (!fs.existsSync(full)) return;
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(full)) {
        if (entry.startsWith('.') || entry === '__snapshots__' || entry === '__fixtures__') continue;
        walk(path.join(rel, entry));
      }
      return;
    }
    if (!/\.(ts|tsx)$/.test(rel)) return;
    if (/\.test\.(ts|tsx)$/.test(rel)) return;
    files.push(rel);
  };
  for (const dir of SCAN_DIRS) walk(dir);
  for (const file of SCAN_FILES) files.push(file);

  const out: SymbolEntry[] = [];
  for (const file of files) {
    const source = fs.readFileSync(abs(root, file), 'utf8');
    const lines = source.split('\n');
    lines.forEach((line, i) => {
      // `export function x`, `export const x`, `export interface X`, `export type X`, `export class X`
      const m = /^export\s+(?:async\s+)?(?:const|let|function|class|interface|type|enum)\s+([A-Za-z0-9_]+)/.exec(
        line,
      );
      if (m && !IGNORED.has(m[1])) {
        out.push({ name: m[1], kind: m[0].split(/\s+/)[1], file, line: i + 1 });
        return;
      }
      // `export { a, b, c } from './x'` — barrel re-exports count once per name.
      const barrel = /^export\s+(?:type\s+)?\{([^}]+)\}/.exec(line);
      if (barrel) {
        for (const raw of barrel[1].split(',')) {
          const name = raw.trim().split(/\s+as\s+/).pop()?.trim();
          if (name && !IGNORED.has(name) && /^[A-Za-z0-9_]+$/.test(name)) {
            out.push({ name, kind: 're-export', file, line: i + 1 });
          }
        }
      }
    });
  }

  // De-duplicate by name, keeping the first (implementation) sighting.
  const seen = new Set<string>();
  return out.filter((s) => (seen.has(s.name) ? false : (seen.add(s.name), true)));
}

/** Symbols listed in the generated index table: `| \`name\` | kind | file |`. */
function documentedSymbols(doc: string): Set<string> {
  const names = new Set<string>();
  for (const m of doc.matchAll(/^\|\s*`([A-Za-z0-9_]+)`\s*\|/gm)) names.add(m[1]);
  return names;
}

const INDEX_START = '<!-- api-index:start -->';
const INDEX_END = '<!-- api-index:end -->';

function renderDoc(symbols: SymbolEntry[], existing: string): string {
  const rows = symbols
    .slice()
    .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
    .map((s) => `| \`${s.name}\` | ${s.kind} | \`${s.file}\` |`);

  const index = [INDEX_START, '| Symbol | Kind | Declared in |', '| --- | --- | --- |', ...rows, INDEX_END].join(
    '\n',
  );

  if (existing.includes(INDEX_START) && existing.includes(INDEX_END)) {
    const start = existing.indexOf(INDEX_START);
    const end = existing.indexOf(INDEX_END) + INDEX_END.length;
    return existing.slice(0, start) + index + existing.slice(end);
  }

  const header = [
    '# Core API surface',
    '',
    'Generated by `node scripts/run.mjs check-exports --write`; verified by `check-exports` in CI.',
    'A symbol that is exported from `src/core` and missing here fails the check, and a symbol listed',
    'here that no longer exists fails it too — so this file cannot silently drift from the code.',
    '',
    'Ignore list (exported for barrelling, not part of the documented surface): `WIDGET_MAP`, `BLOCK_MAP`.',
    '',
  ].join('\n');

  return `${header}\n${index}\n`;
}
