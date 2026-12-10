/**
 * `i18n-check` — locale parity plus a census of untranslated UI literals.
 *
 * `vitest run src/i18n` already proves key parity. What this adds is the *other* half of the
 * problem: how many user-visible German literals still live outside the catalog, and where. That
 * number (129 at the time of writing) is the P1 backlog item, and a census is the only way to see it
 * shrink.
 *
 * Literal detection is deliberately heuristic: it looks for JSX text nodes and string props in
 * `src/components` and `src/App.tsx`, minus the catalog and minus obvious non-UI strings (class
 * names, colours, keys). False positives are acceptable; a wrong *total* is not, so the categories
 * are printed separately.
 */
import fs from 'node:fs';
import path from 'node:path';
import { abs, c, readSource, table } from './lib/registry.mjs';

interface Args {
  flags: Record<string, string | boolean>;
  root: string;
}

/** Attribute names whose string values are user-visible. */
const UI_PROPS = ['label', 'title', 'placeholder', 'aria-label', 'alt'];

/** German-specific signals: umlauts, sharp s, or common German function words. */
const GERMAN_HINTS = /[äöüÄÖÜß]|\b(der|die|das|und|für|nicht|kein|eine?|wird|sind|bitte|projekt|element|screen|zustand|breite|höhe)\b/i;

export default async function i18nCheck({ flags, root }: Args): Promise<number> {
  const json = Boolean(flags.json);
  const parity = keyParity(root);
  const findings = scanLiterals(root);

  const byFile = new Map<string, number>();
  for (const f of findings) byFile.set(f.file, (byFile.get(f.file) ?? 0) + 1);

  if (json) {
    console.log(
      JSON.stringify(
        {
          ok: parity.ok,
          parity,
          literals: findings.length,
          byFile: Object.fromEntries(byFile),
          findings,
        },
        null,
        2,
      ),
    );
    return parity.ok ? 0 : 1;
  }

  console.log('');
  console.log(c.bold('i18n status'));
  console.log(
    `  en: ${parity.en} keys   de: ${parity.de} keys   ${parity.ok ? c.green('in parity') : c.red('PARITY BROKEN')}`,
  );
  if (!parity.ok) {
    if (parity.missingDe.length) console.log(c.red(`    missing in de: ${parity.missingDe.join(', ')}`));
    if (parity.unknownDe.length) console.log(c.red(`    unknown in de: ${parity.unknownDe.join(', ')}`));
  }

  console.log('');
  console.log(c.bold('UI literals still outside the catalog'));
  if (findings.length === 0) {
    console.log(c.green('  none — every user-visible string goes through t().'));
  } else {
    console.log(
      table(
        ['count', 'file'],
        [...byFile.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([file, n]) => [n, file]),
      ),
    );
    console.log('');
    console.log(
      c.yellow(
        `  ${findings.length} literal(s) in ${byFile.size} file(s). This is the P1 sweep backlog —` +
          ' mechanical work, best done after the binding refactor so fewer files change twice.',
      ),
    );
    const german = findings.filter((f) => GERMAN_HINTS.test(f.text));
    if (german.length > 0) {
      console.log('');
      console.log(c.dim(`  ${german.length} look German-specific (require translation, not just extraction):`));
      for (const f of german.slice(0, 8)) {
        console.log(c.dim(`    ${f.file}:${f.line}  ${f.text.slice(0, 60)}`));
      }
      if (german.length > 8) console.log(c.dim(`    … and ${german.length - 8} more (--json for all)`));
    }
  }
  console.log('');

  return parity.ok ? 0 : 1;
}

function keyParity(root: string) {
  const read = (file: string) =>
    new Set(
      Array.from(readSource(root, file).matchAll(/^\s*'([a-zA-Z0-9_.]+)':/gm), (m) => m[1]),
    );
  const en = read('src/i18n/en.ts');
  const de = read('src/i18n/de.ts');
  const missingDe = [...en].filter((k) => !de.has(k));
  const unknownDe = [...de].filter((k) => !en.has(k));
  return {
    ok: missingDe.length === 0 && unknownDe.length === 0 && en.size > 0,
    en: en.size,
    de: de.size,
    missingDe,
    unknownDe,
  };
}

interface Literal {
  file: string;
  line: number;
  text: string;
}

function scanLiterals(root: string): Literal[] {
  const files: string[] = [];
  const walk = (rel: string) => {
    const full = abs(root, rel);
    if (!fs.existsSync(full)) return;
    if (fs.statSync(full).isDirectory()) {
      for (const entry of fs.readdirSync(full)) walk(path.join(rel, entry));
      return;
    }
    if (!/\.tsx$/.test(rel) || /\.test\.tsx$/.test(rel)) return;
    files.push(rel.split(path.sep).join('/'));
  };
  walk('src/components');
  if (fs.existsSync(abs(root, 'src/App.tsx'))) files.push('src/App.tsx');

  const out: Literal[] = [];
  for (const file of files) {
    const lines = readSource(root, file).split('\n');
    lines.forEach((line, i) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;

      // JSX text nodes: `>Text<` on one line, at least two letters, no braces or tag characters.
      for (const m of line.matchAll(/>\s*([A-Za-zÄÖÜäöüß][^<>{}\n]{2,60})\s*</g)) {
        const text = m[1].trim();
        if (isNoise(text)) continue;
        out.push({ file, line: i + 1, text });
      }

      // User-facing props with a literal string value.
      for (const prop of UI_PROPS) {
        const re = new RegExp(`\\b${prop}=["']([^"']{2,80})["']`, 'g');
        for (const m of line.matchAll(re)) {
          if (isNoise(m[1])) continue;
          out.push({ file, line: i + 1, text: `${prop}="${m[1]}"` });
        }
      }
    });
  }
  return out;
}

function isNoise(text: string): boolean {
  if (!/[A-Za-zÄÖÜäöüß]{2}/.test(text)) return true;
  // Class names, Tailwind utilities, colours, keys and technical tokens are not UI copy.
  if (/^[a-z0-9-]+(\s+[a-z0-9:/-]+)+$/.test(text)) return true;
  if (/^#[0-9a-f]{3,8}$/i.test(text)) return true;
  if (/^(px|py|w|h|text|bg|border|flex|grid|gap|rounded|font|opacity|hover|focus)[-:]/.test(text)) return true;
  if (text.includes('${') || text.includes('{{')) return true;
  return false;
}
