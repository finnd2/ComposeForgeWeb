/**
 * The export gate.
 *
 * `AndroidExportDock` refuses to hand out a project that fails structural lint. This test pins the
 * gate's contract (which rules are fatal, which are advisory) so the UI and the tests cannot drift
 * apart: if this file changes, the export behaviour changed.
 */
import { describe, it, expect } from 'vitest';
import { exportKotlinCompose } from './kotlinExporter';
import { androidProjectFiles } from './androidTemplate';
import { formatLintIssues, lintEmittedFiles } from './emitterLint';
import { allElements } from './model';
import { createDemoProject } from './demo';
import { APP_TEMPLATES } from './templates';
import { buildWidgetCatalogProject, buildBlockCatalogProjects } from './__fixtures__/catalog';

/** Exactly what the export dock does before writing a ZIP. */
function gate(project: ReturnType<typeof createDemoProject>) {
  const files = [...exportKotlinCompose(project), ...androidProjectFiles(project)];
  const elementIds = allElements(project).map((e) => e.id);
  const all = lintEmittedFiles(files, { elementIds, includeWarnings: true });
  return {
    blocking: all.filter((i) => i.severity === 'error'),
    advisory: all.filter((i) => i.severity === 'warning'),
    report: formatLintIssues(all),
  };
}

describe('export gate', () => {
  const cases: Array<[string, () => ReturnType<typeof createDemoProject>]> = [
    ['demo', createDemoProject],
    ['widget catalog', buildWidgetCatalogProject],
    ...APP_TEMPLATES.map((t) => [`template ${t.id}`, () => t.create()] as [string, () => ReturnType<typeof createDemoProject>]),
    ...buildBlockCatalogProjects().map(
      (c) => [`block ${c.type}`, () => c.project] as [string, () => ReturnType<typeof createDemoProject>],
    ),
  ];

  it.each(cases)('%s exports with zero blocking issues', (_name, build) => {
    const result = gate(build());
    expect(result.blocking.map((i) => i.message)).toEqual([]);
  });

  it('treats empty handlers as advisory, not blocking', () => {
    // A decorative button legitimately compiles to `onClick = { }`; blocking on that would make the
    // gate unusable. It must still be reported so the author sees it in context.
    const project = createDemoProject();
    const emptyHandlerFile = {
      path: 'app/src/main/java/x/Test.kt',
      code: 'Button(onClick = { })',
    };
    const all = lintEmittedFiles([emptyHandlerFile], { includeWarnings: true });
    expect(all.filter((i) => i.severity === 'error')).toHaveLength(0);
    expect(all.filter((i) => i.severity === 'warning')).toHaveLength(1);
    expect(project.screens.length).toBeGreaterThan(0);
  });

  it('blocks on the three failure classes that break a real build', () => {
    const broken = [
      { path: 'A.kt', code: 'fun f() { Text("x")' }, // unclosed brace
      { path: 'B.kt', code: 'Box { Modifier.clickable { return@Button } }' }, // bogus label
      {
        path: 'C.kt',
        code: 'var input_ghost by remember { mutableStateOf("") }\nvar input_ghost by remember { mutableStateOf("") }',
      }, // conflicting declarations
    ];
    const result = lintEmittedFiles(broken, { elementIds: ['ghost'] });
    const rules = new Set(result.map((i) => i.rule));
    expect(rules.has('unbalanced-delimiter')).toBe(true);
    expect(rules.has('return-label')).toBe(true);
    expect(rules.has('duplicate-declaration')).toBe(true);
  });
});
