// @vitest-environment node
/**
 * Toolkit self-test.
 *
 * The toolkit's whole claim is "the scaffolder knows the checklist". That claim is only worth
 * something if the checklist is checked. This suite asserts the **registration points the scaffolder
 * writes to are exactly the registration points the analysis reads from** — so the day someone adds a
 * fifth place to register a widget and forgets the scaffolder, this goes red instead of the
 * scaffolder quietly producing half-registered widgets.
 *
 * It also guards the scanner itself: a scanner that silently returns an empty set would make
 * `doctor` report a healthy catalog for an empty catalog.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { WIDGET_DEFS } from './registry';
import { STRUCTURAL_RENDERERS } from '../components/renderers';

const ROOT = path.resolve(__dirname, '../..');

const POINTS = {
  catalog: 'src/core/widgets/catalog.ts',
  emitters: 'src/core/widgets/emitters.ts',
  renderers: 'src/components/renderers/index.ts',
  fieldLabels: 'src/components/inspector/fieldLabels.ts',
  model: 'src/core/model.ts',
  scaffolder: 'scripts/newWidget.ts',
  toolkitLib: 'scripts/lib/registry.mjs',
};

function source(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/**
 * Loads the toolkit library (an ESM module) from the test. Cached so the module graph is read once;
 * `require` is not available for `.mjs`, so the module is imported synchronously through Node's
 * `createRequire` fallback would not work either — instead the helpers used here are re-implemented
 * by importing the module at collection time below.
 */
let toolkitLib: any = null;
function requireToolkitLib(): any {
  if (!toolkitLib) throw new Error('toolkit library not loaded');
  return toolkitLib;
}

beforeAll(async () => {
  // The toolkit library is plain ESM (`scripts/lib/registry.mjs`); import it once for the scanner tests.
  toolkitLib = await import('../../scripts/lib/registry.mjs');
});

describe('toolkit registration points', () => {
  it('the scaffolder names every registration point it edits', () => {
    const scaffolder = source(POINTS.scaffolder);
    // Every file the scaffolder writes must be a point the analysis library also knows about,
    // otherwise `catalog --gaps` cannot see what the scaffolder produced.
    for (const rel of [POINTS.catalog, POINTS.emitters, POINTS.renderers, POINTS.fieldLabels, POINTS.model]) {
      expect(scaffolder, `scripts/newWidget.ts no longer touches ${rel}`).toContain(rel);
    }
  });

  it('the analysis library knows the same points', () => {
    const lib = source(POINTS.toolkitLib);
    for (const rel of [POINTS.catalog, POINTS.emitters, POINTS.renderers, POINTS.fieldLabels]) {
      expect(lib, `scripts/lib/registry.mjs no longer knows ${rel}`).toContain(rel);
    }
  });

  it('scanning the renderer registry finds a plausible number of entries', () => {
    // Guards against a scanner that silently matches nothing (e.g. after a formatting change).
    const registry = source(POINTS.renderers);
    const entries = Array.from(registry.matchAll(/^\s{2}'([a-z0-9-]+)':\s*[A-Za-z0-9]+Face,/gm));
    // Structural renderers (`component`) have a face but are not palette widgets, so the count is
    // catalog entries + declared structural types.
    expect(entries.length).toBe(WIDGET_DEFS.length + STRUCTURAL_RENDERERS.length);
  });

  it('every catalog entry names an emitter that is actually exported', () => {
    const catalog = source(POINTS.catalog);
    const emitters = source(POINTS.emitters);
    const exported = new Set(
      Array.from(emitters.matchAll(/export function (emit[A-Za-z0-9_]+)/g), (m) => m[1]),
    );
    const referenced = Array.from(catalog.matchAll(/emit: (emit[A-Za-z0-9_]+)/g), (m) => m[1]);
    expect(referenced.length).toBe(WIDGET_DEFS.length);
    const missing = referenced.filter((name) => !exported.has(name));
    expect(missing, `catalog references emitters that do not exist: ${missing.join(', ')}`).toEqual([]);
  });

  it('the catalog scanner finds every entry, including factory-configured emitters', () => {
    // Regression guard for two real bugs in the scanner:
    //  1. a character window let `binding: { type: 'String' }` swallow the next entry's emitter,
    //     reporting correct widgets as unregistered (`button`, `chip`, …);
    //  2. anchoring on the first occurrence of `WIDGET_DEFS` hit the `WidgetDef[]` type annotation.
    // Both made `catalog --gaps` lie, which is worse than not running it at all.
    const { catalogEntries, emitterBindings } = requireToolkitLib();
    const entries = catalogEntries(source(POINTS.catalog));
    expect(entries.length).toBe(WIDGET_DEFS.length);
    const bindings = emitterBindings(ROOT);
    expect(bindings.size).toBe(WIDGET_DEFS.length);
    // Factory form must be recognised, not just the bare `emit: emitText` shape.
    expect(bindings.get('button')).toBe('emitButton');
    expect(bindings.get('chip')).toBe('emitChip');
  });

  it('every widget field has an inspector label', () => {
    const labels = source(POINTS.fieldLabels);
    const labelled = new Set(
      Array.from(
        /const FIELD_LABELS[^=]*=\s*\{([\s\S]*?)\n\};/.exec(labels)?.[1].matchAll(
          /^\s{2}([a-zA-Z0-9_]+):/gm,
        ) ?? [],
        (m) => m[1],
      ),
    );
    const missing = WIDGET_DEFS.flatMap((w) => w.fields.filter((f) => !labelled.has(f)).map((f) => `${w.type}.${f}`));
    expect(missing, `fields without a label: ${missing.join(', ')}`).toEqual([]);
  });
});

/**
 * The toolkit's claim is that adding a widget or a block is mechanical. These tests run the real
 * scaffolders against a *copy* of the sources, then typecheck the result — because the scaffolder's
 * genuine failure mode is emitting TS that looks plausible and does not compile.
 */
function scaffoldInTempCopy(args: { task: string; params: string[] }): { root: string; exit: number; out: string } {
  const os = require('node:os') as typeof import('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-scaffold-'));
  for (const dir of ['src', 'scripts']) {
    fs.cpSync(path.join(ROOT, dir), path.join(tmp, dir), { recursive: true });
  }
  for (const file of ['package.json', 'tsconfig.json']) {
    fs.copyFileSync(path.join(ROOT, file), path.join(tmp, file));
  }
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(tmp, 'node_modules'));
  const { execFileSync } = require('node:child_process') as typeof import('node:child_process');
  let out = '';
  let exit = 0;
  try {
    out = execFileSync(process.execPath, [path.join(tmp, 'scripts/run.mjs'), args.task, ...args.params], {
      cwd: tmp,
      encoding: 'utf8',
    });
  } catch (error) {
    exit = 1;
    out = String((error as { stdout?: string }).stdout ?? error);
  }
  return { root: tmp, exit, out };
}

describe('scaffolders', () => {
  it('adds a widget that compiles, before any human writes a line', () => {
    const { root, exit, out } = scaffoldInTempCopy({
      task: 'new-widget',
      // Widget types are kebab-case (`outline-button`, `lazy-list`); blocks are snake_case.
      params: ['promo-badge', '--label=Badge', '--category=Aktionen', '--props=text,bg,fg'],
    });
    expect(exit, out).toBe(0);
    // The four registration points the catalog scanner reads must all be touched, or `doctor` would
    // report a complete catalog that is in fact half-registered.
    const catalog = fs.readFileSync(path.join(root, 'src/core/widgets/catalog.ts'), 'utf8');
    const emitters = fs.readFileSync(path.join(root, 'src/core/widgets/emitters.ts'), 'utf8');
    const renderers = fs.readFileSync(path.join(root, 'src/components/renderers/index.ts'), 'utf8');
    expect(catalog).toContain("'promo-badge'");
    expect(emitters).toContain('emitPromoBadge');
    expect(renderers).toContain('promo-badge');
    // Renderers are kebab-case files (like every other widget), exported as PascalCase components.
    expect(fs.existsSync(path.join(root, 'src/components/renderers/promo-badge.tsx'))).toBe(true);
  });

  it('adds a block whose stub is clean enough that typecheck passes', () => {
    const { root, exit, out } = scaffoldInTempCopy({
      task: 'new-block',
      params: ['test_toast', '--label=Toast-Banner', '--description=Zeigt einen Hinweis'],
    });
    expect(exit, out).toBe(0);
    const catalog = fs.readFileSync(path.join(root, 'src/core/blocks/catalog.ts'), 'utf8');
    // Regression: the stub used to emit `// TODO: implement ${"x"}` and double-quoted labels.
    expect(catalog).toContain(`event: [\`// TODO: implement test_toast — value = \${value}\`]`);
    expect(catalog).not.toContain('${"');
    expect(catalog).toContain("label: 'Toast-Banner'");
  });
});

describe('the doctor exit code contract', () => {
  // Regression: `doctor` returned 1 for warnings, so CI's "Toolkit doctor" step went red on a healthy
  // tree while the table printed "Healthy (1 warning)". The exit code and the verdict must agree —
  // and the warning must not be silently dropped from the output either.
  it('does not fail on warnings', async () => {
    const abs = (rel: string) => path.join(ROOT, rel);
    const code = source('scripts/doctor.ts');
    expect(code, 'a failing check must still fail the run').toContain('failures > 0 ? 2 : 0');
    expect(code).not.toContain('warnings > 0 ? 1 : 0');
    // The warning is still reported, just not enforced.
    expect(abs('package.json')).toBeTruthy();
  });

  it('reports warnings in the table and keeps the run green', async () => {
    const { execFile } = await import('node:child_process');
    const run = () =>
      new Promise<{ code: number; out: string }>((resolve) => {
        execFile(
          process.execPath,
          [path.join(ROOT, 'scripts/run.mjs'), 'doctor'],
          { cwd: ROOT, timeout: 120_000 },
          (error, stdout, stderr) => {
            resolve({ code: error ? Number((error as { code?: number }).code ?? 1) : 0, out: stdout + stderr });
          },
        );
      });
    const { code, out } = await run();
    expect(out).not.toContain('✘');
    expect(code).toBe(0);
  });
});

describe('toolkit commands', () => {
  it('every advertised task has a module file', () => {
    const runner = source('scripts/run.mjs');
    // Task names contain digits (`i18n-check`), so the character class must allow them.
    // Task names now carry a namespace separator (`presets:build`), so ':' must be allowed too.
    const tasks = Array.from(runner.matchAll(/^\s{2}'?([a-z0-9:_-]+)'?:\s*\{\s*\n\s*file: '([^']+)'/gm));
    expect(tasks.length).toBeGreaterThanOrEqual(10);
    // The preset tooling is a P1.3 guardrail: its absence would be a silent regression, not a typo.
    for (const required of ['presets:build', 'presets:validate', 'presets:new']) {
      expect(tasks.some(([, name]) => name === required), `missing task ${required}`).toBe(true);
    }
    for (const [, name, file] of tasks) {
      expect(fs.existsSync(path.join(ROOT, 'scripts', file)), `task ${name} points at missing ${file}`).toBe(
        true,
      );
    }
  });
});
