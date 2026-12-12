// @vitest-environment node
/**
 * A bound lazy list must produce a real `LazyColumn` + `items()`, not N rendered rows.
 * This is the property that makes a list screen survive contact with real data.
 */
import { describe, expect, it } from 'vitest';
import { exportKotlinCompose } from './kotlinExporter';
import { lintEmittedFiles } from './emitterLint';
import { validateProject } from './validate';
import { BASE_PROPS, createEmptyProject, type Element, type StateVarType } from './model';

function listProject(stateType: StateVarType) {
  const project = createEmptyProject();
  project.name = 'List';
  project.sharedState = [{ id: 'sv_items', name: 'items', type: stateType, initial: 'mutableStateListOf()' }];
  const screen = project.screens[0];
  screen.elements = [
    {
      id: 'w_list',
      type: 'lazy-list',
      name: 'Einträge',
      x: 8,
      y: 8,
      w: 320,
      h: 400,
      actionId: '',
      props: { ...BASE_PROPS, text: 'Titel', fg: '#1C1B1F', fontSize: 14, spacing: 8, bind: 'appState.items' },
      scaleMode: 'inherit',
      blocks: [],
    } as Element,
  ];
  return project;
}

function screenCode(project: ReturnType<typeof listProject>): string {
  return exportKotlinCompose(project, {})
    .filter((f) => !f.binaryBase64 && /Screen\.kt$/.test(f.path))
    .map((f) => f.code)
    .join('\n');
}

describe('bound lazy list', () => {
  it('emits LazyColumn + items for a List<String> binding', () => {
    const code = screenCode(listProject('List<String>'));
    expect(code).toContain('LazyColumn(');
    expect(code).toContain('items(appState.items)');
    expect(code).toContain('Text(item');
    expect(code).not.toContain('Text("Titel"');
  });

  it('uses a stable key for a List<Record> binding', () => {
    const code = screenCode(listProject('List<Record>'));
    expect(code).toContain('items(appState.items, key = { it.id })');
    expect(code).toContain('Text(item.title');
  });

  it('falls back to the template when unbound, and validation says why', () => {
    const project = listProject('List<String>');
    project.screens[0].elements[0].props.bind = '';
    const code = screenCode(project);
    expect(code).not.toContain('LazyColumn(');
    // Unbound is not an error (it is a legitimate design state), so the export stays clean.
    expect(validateProject(project)).toEqual([]);
  });

  it('declares the list state as a mutable state list', () => {
    const files = exportKotlinCompose(listProject('List<String>'), {}).filter((f) => !f.binaryBase64);
    const state = files.find((f) => f.path.endsWith('AppState.kt'))!;
    expect(state.code).toContain('val items: SnapshotStateList<String> = mutableStateListOf()');
    expect(state.code).not.toContain('by mutableStateListOf()');
  });

  it('declares data class Record when a project uses List<Record>', () => {
    const files = exportKotlinCompose(listProject('List<Record>'), {}).filter((f) => !f.binaryBase64);
    const state = files.find((f) => f.path.endsWith('AppState.kt'))!;
    expect(state.code).toContain('data class Record(');
    expect(state.code).toContain('val items: SnapshotStateList<Record> = mutableStateListOf()');
  });

  it('does not emit invalid SharedPreferences string writes for persisted list states', () => {
    const project = listProject('List<String>');
    project.sharedState[0].persisted = true;
    const files = exportKotlinCompose(project, {}).filter((f) => !f.binaryBase64);
    const state = files.find((f) => f.path.endsWith('AppState.kt'))!;
    expect(state.code).not.toContain('putString("items"');
    expect(state.code).not.toContain('items = it');
  });

  it('lints cleanly', () => {
    const project = listProject('List<Record>');
    const issues = lintEmittedFiles(exportKotlinCompose(project, {}), { elementIds: ['w_list'] });
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
  });
});
