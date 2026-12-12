// @vitest-environment node
/**
 * End-to-end binding proof: what the emitter actually writes for a bound form.
 *
 * The unit tests prove the resolver's contract. This one proves the *generated app*, because the
 * failure mode that matters is Kotlin that compiles and then loses the user's input — something no
 * resolver test can see.
 */
import { describe, expect, it } from 'vitest';
import { exportKotlinCompose } from './kotlinExporter';
import { lintEmittedFiles } from './emitterLint';
import { validateProject } from './validate';
import { buildWidgetCatalogProject, fixtureBaseProject } from './__fixtures__/catalog';
import { ensureElementBlocks } from './model';

function kotlinFor(project: ReturnType<typeof fixtureBaseProject>): string {
  return exportKotlinCompose(project, {})
    .filter((f) => !f.binaryBase64)
    .map((f) => f.content ?? f.code ?? '')
    .join('\n');
}

/** A two-field form: one field bound to AppState, one deliberately local. */
function boundFormProject() {
  const project = fixtureBaseProject();
  project.name = 'Bound Form';
  project.sharedState = [
    { id: 'sv_email', name: 'email', type: 'String', initial: '""' },
    { id: 'sv_news', name: 'newsletter', type: 'Boolean', initial: 'false' },
    { id: 'sv_slider', name: 'volume', type: 'Float', initial: '0.25f' },
  ];

  const screen = project.screens[0];
  screen.elements = [
    {
      ...fixtureElement('textfield', 'f_email', { name: 'E-Mail' }, { bind: 'appState.email' }),
    },
    {
      ...fixtureElement('textfield', 'f_local', { name: 'Notiz' }, { bind: '' }),
    },
    {
      ...fixtureElement('switch', 'f_news', { name: 'Newsletter' }, { bind: 'appState.newsletter' }),
    },
    {
      ...fixtureElement('slider', 'f_vol', { name: 'Lautstärke' }, { bind: 'appState.volume' }),
    },
  ];
  for (const el of screen.elements) ensureElementBlocks(project, el);
  return project;
}

import { fixtureElement } from './__fixtures__/catalog';

describe('binding output in the generated app', () => {
  it('binds the text field to AppState and declares the state property', () => {
    const kotlin = kotlinFor(boundFormProject());
    expect(kotlin).toContain('value = appState.email');
    expect(kotlin).toContain('appState.email = it');
    // The state variable itself must exist in AppState.kt, otherwise the binding is a compile error.
    expect(kotlin).toContain('var email: String by mutableStateOf("")');
  });

  it('keeps an unbound field in saveable local state', () => {
    const kotlin = kotlinFor(boundFormProject());
    expect(kotlin).toContain('var input_f_local by rememberSaveable { mutableStateOf("") }');
    expect(kotlin).toContain('value = input_f_local');
  });

  it('binds switch and slider to their typed state variables', () => {
    const kotlin = kotlinFor(boundFormProject());
    expect(kotlin).toContain('checked = appState.newsletter');
    expect(kotlin).toContain('value = appState.volume');
    expect(kotlin).toContain('var newsletter: Boolean by mutableStateOf(false)');
    expect(kotlin).toContain('var volume: Float by mutableStateOf(0.25f)');
  });

  it('declares no local state for bound widgets', () => {
    const kotlin = kotlinFor(boundFormProject());
    expect(kotlin).not.toContain('input_f_email');
    expect(kotlin).not.toContain('input_f_news');
    expect(kotlin).not.toContain('input_f_vol');
  });

  it('keeps the widget-catalog fixture behaving exactly as before (all unbound)', () => {
    const kotlin = kotlinFor(buildWidgetCatalogProject());
    // Unbound widgets keep local state, now saveable: this is the entire golden diff of P1.1.
    expect(kotlin).toContain('var input_w_textfield by rememberSaveable { mutableStateOf("") }');
    expect(kotlin).not.toContain('appState.');
  });

  it('emits type-safe Kotlin for Int-bound sliders and String-bound chips & radio groups', () => {
    const project = fixtureBaseProject();
    project.sharedState = [
      { id: 'sv_pct', name: 'percent', type: 'Int', initial: '50' },
      { id: 'sv_tag', name: 'selectedTag', type: 'String', initial: '""' },
      { id: 'sv_plan', name: 'plan', type: 'String', initial: '"Pro"' },
    ];
    project.screens[0].elements = [
      fixtureElement('slider', 's_int', { name: 'Prozent' }, { bind: 'appState.percent' }),
      fixtureElement('chip', 'c_str', { name: 'Tag' }, { text: 'Featured', bind: 'appState.selectedTag' }),
      fixtureElement('radiogroup', 'r_str', { name: 'Tarif' }, { items: 'Free, Pro', bind: 'appState.plan' }),
    ];
    for (const el of project.screens[0].elements) ensureElementBlocks(project, el);

    const files = exportKotlinCompose(project, {});
    const kotlin = files.filter((f) => !f.binaryBase64).map((f) => f.code).join('\n');
    expect(kotlin).toContain('import kotlin.math.roundToInt');
    expect(kotlin).toContain('value = appState.percent.toFloat()');
    expect(kotlin).toContain('appState.percent = it.roundToInt()');
    expect(kotlin).toContain('selected = appState.selectedTag == "Featured"');
    expect(kotlin).toContain('selected = appState.plan == "Pro"');
    expect(kotlin).toContain('appState.plan = "Pro"');
    expect(validateProject(project)).toEqual([]);
    expect(
      lintEmittedFiles(files, { elementIds: project.screens[0].elements.map((e) => e.id) }).filter(
        (i) => i.severity === 'error',
      ),
    ).toEqual([]);
  });

  it('emits lint-clean, validator-clean code for the bound form', () => {
    const project = boundFormProject();
    const files = exportKotlinCompose(project, {});
    const issues = lintEmittedFiles(files, { elementIds: project.screens[0].elements.map((e) => e.id) });
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(validateProject(project)).toEqual([]);
  });
});
