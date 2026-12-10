/**
 * Preset library as data — the `src/presets/` format (P1.3).
 *
 * ## Why this exists
 *
 * `templates.ts` used to be 1 412 LOC of hand-written project documents: every new preset meant
 * editing TypeScript, every template paid full parse cost at startup, and nothing stopped a preset
 * from referencing a widget that does not exist. That does not survive a library of 1 000 templates.
 *
 * A preset is now a JSON file, and this module is the *only* place that interprets one. The app, the
 * compiler (`presets:build`) and the validator (`presets:validate`) therefore agree by construction
 * instead of by discipline.
 *
 * ## Shape
 *
 * ```jsonc
 * {
 *   "id": "hero_gradient",              // == file name, unique
 *   "kind": "snippet",                  // "snippet" | "app"
 *   "name": "Gradient Hero-Banner",
 *   "category": "Header",
 *   "description": "…",
 *   "requires": { "widgets": ["card"] }, // optional: what the preset expects the project to have
 *
 *   // app presets: the project body …
 *   "document": { "theme": {…}, "sharedState": […], "components": […], … },
 *   // … and its screens, which is where the *element* content lives
 *   "screens": [ { "name": "Heute", "elements": [ … ] } ],
 *
 *   // snippet presets instead carry
 *   "elements": [ { "type": "card", "y": 0, "props": { "bg": "$theme.surface" } } ]
 * }
 * ```
 *
 * ## Identity — why `id` is a template, not a value
 *
 * An element id is a *local binding*: blocks and connections point at it. So the id has to be stable
 * **within one instantiation** and fresh **across instantiations** — a snippet inserted twice must not
 * collide with itself. Presets express that instead of hoping:
 *
 * | form | meaning |
 * | --- | --- |
 * | `"id": "$uid"` | a fresh id |
 * | `"id": "$uid:card"` | a fresh id, remembered as `card` so a block can say `"$uid:card"` |
 * | `"id": "fl_fab"` | a literal id — allowed only for content owned by a `scope: "document"` |
 *
 * App presets are different: they *are* documents, so they carry literal ids and are loaded into an
 * empty project. That is why the four shipped templates keep their exact, snapshot-covered ids while
 * presentational snippets stay id-free.
 *
 * ## Tokens
 *
 * | token | meaning |
 * | --- | --- |
 * | `$theme.<token>` | resolved against the project's active theme at insertion time |
 * | `$theme.defaultRadius+4` | numeric tokens may carry an integer offset (nothing else) |
 * | `$y`, `$y+24` | the insertion point, optionally offset — position is the caller's |
 * | `$uid[:name]` | a fresh element id |
 * | `$blk:<anything>` | a fresh block id |
 * | `$cid:<key>` | a connection id, stable for the whole instantiation |
 *
 * Everything is a string in the JSON, so `doctor` can validate the library without executing it.
 */

export type PresetKind = 'app' | 'snippet';

/** Theme tokens an element property may reference — the theme keys minus `presetId`/`darkMode`. */
export const THEME_TOKENS = [
  'primary',
  'onPrimary',
  'secondary',
  'background',
  'surface',
  'surfaceVariant',
  'onSurface',
  'outline',
  'defaultRadius',
] as const;

export type ThemeToken = (typeof THEME_TOKENS)[number];

export const PRESET_ID_PATTERN = /^[a-z][a-z0-9_-]*$/;

/** `$y` with an optional integer offset — the only vertical arithmetic a snippet may express. */
export const Y_TOKEN = /^\$y(?:[+-]\d+(?:\.\d+)?)?$/;

/** `$uid` / `$uid:name`. */
export const UID_TOKEN = /^\$uid(?::([\w-]+))?$/;
/** `$blk:anything` — the suffix is documentation for the reader, not an identity. */
export const BLK_TOKEN = /^\$blk:[\w:.-]+$/;
/** `$cid:key` — one connection id per key, stable within an instantiation. */
export const CID_TOKEN = /^\$cid:[\w:.-]+$/;

/** `$uid:<name>` references. */
export function uidRef(value: unknown): string | null {
  const match = typeof value === 'string' ? /^\$uid:([\w-]+)$/.exec(value) : null;
  return match ? match[1] : null;
}

/** An element fragment. Only the fields a preset legitimately varies are part of the format. */
export interface PresetElement {
  /** Catalog widget type — validated against `WIDGET_DEFS`. */
  type: string;
  /** `$uid`, `$uid:<name>`, or a literal id inside a `scope: "document"` preset. */
  id?: string;
  name: string;
  /** `$y`, `$y+24`, or an absolute number for an element that is deliberately pinned. */
  y: number | string;
  x: number;
  w: number;
  h: number;
  props?: Record<string, unknown>;
  scaleMode?: string;
  visibleWhen?: string;
  /** Action key, or `$cid:<key>` for a connection created by this preset. */
  actionId?: string;
  blocks?: Array<{ id?: string; type: string; comment?: string; params?: Record<string, unknown> }>;
  /**
   * Animation overrides. Only the *deltas* from the default motion: omitted fields mean "the default",
   * which is what keeps a preset readable and a diff reviewable.
   */
  animations?: {
    enter?: Record<string, unknown>;
    tap?: Record<string, unknown>;
    loop?: Record<string, unknown>;
  };
}

/**
 * What a preset needs from the project it is inserted into.
 *
 * The validator checks `widgets` against the real catalog, so a preset cannot silently depend on a
 * widget that was renamed. `state` documents a data expectation; it is informational because a list
 * binding is chosen per instance in the studio.
 */
export interface PresetRequires {
  widgets?: string[];
  state?: string[];
}

export interface PresetMeta {
  id: string;
  kind: PresetKind;
  name: string;
  category: string;
  description: string;
}

/** A project preset: `document` is the project body, `screens` its element content. */
export interface AppPreset extends PresetMeta {
  kind: 'app';
  accent: string;
  highlights: string[];
  requires?: PresetRequires;
  /** The project body: theme, state, components, device — everything except the screens. */
  document: Record<string, unknown>;
  /** The element content. Split out so an app preset is a document plus its screens, not a blob. */
  screens: Array<Record<string, unknown>>;
}

export interface SnippetPreset extends PresetMeta {
  kind: 'snippet';
  requires?: PresetRequires;
  elements: PresetElement[];
}

export type Preset = AppPreset | SnippetPreset;

/** Per-preset metadata kept in the manifest so search never needs a payload. */
export interface PresetEntry {
  id: string;
  kind: PresetKind;
  name: string;
  description: string;
}

export interface PresetCategoryIndex {
  id: string;
  name: string;
  /** One module per category — the unit of lazy loading. */
  chunk: string;
  /** Presets in display order. */
  presets: PresetEntry[];
}

export interface PresetManifest {
  version: number;
  /** Categories in display order; each maps to a lazily imported chunk. */
  categories: PresetCategoryIndex[];
}

export const PRESET_MANIFEST_VERSION = 1;

export function isAppPreset(p: Preset): p is AppPreset {
  return p.kind === 'app';
}

export function isSnippetPreset(p: Preset): p is SnippetPreset {
  return p.kind === 'snippet';
}

/**
 * Manifest construction lives in `presets.manifest.ts`; re-exported here so the format module stays
 * the single import for everything preset-shaped.
 */
export { buildManifest, slugCategory, CATEGORY_ORDER } from './presets.manifest';

// ────────────────────────────────────────────────────────────────────────────────────────────────
// Structure validation
//
// Two levels on purpose:
//   - `validatePresetShape(…)` checks one document: fields, token grammar, no target-specific code.
//   - `validatePresets(…)` checks the *library*: unique ids, manifest agreement, category coverage.
// Neither needs a live theme or a DOM, so `doctor` runs them in CI.
// ────────────────────────────────────────────────────────────────────────────────────────────────

export interface PresetIssue {
  presetId: string;
  level: 'error' | 'warn';
  message: string;
}

const APP_TOP_LEVEL = new Set([
  'id',
  'kind',
  'name',
  'category',
  'description',
  'accent',
  'highlights',
  'requires',
  'document',
  'screens',
]);
const SNIPPET_TOP_LEVEL = new Set([
  'id',
  'kind',
  'name',
  'category',
  'description',
  'requires',
  'elements',
]);

/**
 * Target-specific strings. A preset that names `@Composable`, `remember` or `Toast` ties the library
 * to one emitter — exactly the coupling P1.5 has to remove. A substring list rather than a parser
 * because the payload is prose: a false positive is loud and harmless, a false negative silently
 * re-couples the library.
 */
const TARGET_STRINGS = [
  '@Composable',
  'remember',
  'SnackbarHost',
  'Toast',
  'DrawScope',
  'Modifier.',
  'import androidx',
  'fun ',
];

/** Recursively collects strings that look like Kotlin/Compose source. */
export function findTargetStrings(value: unknown, path = ''): string[] {
  const found: string[] = [];
  if (typeof value === 'string') {
    for (const needle of TARGET_STRINGS) {
      if (value.includes(needle)) found.push(`${path || '<root>'}: ${needle}`);
    }
    return found;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => found.push(...findTargetStrings(v, `${path}[${i}]`)));
    return found;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      found.push(...findTargetStrings(v, path ? `${path}.${k}` : k));
    }
  }
  return found;
}

/**
 * Elements whose every top-level field is a non-identity value (position/size/animation only).
 *
 * The shape of the library, not a rule: it is what makes a preset a *design* rather than a dump of
 * defaults. The validator warns, `doctor` shows the number, and the build keeps working either way.
 */
export function isCompactElement(element: unknown): boolean {
  if (!element || typeof element !== 'object') return false;
  const keys = Object.keys(element as Record<string, unknown>);
  return !keys.includes('props') && !keys.includes('blocks') && !keys.includes('animations');
}

/** Default-motion fields that may be omitted from a preset's `animations`. */
export const ANIMATION_FIELDS = {
  enter: ['preset', 'delayMs', 'durationMs', 'easing', 'distanceDp'],
  tap: ['preset', 'scale', 'durationMs'],
  loop: ['preset', 'durationMs', 'amplitude'],
} as const;

/** Theme-token references inside a snippet fragment, as `props.bg` → `primary`. */
export function themeRefs(element: PresetElement): Array<{ path: string; token: string }> {
  const refs: Array<{ path: string; token: string }> = [];
  const visit = (value: unknown, path: string) => {
    if (typeof value === 'string' && value.startsWith('$theme.')) {
      refs.push({ path, token: value.slice('$theme.'.length) });
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((v, i) => visit(v, `${path}[${i}]`));
      return;
    }
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        visit(v, path ? `${path}.${k}` : k);
      }
    }
  };
  visit(element.props ?? {}, 'props');
  return refs;
}

/** Every `$theme…` reference in an arbitrary payload (used for app presets). */
export function allThemeRefs(value: unknown): string[] {
  const out: string[] = [];
  const visit = (v: unknown) => {
    if (typeof v === 'string' && v.startsWith('$theme.')) out.push(v.slice('$theme.'.length));
    else if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === 'object') Object.values(v as Record<string, unknown>).forEach(visit);
  };
  visit(value);
  return out;
}

export interface PresetShapeResult {
  issues: PresetIssue[];
  preset?: Preset;
}

/** Validates one decoded JSON object as a preset. */
export function validatePresetShape(raw: unknown, source = '<unknown>'): PresetShapeResult {
  const issues: PresetIssue[] = [];
  const fail = (message: string): PresetShapeResult => ({
    issues: [...issues, { presetId: source, level: 'error', message }],
  });

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('not a JSON object');
  const obj = raw as Record<string, unknown>;

  const id = typeof obj.id === 'string' ? obj.id : '';
  if (!id) return fail('missing "id"');
  if (!PRESET_ID_PATTERN.test(id)) {
    return fail(`invalid id "${id}" — use [a-z0-9_-], starting with a letter`);
  }

  const kind = obj.kind;
  if (kind !== 'app' && kind !== 'snippet') {
    return fail(`"kind" must be "app" or "snippet", got ${JSON.stringify(kind)}`);
  }

  const allowed = kind === 'app' ? APP_TOP_LEVEL : SNIPPET_TOP_LEVEL;
  const unknownKeys = Object.keys(obj).filter((k) => !allowed.has(k) && !k.startsWith('$'));
  if (unknownKeys.length > 0) return fail(`unknown field(s): ${unknownKeys.join(', ')}`);

  for (const field of ['name', 'category', 'description'] as const) {
    if (typeof obj[field] !== 'string' || !(obj[field] as string).trim()) {
      return fail(`missing "${field}"`);
    }
  }

  if (obj.requires !== undefined) {
    const req = obj.requires as Record<string, unknown>;
    if (!req || typeof req !== 'object' || Array.isArray(req)) return fail('"requires" must be an object');
    for (const key of Object.keys(req)) {
      if (key !== 'widgets' && key !== 'state') return fail(`"requires.${key}" is not a known requirement`);
    }
    for (const key of ['widgets', 'state'] as const) {
      const list = req[key];
      if (list !== undefined && (!Array.isArray(list) || list.some((v) => typeof v !== 'string'))) {
        return fail(`"requires.${key}" must be an array of strings`);
      }
    }
  }

  if (kind === 'app') {
    if (typeof obj.accent !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(obj.accent)) {
      return fail('"accent" must be a #rrggbb colour');
    }
    if (!Array.isArray(obj.highlights)) return fail('"highlights" must be an array of strings');
    if (!obj.document || typeof obj.document !== 'object') return fail('"document" must be an object');
    const doc = obj.document as Record<string, unknown>;
    if ('screens' in doc) {
      return fail('screens belong in the top-level "screens" array, not inside "document"');
    }
    if (typeof doc.schemaVersion !== 'number') {
      return fail('"document.schemaVersion" is required — presets migrate like saved projects');
    }
    if (!Array.isArray(obj.screens) || obj.screens.length === 0) {
      return fail('"screens" must be a non-empty array');
    }
    const targetHits = findTargetStrings(obj.document).concat(findTargetStrings(obj.screens));
    if (targetHits.length > 0) {
      return fail(`target-specific code in the payload (${targetHits.slice(0, 3).join(', ')})`);
    }
    for (const token of allThemeRefs(obj.document)) {
      const base = token.replace(/[+-].*$/, '');
      if (!(THEME_TOKENS as readonly string[]).includes(base)) {
        return fail(`unknown theme token "$theme.${base}" in "document"`);
      }
    }
    return { issues, preset: obj as unknown as Preset };
  }

  // ── snippet ──────────────────────────────────────────────────────────────────────────────────
  if (!Array.isArray(obj.elements) || obj.elements.length === 0) {
    return fail('"elements" must be a non-empty array');
  }
  for (const [i, el] of (obj.elements as unknown[]).entries()) {
    if (!el || typeof el !== 'object') return fail(`elements[${i}] is not an object`);
    const e = el as Record<string, unknown>;
    if (typeof e.type !== 'string' || !PRESET_ID_PATTERN.test(e.type)) {
      return fail(`elements[${i}].type must be a widget type`);
    }
    if (typeof e.name !== 'string' || !e.name.trim()) return fail(`elements[${i}].name is required`);
    for (const num of ['x', 'w', 'h'] as const) {
      if (typeof e[num] !== 'number' || !Number.isFinite(e[num] as number)) {
        return fail(`elements[${i}].${num} must be a number`);
      }
    }
    if (typeof e.y === 'number' ? !Number.isFinite(e.y) : !Y_TOKEN.test(String(e.y))) {
      return fail(`elements[${i}].y must be a number, "$y" or "$y+<n>"`);
    }
    if (e.id !== undefined && !UID_TOKEN.test(String(e.id))) {
      // An element id is a local binding: blocks and connections point at it. A snippet is inserted
      // repeatedly, so a literal id would make the second insertion address the first one.
      return fail(`elements[${i}].id must be "$uid" or "$uid:<name>" (a snippet is inserted repeatedly)`);
    }
    if (e.blocks !== undefined) {
      if (!Array.isArray(e.blocks)) return fail(`elements[${i}].blocks must be an array`);
      for (const [j, block] of (e.blocks as unknown[]).entries()) {
        const b = block as Record<string, unknown>;
        if (!b || typeof b !== 'object' || typeof b.type !== 'string') {
          return fail(`elements[${i}].blocks[${j}] needs a "type"`);
        }
        if (b.id !== undefined && !BLK_TOKEN.test(String(b.id)) && !/^auto_\w+$/.test(String(b.id))) {
          return fail(`elements[${i}].blocks[${j}].id must be "$blk:<name>"`);
        }
      }
    }
    const targetHits = findTargetStrings(e);
    if (targetHits.length > 0) {
      return fail(`target-specific code in elements[${i}] (${targetHits.slice(0, 3).join(', ')})`);
    }
    for (const [kind, fields] of Object.entries(ANIMATION_FIELDS)) {
      const block = (e.animations as Record<string, Record<string, unknown>> | undefined)?.[kind];
      if (!block) continue;
      // Only the one condition that is decidable here: a block that does nothing at all. Whether
      // the remaining fields equal the defaults needs the motion module, and the build already strips
      // those (see `compact` in presets:build) — a warning that guessed would be worse than none.
      if (kind !== 'loop' && block.preset === 'none') {
        issues.push({
          presetId: id,
          level: 'warn',
          message: `elements[${i}].animations.${kind} is a no-op — omit it instead of spelling out "none"`,
        });
      }
    }
  }

  return { issues, preset: obj as unknown as Preset };
}

/**
 * Library-level validation: ids unique across files, every manifest entry resolves, every file is
 * listed, categories agree. `doctor` runs this, so "drop a JSON file in" cannot silently do nothing.
 */
export function validatePresets(
  files: Array<{ file: string; raw: unknown }>,
  manifest: PresetManifest,
): { issues: PresetIssue[]; presets: Preset[] } {
  const issues: PresetIssue[] = [];
  const presets: Preset[] = [];
  const byId = new Map<string, string>();

  for (const { file, raw } of files) {
    const { issues: fileIssues, preset } = validatePresetShape(raw, file);
    // The file name is the id: a mismatch is how you lose track of which preset is which.
    const expectedId = file.replace(/^.*\//, '').replace(/\.json$/, '');
    if (preset && preset.id !== expectedId) {
      fileIssues.push({
        presetId: file,
        level: 'error',
        message: `id "${preset.id}" does not match file name "${expectedId}.json"`,
      });
    }
    issues.push(...fileIssues.map((i) => ({ ...i, presetId: preset?.id ?? file })));
    if (!preset) continue;
    const previous = byId.get(preset.id);
    if (previous) {
      issues.push({ presetId: preset.id, level: 'error', message: `duplicate id (also in ${previous})` });
      continue;
    }
    byId.set(preset.id, file);
    presets.push(preset);
  }

  // Manifest ↔ library agreement, both directions.
  const listed = new Map<string, PresetCategoryIndex>();
  const seenCategories = new Set<string>();
  for (const category of manifest.categories) {
    if (!category.id) {
      issues.push({ presetId: '<manifest>', level: 'error', message: 'category without an id' });
    }
    if (seenCategories.has(category.id)) {
      issues.push({ presetId: category.id, level: 'error', message: 'duplicate category id in manifest' });
    }
    seenCategories.add(category.id);
    if (!category.chunk) {
      issues.push({ presetId: category.id, level: 'error', message: 'category without a chunk name' });
    }
    if (category.presets.length === 0) {
      issues.push({ presetId: category.id, level: 'error', message: 'empty category in the manifest' });
    }
    for (const entry of category.presets) {
      if (listed.has(entry.id)) {
        issues.push({ presetId: entry.id, level: 'error', message: 'listed twice in the manifest' });
      }
      listed.set(entry.id, category);
      const preset = presets.find((p) => p.id === entry.id);
      if (!preset) {
        issues.push({ presetId: entry.id, level: 'error', message: 'manifest lists a preset that does not exist' });
        continue;
      }
      if (preset.category !== category.name) {
        issues.push({
          presetId: entry.id,
          level: 'error',
          message: `category "${preset.category}" disagrees with manifest category "${category.name}"`,
        });
      }
      if (preset.name !== entry.name) {
        issues.push({
          presetId: entry.id,
          level: 'warn',
          message: 'manifest name is stale — run `presets:validate --write-manifest`',
        });
      }
    }
  }
  for (const preset of presets) {
    if (!listed.has(preset.id)) {
      issues.push({
        presetId: preset.id,
        level: 'error',
        message: 'not in the manifest — run `node scripts/run.mjs presets:validate --write-manifest`',
      });
    }
  }

  return { issues, presets };
}
