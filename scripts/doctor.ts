/**
 * `doctor` — is this checkout healthy?
 *
 * Built because the first action of any session used to be archaeology: check node, check that the
 * dependency tree has not forked, check that the goldens are still the ones we think they are, check
 * that the catalog is complete. That is five commands and a judgement call. This is one command and a
 * verdict.
 *
 * Exit codes: 0 = healthy, 1 = warnings only, 2 = at least one failure.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  BOUNDS,
  abs,
  c,
  checksPassed,
  md5File,
  readSource,
  table,
  widgetCompleteness,
} from './lib/registry.mjs';

interface CheckArgs {
  flags: Record<string, string | boolean>;
  root: string;
  jiti: any;
}

type Status = 'ok' | 'warn' | 'fail';

interface Row {
  name: string;
  status: Status;
  detail: string;
}

const MIN_NODE_MAJOR = 20;

export default async function doctor({ flags, root, jiti }: CheckArgs): Promise<number> {
  const json = Boolean(flags.json);
  const rows: Row[] = [];

  // ── Node ─────────────────────────────────────────────────────────────────────────────
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  rows.push({
    name: 'node',
    status: nodeMajor >= MIN_NODE_MAJOR ? 'ok' : 'fail',
    detail:
      nodeMajor >= MIN_NODE_MAJOR
        ? `v${process.versions.node}`
        : `v${process.versions.node} — needs >= ${MIN_NODE_MAJOR} (Vite 7 / Vitest 5)`,
  });

  // ── Dependencies: the duplicate-toolchain trap ────────────────────────────────────────
  // A second copy of esbuild/vite silently doubles install size and breaks the Windows setup,
  // which is exactly what happened with vitest 2 pinning vite 5.
  const dupes = findDuplicateCopies(root, ['esbuild', 'vite', 'typescript', 'react']);
  rows.push({
    name: 'deps',
    status: dupes.length === 0 ? 'ok' : 'fail',
    detail:
      dupes.length === 0
        ? 'single copy of esbuild, vite, typescript, react'
        : `duplicate copies: ${dupes.join(', ')} — run 'npm dedupe' and pin one major`,
  });

  // ── Catalog + completeness ───────────────────────────────────────────────────────────
  const widgets = await widgetCompleteness(jiti, root);
  const incomplete = widgets.filter((w) => !checksPassed(w));
  rows.push({
    name: 'catalog',
    status: incomplete.length === 0 ? 'ok' : 'fail',
    detail:
      incomplete.length === 0
        ? `${widgets.length} widgets, all registration points present`
        : `${incomplete.length}/${widgets.length} incomplete: ${incomplete
            .map((w) => w.type)
            .join(', ')} — run 'node scripts/run.mjs catalog --gaps'`,
  });

  // ── Golden fingerprint ───────────────────────────────────────────────────────────────
  const goldenPath = abs(root, 'src/core/__snapshots__/emitter.golden.test.ts.snap');
  const golden = await md5File(goldenPath);
  rows.push({
    name: 'goldens',
    status: golden ? 'ok' : 'fail',
    detail: golden
      ? `${path.basename(goldenPath)} md5 ${golden}`
      : 'golden snapshot missing — run `npm test` to regenerate, then review the diff',
  });

  // ── Bounds ───────────────────────────────────────────────────────────────────────────
  const over = BOUNDS.map((b) => ({
    ...b,
    lines: lineCount(root, b.file),
  })).filter((b) => b.lines > b.max);
  rows.push({
    name: 'bounds',
    status: over.length === 0 ? 'ok' : 'warn',
    detail:
      over.length === 0
        ? 'all files inside their size budget'
        : `${over.length} file(s) over budget: ${over
            .map((b) => `${path.basename(b.file)} ${b.lines}/${b.max}`)
            .join(', ')} — run 'node scripts/run.mjs bounds' for the split hints`,
  });

  // ── i18n ────────────────────────────────────────────────────────────────────────────
  const i18n = i18nStatus(root);
  rows.push(i18n);

  // ── Working tree ────────────────────────────────────────────────────────────────────
  const gitState = await gitStatus(root);
  rows.push({
    name: 'git',
    status: gitState ? 'ok' : 'warn',
    detail: gitState ?? 'not a git checkout (or git unavailable)',
  });

  const failures = rows.filter((r) => r.status === 'fail').length;
  const warnings = rows.filter((r) => r.status === 'warn').length;

  if (json) {
    console.log(
      JSON.stringify(
        {
          ok: failures === 0,
          failures,
          warnings,
          checks: rows,
          widgets: widgets.length,
          goldenMd5: golden,
        },
        null,
        2,
      ),
    );
  } else {
    const icon: Record<Status, string> = {
      ok: c.green('✔'),
      warn: c.yellow('!'),
      fail: c.red('✘'),
    };
    console.log('');
    console.log(c.bold('ComposeForge doctor'));
    console.log(
      table(
        ['', 'check', 'detail'],
        rows.map((r) => [icon[r.status], r.name, r.detail]),
      ),
    );
    console.log('');
    console.log(
      failures === 0
        ? c.green(`Healthy${warnings ? ` (${warnings} warning${warnings === 1 ? '' : 's'})` : ''}.`)
        : c.red(`${failures} check(s) failed — see the messages above.`),
    );
    console.log('');
  }

  return failures > 0 ? 2 : warnings > 0 ? 1 : 0;
}

function lineCount(root: string, relative: string): number {
  const source = readSource(root, relative);
  if (!source) return 0;
  return source.split('\n').length;
}

function findDuplicateCopies(root: string, packages: string[]): string[] {
  const found: string[] = [];
  for (const name of packages) {
    const copies: string[] = [];
    walkForPackage(root, name, copies, 0);
    if (copies.length > 1) found.push(`${name} ×${copies.length}`);
  }
  return found;
}

function walkForPackage(dir: string, name: string, out: string[], depth: number): void {
  if (depth > 8) return;
  const candidate = path.join(dir, 'node_modules', name, 'package.json');
  if (fs.existsSync(candidate)) {
    out.push(candidate);
    // A nested copy inside its own node_modules can still exist — keep walking one level down.
    walkForPackage(path.join(dir, 'node_modules', name), name, out, depth + 1);
    return;
  }
  const nm = path.join(dir, 'node_modules');
  if (!fs.existsSync(nm) || depth > 4) return;
  for (const entry of fs.readdirSync(nm)) {
    if (entry.startsWith('.')) continue;
    walkForPackage(path.join(nm, entry), name, out, depth + 1);
  }
}

function i18nStatus(root: string): Row {
  const en = readSource(root, 'src/i18n/en.ts');
  const de = readSource(root, 'src/i18n/de.ts');
  if (!en || !de) {
    return { name: 'i18n', status: 'fail', detail: 'locale catalogs missing (src/i18n/en.ts, de.ts)' };
  }
  const keys = (source: string) =>
    new Set(Array.from(source.matchAll(/^\s*'([a-zA-Z0-9_.]+)':/gm), (m) => m[1]));
  const enKeys = keys(en);
  const deKeys = keys(de);
  const missingDe = [...enKeys].filter((k) => !deKeys.has(k));
  const extraDe = [...deKeys].filter((k) => !enKeys.has(k));
  if (missingDe.length === 0 && extraDe.length === 0) {
    return { name: 'i18n', status: 'ok', detail: `${enKeys.size} keys, en/de in parity` };
  }
  return {
    name: 'i18n',
    status: 'fail',
    detail: `parity broken: ${missingDe.length} missing in de, ${extraDe.length} unknown in de — run npm run i18n:check`,
  };
}

async function gitStatus(root: string): Promise<string | null> {
  try {
    const { execFileSync } = await import('node:child_process');
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' });
    const count = dirty.split('\n').filter(Boolean).length;
    return `${branch}, ${count === 0 ? 'clean' : `${count} uncommitted file(s)`}`;
  } catch {
    return null;
  }
}
