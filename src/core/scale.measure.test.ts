// @vitest-environment node
/**
 * P0-G scale measurement (§7.3 of `docs/P0_HOTFIX_PLAN.md`).
 *
 * This is **not** a benchmark that can fail on a slow machine — the thresholds are deliberately loose
 * (10x the observed numbers) so it only catches *quadratic regressions*, which is the failure mode that
 * actually matters at 300 blocks / 50 screens. The measured values are printed to the test output and
 * copied into the PR description.
 *
 * What it measures: fixture build, project validation, palette data derivation (the `WIDGET_DEFS` +
 * plugin merge and the per-category filter the LeftPanel runs on every keystroke), and the full Kotlin
 * export + emitter lint at 5 000 elements.
 *
 * What it cannot measure here: canvas frame rate — that needs a real browser (no Playwright in this
 * environment), so the roadmap records fps as *not yet measured* rather than inventing a number.
 */
import { describe, expect, it } from 'vitest';
import { lintEmittedFiles } from './emitterLint';
import { exportKotlinCompose } from './kotlinExporter';
import { WIDGET_DEFS } from './registry';
import { validateProject } from './validate';
import { SCALE_ELEMENT_COUNT, buildScaleProject } from './__fixtures__/scale';

function ms(fn: () => void): number {
  const t0 = performance.now();
  fn();
  return performance.now() - t0;
}

describe('P0-G scale measurement (50 screens / 5 000 elements)', () => {
  it('builds the fixture and reports timings', () => {
    const buildMs = ms(() => {
      project = buildScaleProject();
    });

    expect(project.screens.length).toBe(50);
    const elementCount = project.screens.reduce((n, s) => n + s.elements.length, 0);
    expect(elementCount).toBe(SCALE_ELEMENT_COUNT);

    // Palette work the LeftPanel repeats per keystroke over the full catalog.
    const paletteMs = ms(() => {
      const allItems = WIDGET_DEFS.map((w) => ({
        type: w.type,
        label: w.label,
        category: w.category,
      }));
      const q = 'but';
      for (let i = 0; i < 50; i++) {
        allItems.filter(
          (w) =>
            w.label.toLowerCase().includes(q) ||
            w.type.toLowerCase().includes(q) ||
            w.category.toLowerCase().includes(q),
        );
      }
    });

    let validateMs = 0;
    let validateIssues: ReturnType<typeof validateProject> = [];
    validateMs = ms(() => {
      validateIssues = validateProject(project);
    });

    let exportMs = 0;
    let fileCount = 0;
    let lintMs = 0;
    let lintErrors = 0;
    exportMs = ms(() => {
      files = exportKotlinCompose(project, {});
    });
    fileCount = files.length;
    lintMs = ms(() => {
      issues = lintEmittedFiles(files, { elementIds: [] });
    });
    lintErrors = issues.filter((i) => i.severity === 'error').length;

    const ktBytes = files.reduce((n, f) => n + (f.binaryBase64 ? 0 : f.code.length), 0);

    console.log(
      [
        '',
        '── P0-G scale measurement ──────────────────────────────',
        `fixture build         ${buildMs.toFixed(1)} ms  (50 screens, ${elementCount} elements)`,
        `palette filter ×50    ${paletteMs.toFixed(2)} ms  (${paletteMs / 50 < 0.01 ? '<0.01' : (paletteMs / 50).toFixed(2)} ms per keystroke)`,
        `validate project      ${validateMs.toFixed(1)} ms  (${validateIssues.length} issues)`,
        `kotlin export         ${exportMs.toFixed(1)} ms  (${fileCount} files, ${(ktBytes / 1024).toFixed(0)} kB)`,
        `emitter lint          ${lintMs.toFixed(1)} ms  (${lintErrors} errors)`,
        'canvas fps            not measured — requires a real browser',
        '───────────────────────────────────────────────────────',
      ].join('\n'),
    );

    // Loose regression guards: an order of magnitude above the numbers seen on this machine.
    expect(buildMs).toBeLessThan(5000);
    expect(paletteMs / 50).toBeLessThan(20);
    expect(exportMs).toBeLessThan(10000);
    expect(validateIssues).toEqual([]);
    expect(lintErrors).toBe(0);
  }, 120_000);
});

let project: ReturnType<typeof buildScaleProject>;
let files: ReturnType<typeof exportKotlinCompose>;
let issues: ReturnType<typeof lintEmittedFiles>;
