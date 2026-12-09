/**
 * Task runner for the ComposeForge toolkit.
 *
 * Why a hand-written dispatcher instead of a CLI framework or `tsx`:
 *
 * - **Zero new dependencies.** TypeScript sources run through `jiti`, which is already in the tree
 *   (vite depends on it). This matters on Windows: npm blocks install scripts in many setups, and
 *   every added dependency is a new chance for the tree to fork.
 * - **PowerShell 5.1 compatible.** No shebangs, no shell operators, no `&&` chains.
 * - **Prescriptive failures.** A wrong command prints the valid ones and what they do, instead of a
 *   stack trace.
 *
 * Usage: node scripts/run.mjs <task> [...args]
 */

import { createJiti } from 'jiti';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import process from 'node:process';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..');

export const jiti = createJiti(import.meta.url, {
  interopDefault: true,
  // The catalog modules import types only; no JSX is executed by the scripts.
  jsx: false,
});

/** Every task in the toolkit. Adding one here is the only registration step. */
export const TASKS = {
  doctor: {
    file: 'doctor.ts',
    help: 'Environment, dependency, golden-snapshot and catalog self-check.',
  },
  catalog: {
    file: 'catalog.ts',
    help: 'Widget/block catalog as a table; --gaps lists missing registrations, --json for machines.',
  },
  'new-widget': {
    file: 'newWidget.ts',
    help: 'Scaffold a widget across every registration point; --dry-run, --json.',
  },
  'new-block': {
    file: 'newBlock.ts',
    help: 'Scaffold a logic block across every registration point; --dry-run, --json.',
  },
  'check-exports': {
    file: 'checkExports.ts',
    help: 'Doc-tests: every exported core symbol is documented in docs/API.md and vice versa.',
  },
  bounds: {
    file: 'bounds.ts',
    help: 'File-size and layout-boundary report; --fail flags files over the configured limits.',
  },
  'i18n-check': {
    file: 'i18nCheck.ts',
    help: 'Locale key parity + list of untranslated UI literals.',
  },
  'presets:build': {
    file: 'presetsBuild.ts',
    help: 'src/presets/*.json → lazy per-category chunks; --check verifies they are current.',
  },
  'presets:validate': {
    file: 'presetsValidate.ts',
    help: 'Validate the preset library; --write-manifest rebuilds the index, --json for machines.',
  },
  'presets:new': {
    file: 'presetsNew.ts',
    help: 'Scaffold a preset JSON file + refresh the manifest; --dry-run, --json.',
  },
  'presets:bench': {
    file: 'presetsBench.ts',
    help: 'Measure index vs payload cost — the "startup stays flat" claim; --count=200.',
  },
};

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (const arg of argv) {
    if (arg.startsWith('--')) {
      const [rawKey, rawValue] = arg.slice(2).split('=');
      flags[rawKey] = rawValue === undefined ? true : rawValue;
    } else {
      positional.push(arg);
    }
  }
  return { flags, positional };
}

function printHelp() {
  const lines = [
    '',
    'ComposeForge toolkit',
    '',
    'Usage: node scripts/run.mjs <task> [args] [--json] [--dry-run]',
    '',
    'Tasks:',
  ];
  const width = Math.max(...Object.keys(TASKS).map((t) => t.length));
  for (const [name, task] of Object.entries(TASKS)) {
    lines.push(`  ${name.padEnd(width + 2)}${task.help}`);
  }
  lines.push('', 'Every task exits non-zero on failure and prints what to do next.', '');
  console.log(lines.join('\n'));
}

async function main() {
  const [taskName, ...rest] = process.argv.slice(2);
  if (!taskName || taskName === 'help' || taskName === '--help' || taskName === '-h') {
    printHelp();
    return taskName ? 0 : 1;
  }

  const task = TASKS[taskName];
  if (!task) {
    const known = Object.keys(TASKS).join(', ');
    console.error(
      [
        `Unknown task: ${taskName}`,
        '',
        `Known tasks: ${known}`,
        'Run without arguments for the description of each.',
        '',
        // Naming the nearest match turns a typo into a one-step fix.
        `Did you mean: ${nearestTask(taskName)}?`,
      ].join('\n'),
    );
    return 2;
  }

  const { flags, positional } = parseArgs(rest);
  const modulePath = path.join(here, task.file);
  const mod = await jiti.import(modulePath);
  const run = mod.default ?? mod.run;
  if (typeof run !== 'function') {
    console.error(`Task module ${task.file} does not export a default function.`);
    return 2;
  }
  const code = await run({ flags, positional, root: ROOT, jiti });
  return typeof code === 'number' ? code : 0;
}

function nearestTask(input) {
  const names = Object.keys(TASKS);
  let best = names[0];
  let bestScore = Infinity;
  for (const name of names) {
    const score = levenshtein(input, name);
    if (score < bestScore) {
      bestScore = score;
      best = name;
    }
  }
  return best;
}

function levenshtein(a, b) {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return rows[a.length][b.length];
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    // One place where an unhandled tooling error becomes a readable message.
    console.error(`\nToolkit task failed:\n${error instanceof Error ? error.message : String(error)}`);
    if (error instanceof Error && error.stack && process.env.CF_DEBUG) {
      console.error(error.stack);
    }
    console.error('\nRe-run with CF_DEBUG=1 for the stack trace.');
    process.exitCode = 1;
  });
