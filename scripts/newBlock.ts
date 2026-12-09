/**
 * `new-block <type>` — scaffold a logic block.
 *
 * Blocks have two registration points (catalog + fixture coverage via `BLOCK_DEFS`), and the
 * checklist is smaller than a widget's. The value here is the *shape*: the generated stub shows the
 * four things a block must decide (params, imports, prelude, event lines) and refuses to emit a
 * fragment that references a variable it did not declare.
 */
import fs from 'node:fs';
import { abs, c, readSource, WIDGET_POINTS } from './lib/registry.mjs';
import { BLOCK_POINTS } from './lib/registry.mjs';

interface Args {
  flags: Record<string, string | boolean>;
  positional: string[];
  root: string;
}

export default async function newBlock({ flags, positional, root }: Args): Promise<number> {
  const rawType = positional[0];
  if (!rawType) {
    console.error(
      'Usage: node scripts/run.mjs new-block <type> --label="…" [--category=Logik] [--params=name,value]\n' +
        '       [--dry-run] [--json]',
    );
    return 2;
  }
  if (!/^[a-z][a-z0-9_]*$/.test(rawType)) {
    console.error(`Invalid block type "${rawType}": lowercase letters, digits and underscores.`);
    return 2;
  }

  const source = readSource(root, BLOCK_POINTS.catalog);
  if (!source) {
    console.error(`${BLOCK_POINTS.catalog} not found — the registration points moved.`);
    return 2;
  }
  const existing = Array.from(source.matchAll(/^ {4}type: '([^']+)'/gm), (m) => m[1]);
  if (existing.includes(rawType)) {
    console.error(`Block "${rawType}" already exists (${existing.length} blocks registered).`);
    return 2;
  }

  const str = (v: unknown, fallback: string) => (typeof v === 'string' && v ? v : fallback);
  const label = str(flags.label, rawType);
  const category = str(flags.category, 'Logik');
  const paramKeys = str(flags.params, 'name,value')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const description = str(flags.description, `${label} — generated stub, describe the effect here.`);

  const edit = insertBlock(source, { rawType, label, category, description, paramKeys });

  if (flags.json) {
    console.log(JSON.stringify({ type: rawType, label, category, params: paramKeys, file: BLOCK_POINTS.catalog }, null, 2));
    if (flags['dry-run']) return 0;
  } else {
    console.log('');
    console.log(c.bold(`New logic block: ${rawType}`) + c.dim(`  (${label}, ${category})`));
    console.log(`  ${c.green('+')} ${BLOCK_POINTS.catalog}  ${c.dim('catalog entry + emit stub')}`);
    console.log('');
  }

  if (flags['dry-run']) {
    console.log(edit);
    console.log(c.yellow('Dry run: nothing was written.'));
    console.log('');
    return 0;
  }

  fs.writeFileSync(abs(root, BLOCK_POINTS.catalog), edit);
  console.log(c.green('Applied.'));
  console.log('');
  console.log(`  1. Implement the effect in \`${rawType}\` in ${BLOCK_POINTS.catalog}.`);
  console.log('  2. `npx vitest run -u src/core/emitter.golden.test.ts` to review the new Kotlin.');
  console.log('  3. `npx tsc --noEmit && npx vitest run` and `node scripts/run.mjs doctor`.');
  console.log('');
  return 0;
}

function insertBlock(
  source: string,
  spec: { rawType: string; label: string; category: string; description: string; paramKeys: string[] },
): string {
  const defaults = spec.paramKeys.map((p) => `${p}: ''`).join(', ');
  const entry = `  {
    type: '${spec.rawType}',
    label: ${JSON.stringify(spec.label)},
    category: '${spec.category}',
    description: ${JSON.stringify(spec.description)},
    defaults: { ${defaults} },
    eventOnly: true,
    emit: (block) => {
      const value = (block.params.${spec.paramKeys[0] ?? 'value'} ?? '').trim();
      // Refuse to emit anything for an unset block: an empty fragment is visible in the inspector as
      // "no effect", whereas a half-written line produces Kotlin that compiles and does nothing.
      if (!value) return emptyFragment();
      return emptyFragment({
        // prelude: declarations that must run before the composable body
        // imports: fully-qualified Kotlin imports this block needs
        // state: entries resolved by stateDecl() — 'name = expr' or 'var name by …'
        event: [\`// TODO: implement \${${JSON.stringify(spec.rawType)}} — value = \${value}\`],
      });
    },
  },
`;

  // Insert before the tail of BLOCK_DEFS so the array literal stays closed correctly.
  const close = source.lastIndexOf('\n];');
  if (close === -1) {
    throw new Error('Could not find the end of BLOCK_DEFS — update scripts/newBlock.ts.');
  }
  return source.slice(0, close + 1) + entry + source.slice(close + 1);
}

void WIDGET_POINTS;
