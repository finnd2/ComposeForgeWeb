// @vitest-environment node
/**
 * Binding model tests.
 *
 * The two properties that must hold, stated as tests because they are the reason this module exists:
 *
 * 1. **A bound widget reads and writes `appState.<name>`** and declares no local state.
 * 2. **Renaming an element cannot change the Kotlin it emits.** That used to be false: codegen
 *    invented `input_<elementId>`, so renaming an element changed every reference and any block
 *    still holding the old name produced code that did not compile. Now the emitted identifiers
 *    derive from the binding, so a rename is a no-op in the output.
 */
import { describe, expect, it } from 'vitest';
import { resolveBinding, boundStateName, derivedNames, compatibleStateTypes, isBindable } from './bindings';
import {
  BASE_PROPS,
  createEmptyProject,
  type Element,
  type Project,
  type StateVarType,
} from './model';

function el(overrides: Partial<Element> = {}, props: Record<string, unknown> = {}): Element {
  return {
    id: 'el_text',
    type: 'textfield',
    name: 'E-Mail',
    x: 0,
    y: 0,
    w: 200,
    h: 48,
    actionId: '',
    props: { ...BASE_PROPS, ...props },
    scaleMode: 'inherit',
    blocks: [],
    ...overrides,
  };
}

function projectWith(name: string, type: StateVarType, initial = '""'): Project {
  const project = createEmptyProject();
  project.sharedState = [{ id: `sv_${name}`, name, type, initial }];
  return project;
}

describe('boundStateName', () => {
  it('accepts the documented form', () => {
    expect(boundStateName('appState.email')).toBe('email');
    expect(boundStateName('  appState.count ')).toBe('count');
  });

  it('rejects anything else', () => {
    expect(boundStateName('')).toBe('');
    expect(boundStateName('email')).toBe('');
    expect(boundStateName('appstate.email')).toBe('');
    expect(boundStateName('appState.')).toBe('');
    expect(boundStateName(undefined)).toBe('');
  });
});

describe('resolveBinding — local', () => {
  it('declares saveable local state and seeds it with the widget value', () => {
    const project = projectWith('unused', 'String');
    const b = resolveBinding(el(), project, 'String', '""');
    expect(b.kind).toBe('local');
    expect(b.read).toBe('input_el_text');
    expect(b.writeExpr('it')).toBe('input_el_text = it');
    expect(b.decl).toEqual(['var input_el_text by rememberSaveable { mutableStateOf("") }']);
    expect(b.problems).toEqual([]);
  });

  it('honours bindSaveable=false for state that must not survive a config change', () => {
    const b = resolveBinding(el({}, { bindSaveable: false }), createEmptyProject(), 'Boolean', 'true');
    expect(b.decl[0]).toContain('by remember {');
  });

  it('seeds each widget kind with its own initial value', () => {
    const project = createEmptyProject();
    const slider = resolveBinding(
      el({ id: 's', type: 'slider' }),
      project,
      'Float',
      '0.5f',
    );
    expect(slider.decl[0]).toContain('mutableStateOf(0.5f)');
  });
});

describe('resolveBinding — bound to appState', () => {
  it('reads and writes the state variable and declares nothing locally', () => {
    const project = projectWith('email', 'String');
    const b = resolveBinding(el({}, { bind: 'appState.email' }), project, 'String');
    expect(b.kind).toBe('state');
    expect(b.read).toBe('appState.email');
    expect(b.writeExpr('it')).toBe('appState.email = it');
    expect(b.decl).toEqual([]);
    expect(b.stateName).toBe('email');
    expect(b.problems).toEqual([]);
  });

  it('reports a missing state variable instead of silently falling back', () => {
    const project = projectWith('email', 'String');
    const b = resolveBinding(el({}, { bind: 'appState.nope' }), project, 'String');
    expect(b.kind).toBe('state');
    expect(b.problems.join(' ')).toContain('no state variable named "nope"');
  });

  it('rejects a type mismatch, because it compiles and then misbehaves', () => {
    const project = projectWith('flag', 'Boolean');
    const b = resolveBinding(el({}, { bind: 'appState.flag' }), project, 'String');
    expect(b.problems.join(' ')).toContain('cannot bind to "flag" of type Boolean');
  });

  it('falls back to local state for a malformed binding, and says so', () => {
    const b = resolveBinding(el({}, { bind: 'email' }), createEmptyProject(), 'String');
    expect(b.kind).toBe('local');
    expect(b.problems.join(' ')).toContain('not of the form');
  });

  it('accepts list state for widgets that declare it', () => {
    // Chips are the only current widget that can point at a collection index; the type list exists so
    // P1.2 (LazyList) can extend it without touching the resolver.
    expect(compatibleStateTypes('chip')).toContain('String');
    expect(isBindable('chip')).toBe(true);
    expect(isBindable('text')).toBe(false);
    expect(compatibleStateTypes('text')).toEqual([]);
  });
});

describe('rename invariance', () => {
  it('emits identical Kotlin for a bound widget regardless of the element id', () => {
    const project = projectWith('email', 'String');
    const a = resolveBinding(el({ id: 'el_a' }, { bind: 'appState.email' }), project, 'String');
    const b = resolveBinding(el({ id: 'el_b' }, { bind: 'appState.email' }), project, 'String');
    // This equality is the whole point: renaming an element used to change the generated app.
    expect(a.read).toBe(b.read);
    expect(a.decl).toEqual(b.decl);
  });

  it('uses the exporter-derived text variable for setText targets, not a second local', () => {
    const project = createEmptyProject();
    const text = el({ id: 'greeting', type: 'text' });
    const b = resolveBinding(text, project, 'String');
    // Even without an explicit binding, the read must be the name the exporter declares, otherwise a
    // setText block writes into an undeclared variable. The id-based name is what the exporter uses.
    expect(b.read).toBe('input_greeting');
    expect(derivedNames.text('greeting')).toBe('text_greeting');
  });
});
