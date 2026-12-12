// @vitest-environment node
/**
 * Components: the promise is "change it once, every instance follows".
 *
 * The property that has to be true is structural, not cosmetic: **N instances must produce exactly one
 * `@Composable`**, and each instance must pass its own overrides. If that fails, a component library is
 * just copy-paste with extra steps, and it will not survive 50 screens.
 */
import { describe, expect, it } from 'vitest';
import { exportKotlinCompose } from './kotlinExporter';
import { androidProjectFiles } from './androidTemplate';
import { lintEmittedFiles } from './emitterLint';
import { validateProject } from './validate';
import { BASE_PROPS, type ComponentDef, type Element, type Project } from './model';
import { createEmptyProject } from './model';

function element(partial: Partial<Element> & { props?: Record<string, unknown> }): Element {
  return {
    id: partial.id ?? 'el',
    type: partial.type ?? 'text',
    name: partial.name ?? 'Element',
    x: partial.x ?? 0,
    y: partial.y ?? 0,
    w: partial.w ?? 160,
    h: partial.h ?? 40,
    actionId: '',
    props: { ...BASE_PROPS, ...(partial.props ?? {}) },
    scaleMode: 'inherit',
    blocks: partial.blocks ?? [],
    ...(partial.visibleWhen ? { visibleWhen: partial.visibleWhen } : {}),
  };
}

/** A greeting card component: a title and a body, both overridable. */
function greetingCard(): ComponentDef {
  return {
    id: 'cmp_greeting',
    name: 'Greeting Card',
    w: 320,
    h: 96,
    elements: [
      element({ id: 'cmp_title', type: 'text', name: 'Titel', props: { text: 'Hallo', fontSize: 20, bold: true } }),
      element({ id: 'cmp_body', type: 'text', name: 'Text', props: { text: 'Beschreibung' } }),
    ],
    overridable: ['cmp_title', 'cmp_body'],
  };
}

function projectWithInstances(count: number): Project {
  const project = createEmptyProject();
  project.name = 'Components';
  project.components = [greetingCard()];
  const screen = project.screens[0];
  screen.elements = Array.from({ length: count }, (_, i) =>
    element({
      id: `inst_${i}`,
      type: 'component',
      name: `Karte ${i + 1}`,
      y: i * 110,
      props: {
        componentId: 'cmp_greeting',
        prop_cmp_title: `Titel ${i + 1}`,
        prop_cmp_body: `Text ${i + 1}`,
      },
    }),
  );
  return project;
}

function filesFor(project: Project) {
  return exportKotlinCompose(project, {}).filter((f) => !f.binaryBase64);
}

describe('component emission', () => {
  it('emits exactly one composable file for a component, whatever the instance count', () => {
    const files = filesFor(projectWithInstances(5));
    const componentFiles = files.filter((f) => /CFGreetingCard\.kt$/.test(f.path));
    expect(componentFiles).toHaveLength(1);
  });

  it('declares the overridable values and modifier parameter with sensible defaults', () => {
    const [file] = filesFor(projectWithInstances(1)).filter((f) => /CFGreetingCard\.kt$/.test(f.path));
    expect(file.code).toContain('fun CFGreetingCard(');
    expect(file.code).toContain('text0: String = "Hallo",');
    expect(file.code).toContain('text1: String = "Beschreibung",');
    expect(file.code).toContain('modifier: Modifier = Modifier,');
    expect(file.code).toContain('BoxWithConstraints(modifier = modifier)');
    expect(file.code).not.toContain('statusBarsPadding');
    // The master must read the parameter, not the value baked in when the component was created.
    // The emitted call is multi-line (`Text(` then `text = text0,`), so assert on the argument.
    expect(file.code).toContain('text = text0,');
  });

  it('each instance passes its own overrides', () => {
    const code = filesFor(projectWithInstances(3))
      .filter((f) => /Screen\.kt$/.test(f.path))
      .map((f) => f.code)
      .join('\n');
    for (let i = 1; i <= 3; i++) {
      expect(code).toContain(`CFGreetingCard(`);
    }
    expect(code).toContain('text0 = "Titel 1"');
    expect(code).toContain('text0 = "Titel 3"');
    expect(code).toContain('text1 = "Text 2"');
  });

  it('an instance is one call, not an inlined copy of the master subtree', () => {
    const files = filesFor(projectWithInstances(4));
    const screen = files.find((f) => /Screen\.kt$/.test(f.path))!;
    // The literal default text must not appear in the screen file: that would mean inlining.
    expect(screen.code).not.toContain('"Beschreibung"');
    expect(screen.code).toContain('CFGreetingCard(');
  });

  it('survives a deleted master without emitting broken Kotlin', () => {
    const project = projectWithInstances(1);
    project.components = [];
    const code = filesFor(project)
      .filter((f) => /Screen\.kt$/.test(f.path))
      .map((f) => f.code)
      .join('\n');
    // A comment, not a call to a function that does not exist.
    expect(code).toContain('verweist auf eine gelöschte Vorlage');
    expect(code).not.toContain('CFGreetingCard(');
  });

  it('lints and validates cleanly', () => {
    const project = projectWithInstances(3);
    const files = exportKotlinCompose(project, {});
    const issues = lintEmittedFiles(files, {
      elementIds: project.screens.flatMap((s) => s.elements.map((e) => e.id)),
    });
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(validateProject(project)).toEqual([]);
  });

  it('collects non-overridable static strings inside component masters into strings.xml', () => {
    const project = projectWithInstances(1);
    project.components[0].elements.push(
      element({ id: 'cmp_badge', type: 'text', name: 'Badge', props: { text: 'Neuheiten' } }),
    );
    const files = androidProjectFiles(project, {});
    const stringsXml = files.find((f) => f.path.endsWith('res/values/strings.xml'))?.code ?? '';
    expect(stringsXml).toContain('Neuheiten');
    const declaredStrings = [...stringsXml.matchAll(/<string name="([^"]+)"/g)].map((m) => m[1]);
    const issues = lintEmittedFiles(files, {
      elementIds: project.screens.flatMap((s) => s.elements.map((e) => e.id)),
      declaredStrings,
    });
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('never emits a component composable for a project without components', () => {
    const project = projectWithInstances(1);
    project.components = [];
    const files = filesFor(project);
    expect(files.some((f) => /^CF/.test(f.path.split('/').pop() ?? ''))).toBe(false);
  });
});
