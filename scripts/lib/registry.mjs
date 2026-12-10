/**
 * Registration-point discovery.
 *
 * The whole point of the toolkit is that "adding a widget" is a checklist, not a memory exercise.
 * This module derives that checklist **from the source** instead of hardcoding it, so when a fifth
 * registration point appears later the tools notice instead of silently going stale.
 *
 * Everything runs through `jiti`, so the tools read the same modules the app runs. No duplicated
 * catalog, no drift.
 */

import fs from 'node:fs';
import path from 'node:path';

/**
 * @typedef {Object} WidgetEntry
 * @property {string} type
 * @property {string} label
 * @property {string} category
 * @property {string} event
 * @property {string} size
 * @property {string[]} fields
 * @property {{catalog: boolean, emitter: boolean, renderer: boolean, labels: boolean, fixture: boolean}} checks
 * @property {string | null} emitterName
 * @property {string[]} missingLabels
 *
 * @typedef {Object} BlockEntry
 * @property {string} type
 * @property {string} label
 * @property {string} category
 * @property {boolean} eventOnly
 * @property {{catalog: boolean, emit: boolean}} checks
 *
 * @typedef {Object} Jiti Jiti instance used to import TypeScript sources.
 */

/**
 * The static shape of what this module reads from the app's catalog. Declared locally instead of
 * imported so the scripts stay runnable without the app's module graph (and so a change in the app's
 * types surfaces here as a type error rather than as silent `any`).
 *
 * @typedef {Object} WidgetDefLike
 * @property {string} type
 * @property {string} label
 * @property {string} category
 * @property {number} w
 * @property {number} h
 * @property {string[]} fields
 * @property {string} event
 *
 * @typedef {Object} BlockDefLike
 * @property {string} type
 * @property {string} label
 * @property {string} category
 * @property {boolean} [eventOnly]
 * @property {Function} emit
 */

/** Files that participate in "registering a widget". Kept in one place so the scanners agree. */
export const WIDGET_POINTS = {
  catalog: 'src/core/widgets/catalog.ts',
  emitters: 'src/core/widgets/emitters.ts',
  renderers: 'src/components/renderers/index.ts',
  fieldLabels: 'src/components/inspector/fieldLabels.ts',
  fixtures: 'src/core/__fixtures__/catalog.ts',
  scaleFixture: 'src/core/__fixtures__/scale.ts',
};

export const BLOCK_POINTS = {
  catalog: 'src/core/blocks/catalog.ts',
  fixtures: 'src/core/__fixtures__/catalog.ts',
};

/** Every file the bounds tool measures, with the limit that makes it suspicious. */
export const BOUNDS = [
  { file: 'src/components/InspectorPanel.tsx', max: 1500, note: 'split by section per P1.0 §1.6 pattern' },
  { file: 'src/hooks/useDocument.ts', max: 1200, note: 'split into domain hooks (screens/elements/state/io)' },
  { file: 'src/core/kotlinExporter.ts', max: 1200, note: 'target-specific; moves behind the emitter interface in P1.5' },
  { file: 'src/core/templates.ts', max: 140, note: 'metadata + instantiation only — content belongs in src/presets/*.json' },
  { file: 'src/core/presets.ts', max: 600, note: 'format + validation; operations belong in presets.ops.ts' },
  { file: 'src/core/presets.ops.ts', max: 320, note: 'instantiation only; allocation lives in presets.alloc.ts' },
  { file: 'src/core/presets.alloc.ts', max: 160, note: '' },
  { file: 'src/core/presets.manifest.ts', max: 120, note: 'index derivation only' },
  { file: 'src/components/PreviewModal.tsx', max: 900, note: '' },
  { file: 'src/components/DesignCanvas.tsx', max: 1100, note: '' },
  { file: 'src/core/registry.ts', max: 60, note: 'must stay a barrel' },
  { file: 'src/core/widgets/catalog.ts', max: 1200, note: 'one entry per widget is fine; emitters must not come back here' },
];

/**
 * @param {string} root
 * @param {string} relative
 * @returns {string}
 */
export function abs(root, relative) {
  return path.join(root, relative);
}

/**
 * @param {string} root
 * @param {string} relative
 * @returns {string}
 */
export function readSource(root, relative) {
  const full = abs(root, relative);
  if (!fs.existsSync(full)) return '';
  return fs.readFileSync(full, 'utf8');
}

/**
 * @param {string} root
 * @param {string} relative
 * @returns {boolean}
 */
export function exists(root, relative) {
  return fs.existsSync(abs(root, relative));
}

/** Loads the real catalogs through jiti, so tools can never disagree with the app. */
/**
 * @param {Jiti} jiti
 * @param {string} root
 * @returns {Promise<{widgets: WidgetDefLike[], blocks: BlockDefLike[], widgetMap: Record<string, WidgetDefLike>}>}
 */
export async function loadCatalogs(jiti, root) {
  const registry = await jiti.import(abs(root, 'src/core/registry.ts'));
  return {
    widgets: registry.WIDGET_DEFS ?? [],
    blocks: registry.BLOCK_DEFS ?? [],
    widgetMap: registry.WIDGET_MAP ?? {},
  };
}

/**
 * Widget types that have a renderer.
 *
 * Read from source text rather than by importing React components: the registry file is plain TS
 * with no JSX and a fixed shape (`export const RENDERERS = { type: Component, … }`), so parsing it is
 * cheap, dependency-free and cannot pull React into a Node script.
 */
/**
 * @param {string} root
 * @returns {Set<string>}
 */
export function rendererTypes(root) {
  const source = readSource(root, WIDGET_POINTS.renderers);
  const found = new Set();
  if (!source) return found;

  const registry = /export const RENDERERS[^=]*=\s*\{([\s\S]*?)\n\};/.exec(source);
  if (!registry) return found;
  for (const line of registry[1].split('\n')) {
    // Matches `  'button': ButtonRenderer,` and `  text: TextRenderer,` — quoted keys are required
    // because widget types may contain dashes and must not become identifiers.
    const m = /^\s*['"]?([a-zA-Z0-9_-]+)['"]?\s*:\s*[A-Za-z0-9_]+/.exec(line);
    if (m) found.add(m[1]);
  }
  return found;
}

/** Prop keys that have a human label in the inspector. */
/**
 * @param {string} root
 * @returns {Set<string>}
 */
export function fieldLabels(root) {
  // Read strictly. `readSource` returns '' for a missing file, and a silently empty label set would
  // turn "this widget is unlabelled" into "every widget is unlabelled" — a doctor report nobody can
  // act on — or, on a lenient caller, a check that passes because it had nothing to check.
  const source = readSource(root, WIDGET_POINTS.fieldLabels);
  if (!source) {
    throw new Error(
      `field labels not found at ${WIDGET_POINTS.fieldLabels} — if the table moved, update WIDGET_POINTS.fieldLabels`,
    );
  }
  const labels = new Set();
  const block = /const FIELD_LABELS[^=]*=\s*\{([\s\S]*?)\n\};/.exec(source);
  if (!block) {
    throw new Error(`no FIELD_LABELS block in ${WIDGET_POINTS.fieldLabels}`);
  }
  for (const line of block[1].split('\n')) {
    const m = /^\s*['"]?([a-zA-Z0-9_]+)['"]?\s*:/.exec(line);
    if (m) labels.add(m[1]);
  }
  return labels;
}

/**
 * Widget types covered by the golden fixtures.
 *
 * The catalog fixture iterates `WIDGET_DEFS`, so **every** catalog type is covered by construction —
 * that is the property the P0-A fixture design was for. Explicit `fixtureElement('x', …)` calls are
 * added on top for targeted scenarios.
 */
/**
 * @param {string} root
 * @returns {Set<string>}
 */
export function fixtureTypes(root) {
  const source = readSource(root, WIDGET_POINTS.fixtures);
  const types = new Set();
  for (const m of source.matchAll(/fixtureElement\(\s*'([^']+)'/g)) types.add(m[1]);
  const catalogDriven = /WIDGET_DEFS\.(map|forEach)/.test(source);
  if (catalogDriven) {
    const catalogSource = readSource(root, WIDGET_POINTS.catalog);
    for (const m of catalogSource.matchAll(/^\s{4}type: '([^']+)'/gm)) types.add(m[1]);
  }
  return types;
}

/** True when the golden fixtures cover every catalog entry by construction. */
/**
 * @param {string} root
 * @returns {boolean}
 */
export function fixturesAreCatalogDriven(root) {
  return /WIDGET_DEFS\.(map|forEach)/.test(readSource(root, WIDGET_POINTS.fixtures));
}

/**
 * @param {string} root
 * @returns {Set<string>}
 */
export function emitterFunctions(root) {
  const source = readSource(root, WIDGET_POINTS.emitters);
  return new Set(
    Array.from(source.matchAll(/export function (emit[A-Za-z0-9_]+)/g), (m) => m[1]),
  );
}

/**
 * Which emitter function each catalog entry actually references.
 * Returns `type -> function name`, or `undefined` when the entry does not use a named `emit`.
 */
/**
 * @param {string} root
 * @returns {Set<string>}
 */
/**
 * Widget type -> emitter function name.
 *
 * Parsed per catalog *entry*, not with a character window: a window either misses the emit line of a
 * long entry or lets one entry's nested `type:` field (`binding: { type: 'String' … }`) swallow the
 * next entry's emitter. Both failure modes report a correct catalog as broken, which is worse than not
 * reporting at all — so the entry boundaries are found first, then each entry is read on its own.
 *
 * Two emit shapes are legitimate: `emit: emitText` and the factory form `emit: emitButton(false)`.
 */
export function emitterBindings(root) {
  const source = readSource(root, WIDGET_POINTS.catalog);
  const bindings = new Map();
  for (const entry of catalogEntries(source)) {
    const type = /^\s{4}type: '([^']+)'/m.exec(entry);
    const emit = /^\s{4}emit: (emit[A-Za-z0-9_]+)/m.exec(entry);
    if (type && emit) bindings.set(type[1], emit[1]);
  }
  return bindings;
}

/**
 * Splits the `WIDGET_DEFS` array literal into its top-level entry bodies.
 *
 * Brace-depth counting, because the entries contain nested object literals and arrow functions whose
 * bodies also contain braces (e.g. `initial: (el) => (el.props.checked ? 'true' : 'false')`).
 * @param {string} source
 * @returns {string[]}
 */
export function catalogEntries(source) {
  // Anchor on the *declaration*, not the first mention of the name: `WidgetDef[]` in the type
  // annotation also contains the substring, and its `[` is not the array literal.
  const decl = /export const WIDGET_DEFS[^=]*=\s*\[/.exec(source);
  const arrayStart = decl ? decl.index + decl[0].length - 1 : -1;
  if (arrayStart === -1) return [];
  const openBracket = source.indexOf('[', arrayStart);
  if (openBracket === -1) return [];

  const entries = [];
  let depth = 0;
  let entryStart = -1;
  for (let i = openBracket + 1; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') {
      depth += 1;
      if (depth === 1) entryStart = i;
    } else if (ch === '}') {
      if (depth === 1 && entryStart !== -1) {
        entries.push(source.slice(entryStart, i + 1));
        entryStart = -1;
      }
      depth -= 1;
    } else if (ch === ']' && depth === 0) {
      break;
    }
  }
  return entries;
}

/**
 * The full completeness matrix for every widget.
 *
 * A widget is only "registered" when all of these hold. Anything else is a bug the type system does
 * not catch, which is exactly the class of bug the toolkit exists for.
 */
/**
 * @param {Jiti} jiti
 * @param {string} root
 * @returns {Promise<WidgetEntry[]>}
 */
export async function widgetCompleteness(jiti, root) {
  const { widgets } = await loadCatalogs(jiti, root);
  const renderers = rendererTypes(root);
  const labels = fieldLabels(root);
  const fixtures = fixtureTypes(root);
  const catalogDriven = fixturesAreCatalogDriven(root);
  const emitters = emitterFunctions(root);
  const bindings = emitterBindings(root);

  return /** @type {WidgetDefLike[]} */ (widgets).map((w) => {
    const emitterName = bindings.get(w.type);
    const missingLabels = (w.fields ?? []).filter((f) => !labels.has(f));
    return {
      type: w.type,
      label: w.label,
      category: w.category,
      event: w.event || '—',
      size: `${w.w}×${w.h}`,
      fields: w.fields ?? [],
      checks: {
        catalog: true,
        emitter: Boolean(emitterName && emitters.has(emitterName)),
        renderer: renderers.has(w.type),
        labels: missingLabels.length === 0,
        fixture: catalogDriven || fixtures.has(w.type),
      },
      emitterName: emitterName ?? null,
      missingLabels,
    };
  });
}

/**
 * @param {Jiti} jiti
 * @param {string} root
 * @returns {Promise<BlockEntry[]>}
 */
export function blockCompleteness(jiti, root) {
  return loadCatalogs(jiti, root).then(({ blocks }) =>
    /** @type {BlockDefLike[]} */ (blocks).map((b) => ({
      type: b.type,
      label: b.label,
      category: b.category,
      eventOnly: Boolean(b.eventOnly),
      checks: { catalog: true, emit: typeof b.emit === 'function' },
    })),
  );
}

/**
 * @param {WidgetEntry | BlockEntry} entry
 * @returns {boolean}
 */
export function checksPassed(entry) {
  return Object.values(entry.checks).every(Boolean);
}

/** Small ANSI helpers; disabled automatically when stdout is not a TTY (CI logs, pipes). */
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (text) => (useColor ? `\u001b[${code}m${text}\u001b[0m` : String(text));
export const c = {
  green: paint('32'),
  red: paint('31'),
  yellow: paint('33'),
  dim: paint('2'),
  bold: paint('1'),
  cyan: paint('36'),
};

/**
 * @param {string[]} headers
 * @param {Array<Array<string | number>>} rows
 * @returns {string}
 */
export function table(headers, rows) {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => String(r[i] ?? '').length)),
  );
  const line = (cells) =>
    cells.map((cell, i) => String(cell ?? '').padEnd(widths[i])).join('  ');
  return [line(headers), line(widths.map((w) => '─'.repeat(w))), ...rows.map(line)].join('\n');
}

/** md5 of a file's contents — the golden-snapshot fingerprint used by `doctor`. */
/**
 * @param {string} fullPath
 * @returns {Promise<string | null>}
 */
export async function md5File(fullPath) {
  if (!fs.existsSync(fullPath)) return null;
  const { createHash } = await import('node:crypto');
  return createHash('md5').update(fs.readFileSync(fullPath)).digest('hex');
}
