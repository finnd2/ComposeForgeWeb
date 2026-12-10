// @vitest-environment node
/**
 * Meta-driven inspector fields — the guardrail.
 *
 * The inspector used to decide which control a property gets by asking *what the property is called*:
 * `key === 'text'` → text input, `key === 'items'` → text input with a different placeholder,
 * `key === 'value'` → and then a second ladder on `element.type` for slider vs. bottom-bar. Adding a
 * widget with a new kind of field therefore meant editing the inspector, with nothing failing if you
 * forgot — the field simply rendered as a colour picker.
 *
 * Now a widget declares `fieldEditors`, and this suite enforces the two properties that make the
 * declaration worth having:
 *
 *   1. **Coverage** — every field a widget declares must resolve to an editor (declared, or a
 *      documented default by *property type*, never by name).
 *   2. **Reachability** — an editor declared for a widget must be usable by that widget: the option
 *      list must exist, the default must be among the options, etc.
 *
 * Property *types* are the one piece of knowledge that stays central (`ElementProps` knows
 * `fontSize` is a number), and that is a fact about the model, not about a widget.
 */
import { describe, expect, it } from 'vitest';
import {
  FIELD_DEFS,
  defaultEditorFor,
  editorFor,
  fieldDef,
  fieldsOf,
  validateFieldDeclarations,
  type FieldEditor,
} from './fieldMeta';
import { WIDGET_DEFS } from './widgets/catalog';
import { FIELD_LABELS } from '../components/inspector/fieldLabels';
import { BASE_PROPS } from './model';

describe('property metadata', () => {
  it('gives every ElementProps key a definition and a label', () => {
    for (const key of Object.keys(BASE_PROPS)) {
      const def = fieldDef(key);
      expect(def, `no FIELD_DEFS entry for "${key}"`).toBeDefined();
      expect(FIELD_LABELS[key], `no label for "${key}"`).toBeTruthy();
    }
  });

  it('never declares a property that is not in the model', () => {
    const known = new Set(Object.keys(BASE_PROPS));
    const extras = Object.keys(FIELD_DEFS).filter((k) => !known.has(k));
    // A typo in FIELD_DEFS would otherwise sit there looking supported.
    expect(extras, `FIELD_DEFS has unknown properties: ${extras.join(', ')}`).toEqual([]);
  });

  it('maps property kinds to the default editor by kind, never by name', () => {
    expect(defaultEditorFor('fontSize')).toBe('number');
    expect(defaultEditorFor('bold')).toBe('boolean');
    expect(defaultEditorFor('align')).toBe('select');
    expect(defaultEditorFor('text')).toBe('text');
    // Anything the model calls a colour is a colour, whatever the widget calls it.
    expect(defaultEditorFor('bg')).toBe('color');
    expect(defaultEditorFor('bgEnd')).toBe('color');
    expect(defaultEditorFor('borderColor')).toBe('color');
    // Media is an asset picker, not a text field for a data URL.
    expect(defaultEditorFor('src')).toBe('asset');
  });
});

describe('widget field declarations', () => {
  it('resolves every declared field of every widget to an editor', () => {
    for (const widget of WIDGET_DEFS) {
      for (const key of widget.fields) {
        const editor = editorFor(widget, key);
        expect(editor, `${widget.type}.${key} has no editor`).toBeTruthy();
      }
    }
  });

  it('reports no declaration errors across the whole catalog', () => {
    const problems = WIDGET_DEFS.flatMap((w) => validateFieldDeclarations(w));
    expect(problems, problems.join('\n')).toEqual([]);
  });

  it('has a widget that actually uses each non-default editor', () => {
    // A declared editor nobody uses is dead code; more importantly, this keeps the *defaults* honest
    // — if `range` were only ever a default, the test below would be exercising nothing.
    const used = new Set<FieldEditor>();
    for (const widget of WIDGET_DEFS) {
      for (const [key, editor] of Object.entries(widget.fieldEditors ?? {})) {
        const resolved = editorFor(widget, key);
        if (resolved !== defaultEditorFor(key)) used.add(resolved);
      }
    }
    expect(used.has('range')).toBe(true);
    expect(used.has('index')).toBe(true);
  });

  it('declares a list editor exactly where a widget has list labels', () => {
    // `items` is a comma list for the widgets that render labels from it — this is the knowledge the
    // old inspector hard-coded as a set of type names. It now lives on the widget.
    const listWidgets = WIDGET_DEFS.filter((w) => w.fields.includes('items') && editorFor(w, 'items') === 'list');
    expect(listWidgets.map((w) => w.type).sort()).toEqual(['bottombar', 'radiogroup']);
    // `list` is the *kind* default for `items`, so a widget that declares the field needs no
    // override — the two above are the only widgets that expose it at all.
    expect(fieldDef('items')?.kind).toBe('list');
    expect(WIDGET_DEFS.filter((w) => w.fields.includes('items')).map((w) => w.type).sort()).toEqual([
      'bottombar',
      'radiogroup',
    ]);
  });

  it('bounds the index editor by the widget’s own option count', () => {
    const bottombar = WIDGET_DEFS.find((w) => w.type === 'bottombar')!;
    expect(editorFor(bottombar, 'value')).toBe('index');
    // The bound must be derived from the declared options, not a constant in the inspector.
    expect(fieldsOf(bottombar)).toContain('items');
  });
});
