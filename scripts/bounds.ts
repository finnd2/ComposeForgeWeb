/**
 * `bounds` — file-size and boundary report.
 *
 * The point is not tidiness. The two biggest files in this repo (InspectorPanel 2 300 LOC,
 * useDocument 1 450 LOC) are where every new feature costs the most and where merge conflicts
 * concentrate. A budget turns "this is getting big" into a number that can be checked, and
 * `--fail` makes it usable in CI once the debt is paid down.
 *
 * Sizes are a *signal*, not a rule: `--fail` is opt-in precisely so the tool is useful while the
 * debt still exists.
 */
import fs from 'node:fs';
import path from 'node:path';
import { BOUNDS, abs, c, readSource, table } from './lib/registry.mjs';

interface Args {
  flags: Record<string, string | boolean>;
  root: string;
}

export default async function bounds({ flags, root }: Args): Promise<number> {
  const json = Boolean(flags.json);
  const fail = Boolean(flags.fail);

  // The configured budgets plus everything else that is large enough to be worth watching.
  const configured = new Map(BOUNDS.map((b) => [b.file, b]));
  const discovered = new Map<string, number>();
  walk(root, 'src', discovered);

  const rows = [...discovered.entries()]
    .map(([file, lines]) => {
      const budget = configured.get(file);
      return {
        file,
        lines,
        max: budget?.max ?? null,
        note: budget?.note ?? '',
        over: budget ? lines > budget.max : false,
      };
    })
    .sort((a, b) => b.lines - a.lines);

  const over = rows.filter((r) => r.over);
  const unbudgeted = rows.filter((r) => r.max === null && r.lines > 400);

  if (json) {
    console.log(JSON.stringify({ rows, over: over.map((r) => r.file), ok: over.length === 0 }, null, 2));
    return fail && over.length > 0 ? 1 : 0;
  }

  console.log('');
  console.log(c.bold('Largest source files') + c.dim('  (budget applies to the files that hurt)'));
  console.log(
    table(
      ['lines', 'budget', 'file'],
      rows.slice(0, 14).map((r) => [
        r.over ? c.red(String(r.lines)) : String(r.lines),
        r.max === null ? c.dim('—') : r.over ? c.red(String(r.max)) : String(r.max),
        r.file,
      ]),
    ),
  );

  if (over.length > 0) {
    console.log('');
    console.log(c.yellow(`${over.length} file(s) over budget:`));
    for (const r of over) {
      console.log(`  ${c.red(r.file)}  ${r.lines}/${r.max}`);
      if (r.note) console.log(`    ${c.dim(r.note)}`);
    }
  }

  if (unbudgeted.length > 0) {
    console.log('');
    console.log(c.dim('Large files without a budget (consider adding one to BOUNDS):'));
    for (const r of unbudgeted) console.log(c.dim(`  ${r.lines}  ${r.file}`));
  }

  console.log('');
  console.log(
    over.length === 0
      ? c.green('Every budgeted file is inside its budget.')
      : c.yellow('Budgets are advisory here; pass --fail in CI once the debt is paid down.'),
  );
  console.log('');

  return fail && over.length > 0 ? 1 : 0;
}

function walk(root: string, rel: string, out: Map<string, number>): void {
  const full = abs(root, rel);
  if (!fs.existsSync(full)) return;
  const stat = fs.statSync(full);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(full)) {
      if (entry === '__snapshots__') continue;
      walk(root, path.join(rel, entry), out);
    }
    return;
  }
  if (!/\.(ts|tsx)$/.test(rel) || /\.test\.(ts|tsx)$/.test(rel)) return;
  const lines = readSource(root, rel).split('\n').length;
  out.set(rel.split(path.sep).join('/'), lines);
}
