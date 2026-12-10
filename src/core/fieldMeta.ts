/**
 * Property metadata — what kind of value a property holds, and how the inspector edits it.
 *
 * Two separate questions, deliberately kept apart:
 *
 *   - **What is this property?** (`FIELD_DEFS`) — a fact about the model. `fontSize` is a number
 *     everywhere; it is not a number because a button says so. This table is the single place that
 *     knowledge lives, and it is checked against `ElementProps` by `fieldMeta.test.ts`.
 *
 *   - **How should *this widget* edit it?** (`WidgetDef.fieldEditors`) — a decision about the widget.
 *     A slider's `value` is a 0–100 range, a bottom bar's `value` is a *selected index* bounded by the
 *     number of labels. Both are numbers; only the widget knows which control makes sense.
 *
 * Before this existed the inspector asked `key === 'value'` and then a second question about
 * `element.type`, which is why adding a widget with a new kind of field meant editing a 500-line
 * component and why a forgotten field rendered as a colour picker.
 *
 * The resolver's contract, enforced by tests:
 *   1. every `ElementProps` key has a definition and a label;
 *   2. every field a widget declares resolves to an editor;
 *   3. a widget may only declare editors whose options it can satisfy (`range` needs bounds,
 *      `select` needs options, `index` needs a list to be an index into).
 */
import type { ElementProps } from './model';

/**
 * The control the inspector renders for a property.
 *
 * Kept as string literals rather than a component map so this module stays cell-free (the core is
 * DOM-free by rule) — `components/inspector/FieldControl.tsx` owns the rendering.
 */
export type FieldEditor =
  | 'text'
  | 'multiline'
  | 'number'
  | 'boolean'
  | 'color'
  | 'select'
  | 'range'
  | 'index'
  | 'icon'
  | 'asset'
  | 'list';

/** How the value is stored, which is what the *default* editor is derived from. */
export type FieldKind = 'string' | 'number' | 'boolean' | 'color' | 'enum' | 'media' | 'list';

export interface FieldDef {
  kind: FieldKind;
  /** Options for `enum` kinds. Order is the order the inspector shows. */
  options?: Array<{ value: string; label: string }>;
  /** Bounds for numeric kinds, mirroring the emitter's expectations. */
  min?: number;
  max?: number;
  /** Short hint shown under/inside the control. Kept next to the type, not in the widget. */
  hint?: string;
}

const ALIGN_OPTIONS = [
  { value: 'left', label: 'Links' },
  { value: 'center', label: 'Zentriert' },
  { value: 'right', label: 'Rechts' },
];

/**
 * Every property in `ElementProps`, with its kind.
 *
 * Adding a property here without adding it to `ElementProps` (or vice versa) fails a test; that is
 * the point of listing them exhaustively rather than deriving the kind from the current value
 * (`typeof '' === 'string'`, but a colour is also a string).
 */
export const FIELD_DEFS: Record<keyof ElementProps, FieldDef> = {
  text: { kind: 'string', hint: 'Text oder ${appState.name}' },
  subtitle: { kind: 'string' },
  trailing: { kind: 'string' },
  placeholder: { kind: 'string' },
  items: { kind: 'list', hint: 'Start,Suche,Profil' },
  icon: { kind: 'string' },
  align: { kind: 'enum', options: ALIGN_OPTIONS },
  bg: { kind: 'color' },
  bgEnd: { kind: 'color' },
  fg: { kind: 'color' },
  borderColor: { kind: 'color' },
  gradientAngle: { kind: 'number', min: 0, max: 360 },
  radius: { kind: 'number', min: 0, max: 200 },
  elevation: { kind: 'number', min: 0, max: 64 },
  borderWidth: { kind: 'number', min: 0, max: 32 },
  opacity: { kind: 'number', min: 0, max: 100 },
  rotation: { kind: 'number', min: -360, max: 360 },
  fontSize: { kind: 'number', min: 0, max: 200 },
  spacing: { kind: 'number', min: 0, max: 200 },
  padding: { kind: 'number', min: 0, max: 200 },
  value: { kind: 'number', min: 0, max: 100 },
  bold: { kind: 'boolean' },
  checked: { kind: 'boolean' },
  hidden: { kind: 'boolean' },
  bindSaveable: { kind: 'boolean' },
  src: { kind: 'media' },
  bind: { kind: 'string' },
};

/** Kind → the editor used when a widget does not override it. */
const DEFAULT_EDITOR: Record<FieldKind, FieldEditor> = {
  string: 'text',
  list: 'list',
  number: 'number',
  boolean: 'boolean',
  color: 'color',
  enum: 'select',
  media: 'asset',
};

export function fieldDef(key: string): FieldDef | undefined {
  return (FIELD_DEFS as Record<string, FieldDef>)[key];
}

export function defaultEditorFor(key: string): FieldEditor {
  const def = fieldDef(key);
  return def ? DEFAULT_EDITOR[def.kind] : 'text';
}

/** A widget's per-field editor decision. `true` is shorthand for "the default for this kind". */
export type FieldEditorDecl = FieldEditor | true;

export interface FieldMetaSource {
  type: string;
  fields: string[];
  fieldEditors?: Record<string, FieldEditorDecl>;
  /** Bounds a `range` or `index` editor; the widget owns these, not the inspector. */
  fieldOptions?: Record<string, { min?: number; max?: number; options?: Array<{ value: string; label: string }> }>;
}

/** The editor for one field of one widget: the widget's declaration, else the kind's default. */
export function editorFor(widget: FieldMetaSource, key: string): FieldEditor {
  const declared = widget.fieldEditors?.[key];
  if (declared === undefined || declared === true) return defaultEditorFor(key);
  return declared;
}

/** Options/bounds for a field, from the widget first and the property type second. */
export function optionsFor(widget: FieldMetaSource, key: string): NonNullable<FieldMetaSource['fieldOptions']>[string] {
  const own = widget.fieldOptions?.[key];
  if (own) return own;
  const def = fieldDef(key);
  return { min: def?.min, max: def?.max, options: def?.options };
}

/** Every field a widget exposes, in declaration order. */
export function fieldsOf(widget: FieldMetaSource): string[] {
  return widget.fields;
}

/**
 * Checks one widget's declarations. Returns human-readable problems (empty = fine), so the test can
 * print *why* rather than just failing.
 */
export function validateFieldDeclarations(widget: FieldMetaSource): string[] {
  const problems: string[] = [];
  const declared = Object.keys(widget.fieldEditors ?? {});
  const fields = new Set(widget.fields);

  for (const key of declared) {
    if (!fields.has(key)) {
      problems.push(`${widget.type}: declares an editor for "${key}", which is not one of its fields`);
    }
    if (!fieldDef(key)) {
      problems.push(`${widget.type}.${key}: no FIELD_DEFS entry`);
      continue;
    }
    const editor = editorFor(widget, key);
    const opts = optionsFor(widget, key);
    if (editor === 'range' && opts.max === undefined) {
      problems.push(`${widget.type}.${key}: a range needs a max`);
    }
    if (editor === 'select' && !(opts.options?.length ?? 0)) {
      problems.push(`${widget.type}.${key}: a select needs options`);
    }
    if (editor === 'index' && !fields.has('items')) {
      problems.push(`${widget.type}.${key}: an index is an index into labels, but the widget has no "items" field`);
    }
    if (editor === 'icon' && fieldDef(key)?.kind !== 'string') {
      problems.push(`${widget.type}.${key}: the icon editor needs a string property`);
    }
  }
  return problems;
}
