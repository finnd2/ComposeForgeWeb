/**
 * Golden-file tests for the Kotlin exporter.
 *
 * Purpose: make the exporter's output *reviewable*. Any change in generated Kotlin shows up as a
 * snapshot diff, which is the safety net for the upcoming refactors (registry split, binding model).
 *
 * The first snapshot was taken from the pre-refactor output, so it encodes behaviour as-is —
 * including known bugs. Deliberate fixes must update the snapshot with a reviewed diff.
 *
 * Regenerate after an intended change: `npm run test:update`
 */
import { describe, it, expect } from 'vitest';
import { exportKotlinCompose } from './kotlinExporter';
import { androidProjectFiles } from './androidTemplate';
import { APP_TEMPLATES } from './templates';
import { createDemoProject } from './demo';
import { allElements } from './model';
import { WIDGET_DEFS, BLOCK_DEFS } from './registry';
import { lintEmittedFiles } from './emitterLint';
import {
  buildBlockCatalogProjects,
  buildWidgetCatalogProject,
  fixtureBaseProject,
} from './__fixtures__/catalog';

/** Stable, readable rendering of an export: one block per file, sorted by path. */
function render(files: Array<{ path: string; code: string; binaryBase64?: string }>): string {
  return [...files]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((f) =>
      f.binaryBase64
        ? `===== ${f.path} [binary ${f.binaryBase64.length} chars base64] =====\n`
        : `===== ${f.path} =====\n${f.code}\n`,
    )
    .join('\n');
}

function lint(files: Array<{ path: string; code: string; binaryBase64?: string }>, project: { screens: { elements: { id: string }[] }[] }) {
  const elementIds = project.screens.flatMap((s) => s.elements.map((e) => e.id));
  return lintEmittedFiles(files, { elementIds, strict: true });
}

describe('golden: Android project template', () => {
  it('emits the full Gradle project for a minimal project', () => {
    expect(render(androidProjectFiles(fixtureBaseProject()))).toMatchSnapshot();
  });

  it('emits the full Gradle project for the demo project', () => {
    expect(render(androidProjectFiles(createDemoProject()))).toMatchSnapshot();
  });
});

describe('golden: widget catalog', () => {
  it('covers every registered widget', () => {
    const project = buildWidgetCatalogProject();
    const usedTypes = new Set(project.screens[0].elements.map((e) => e.type));
    for (const def of WIDGET_DEFS) {
      expect(usedTypes.has(def.type), `widget '${def.type}' missing from catalog fixture`).toBe(true);
    }
  });

  it('emits Kotlin for every widget in the catalog', () => {
    const project = buildWidgetCatalogProject();
    expect(render(exportKotlinCompose(project))).toMatchSnapshot();
  });
});

describe('golden: one project per logic block', () => {
  const cases = buildBlockCatalogProjects();

  it('covers every registered block', () => {
    const covered = new Set(cases.map((c) => c.type));
    for (const def of BLOCK_DEFS.filter((d) => d.type !== 'widget')) {
      expect(covered.has(def.type), `block '${def.type}' missing from catalog fixture`).toBe(true);
    }
  });

  it.each(cases.map((c) => [c.type, c] as const))('emits Kotlin for block %s', (type, fixture) => {
    expect(render(exportKotlinCompose(fixture.project))).toMatchSnapshot(type);
  });
});

describe('golden: shipped app templates', () => {
  it.each(APP_TEMPLATES.map((t) => [t.id, t] as const))('exports template %s', (id, tpl) => {
    const project = tpl.create();
    expect(render(exportKotlinCompose(project))).toMatchSnapshot(id);
  });
});

describe('structural lint gate', () => {
  const projects: Array<[string, () => ReturnType<typeof fixtureBaseProject>]> = [
    ['fixture', fixtureBaseProject],
    ['demo', createDemoProject],
    ['widgets', buildWidgetCatalogProject],
  ];

  it.each(projects)('%s project passes lint', (_name, build) => {
    const project = build();
    const issues = lint(exportKotlinCompose(project), project);
    expect(issues.map((i) => `${i.file}:${i.line} ${i.rule} ${i.message}`)).toEqual([]);
  });

  it.each(buildBlockCatalogProjects().map((c) => [c.type, c] as const))(
    'block %s project passes lint',
    (type, fixture) => {
      const issues = lint(exportKotlinCompose(fixture.project), fixture.project);
      const formatted = issues.map((i) => `${i.file}:${i.line} ${i.rule} ${i.message}`);
      expect(formatted, `lint failures for block '${type}'`).toEqual([]);
    },
  );

  it.each(APP_TEMPLATES.map((t) => [t.id, t] as const))('template %s passes lint', (_id, tpl) => {
    const project = tpl.create();
    const issues = lint(exportKotlinCompose(project), project);
    expect(issues.map((i) => `${i.file}:${i.line} ${i.rule} ${i.message}`)).toEqual([]);
  });

  it('every element id in the catalog is addressable', () => {
    const project = buildWidgetCatalogProject();
    const ids = new Set(allElements(project).map((e) => e.id));
    expect(ids.size).toBe(WIDGET_DEFS.length);
  });
});
