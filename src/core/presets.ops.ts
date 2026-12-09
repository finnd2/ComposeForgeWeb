/**
 * Preset *operations* — turning a validated preset into a `Project` or a list of `Element`s.
 *
 * Split from `presets.ts` on purpose: that module is format + validation and runs anywhere (the
 * `doctor` task imports it through `jiti`, no DOM), while this one builds real documents and so pulls
 * in `model.ts` and `motion.ts`. A validator therefore never has to boot the document layer.
 */
import {
  BASE_PROPS,
  createBlock,
  ensureProjectBlocks,
  normalizeProject,
  type Block,
  type Element,
  type Project,
} from './model';
import { createDefaultMotion, type ElementMotion } from './motion';
import type { AppTheme } from './theme';
import { createAllocator, type Allocator, type AssignMode, type AssignOptions } from './presets.alloc';
import {
  THEME_TOKENS,
  isAppPreset,
  uidRef,
  type AppPreset,
  type Preset,
  type PresetElement,
  type SnippetPreset,
} from './presets';

export class PresetError extends Error {}

/**
 * Resolves `$theme.<token>`, including the arithmetic form `$theme.<token>+4` / `-4`.
 *
 * Arithmetic is limited to a trailing integer because the only legitimate use in the library is
 * "one step rounder than the theme"; anything more is a preset trying to be code.
 */
export function resolveThemeRef(value: string, theme: AppTheme, where: string): string | number {
  const match = /^\$theme\.([a-zA-Z]+)(?:([+-])(\d+(?:\.\d+)?))?$/.exec(value);
  if (!match) {
    throw new PresetError(`${where}: unknown token "${value}" — expected $theme.<token>`);
  }
  const [, token, op, amount] = match;
  if (!(THEME_TOKENS as readonly string[]).includes(token)) {
    throw new PresetError(`${where}: "$theme.${token}" is not a theme token (${THEME_TOKENS.join(', ')})`);
  }
  const resolved = theme[token as keyof AppTheme];
  if (typeof resolved !== 'string' && typeof resolved !== 'number') {
    throw new PresetError(`${where}: theme token "${token}" is not a colour or number`);
  }
  if (op) {
    if (typeof resolved !== 'number') {
      throw new PresetError(`${where}: cannot do arithmetic on the colour token "${token}"`);
    }
    const n = Number(amount);
    return op === '+' ? resolved + n : resolved - n;
  }
  return resolved;
}

/** `$y`, `$y+24`, `$y-8` or an absolute number. */
export function resolveY(value: number | string, startY: number, where: string): number {
  if (typeof value === 'number') return value;
  const match = /^\$y(?:([+-])(\d+(?:\.\d+)?))?$/.exec(value);
  if (!match) throw new PresetError(`${where}: "${value}" — write a number, "$y" or "$y+<n>"`);
  const [, op, amount] = match;
  if (!op) return startY;
  const n = Number(amount);
  return op === '+' ? startY + n : startY - n;
}

/** Replaces every `$theme.*` string in a value tree. Non-token strings pass through untouched. */
export function resolveTokens(value: unknown, theme: AppTheme, where: string): unknown {
  if (typeof value === 'string') {
    return value.startsWith('$theme.') ? resolveThemeRef(value, theme, where) : value;
  }
  if (Array.isArray(value)) return value.map((v, i) => resolveTokens(v, theme, `${where}[${i}]`));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = resolveTokens(v, theme, `${where}.${k}`);
    }
    return out;
  }
  return value;
}

/** The ids a snippet produced, so the caller can select what it just inserted. */
export interface SnippetInsertion {
  elements: Element[];
  selection: string[];
}

/**
 * Builds the elements of a snippet at `startY`.
 *
 * Ids are fresh per call unless the preset is document-scoped. `"$uid:name"` remembers the id so a
 * block can target a sibling field — the one relationship a flat JSON fragment cannot express with
 * positions alone.
 */
export function instantiateSnippet(
  preset: SnippetPreset,
  theme: AppTheme,
  startY: number,
  options: AssignOptions = {},
): Element[] {
  return instantiateSnippetWithIds(preset, theme, startY, options).elements;
}

export function instantiateSnippetWithIds(
  preset: SnippetPreset,
  theme: AppTheme,
  startY: number,
  options: AssignOptions = {},
  allocator: Allocator = createAllocator(),
): SnippetInsertion {
  allocator.begin(options);
  const names = new Map<string, string>();

  if (options.mode === 'document' && preset.elements.some((fragment) => !fragment.id?.startsWith('$uid'))) {
    // Document mode preserves literal ids; a snippet without them has no document identity to keep.
    // Not an error — the caller asked for something the payload cannot provide, so ids stay fresh.
  }

  const elements = preset.elements.map((fragment, index) =>
    instantiateElement(fragment, theme, startY, names, allocator, `${preset.id}[${index}]`),
  );
  return { elements, selection: allocator.selection(options) };
}

function instantiateElement(
  fragment: PresetElement,
  theme: AppTheme,
  startY: number,
  names: Map<string, string>,
  allocator: Allocator,
  where: string,
): Element {
  const y = resolveY(fragment.y, startY, `${where}.y`);
  const defaults = createDefaultMotion();
  const rawAnimations = fragment.animations ?? {};
  const animations = {
    enter: { ...defaults.enter, ...((rawAnimations.enter as object) ?? {}) },
    tap: { ...defaults.tap, ...((rawAnimations.tap as object) ?? {}) },
    loop: { ...defaults.loop, ...((rawAnimations.loop as object) ?? {}) },
  } as ElementMotion;

  // Allocate the element's own id first, so its blocks can reference it.
  const token = String(fragment.id ?? '$uid');
  const ref = uidRef(token) ?? '';
  const existing = ref ? names.get(ref) : undefined;
  const literal = token.startsWith('$uid') ? undefined : token;
  const id = existing ?? allocator.declared(fragment.type, literal);
  if (ref && !existing) names.set(ref, id);
  allocator.rememberName(fragment.name, id);
  return buildElement(fragment, theme, y, id, animations, names, allocator, where);
}

function buildElement(
  fragment: PresetElement,
  theme: AppTheme,
  y: number,
  id: string,
  animations: ElementMotion,
  names: Map<string, string>,
  allocator: Allocator,
  where: string,
): Element {
  const resolveRef = (raw: unknown): string => {
    const ref = uidRef(raw);
    if (!ref) return String(raw ?? '');
    const target = names.get(ref);
    if (!target) throw new PresetError(`${where}: "${raw}" refers to an element that does not exist (or comes later)`);
    return target;
  };

  const blocks: Block[] = (fragment.blocks ?? []).map((block, index) => {
    const params: Record<string, string> = {};
    for (const [k, v] of Object.entries(block.params ?? {})) params[k] = resolveRef(v);
    // `$blk:<label>` is a fresh id; `auto_*` is a reserved id the model owns.
    const literalId = block.id && block.id.startsWith('auto_') ? block.id : undefined;
    return createBlock(block.type, {
      id: literalId ?? allocator.block(),
      comment: block.comment,
      params,
    });
  });

  const rawAction = fragment.actionId ?? '';
  const actionId = rawAction.startsWith('$cid:') ? allocator.connection(rawAction.slice('$cid:'.length)) : rawAction;

  return {
    id,
    type: fragment.type,
    name: fragment.name,
    x: fragment.x,
    y,
    w: fragment.w,
    h: fragment.h,
    actionId,
    props: {
      ...BASE_PROPS,
      ...((resolveTokens(fragment.props ?? {}, theme, `${where}.props`) as object) ?? {}),
    },
    scaleMode: (fragment.scaleMode as Element['scaleMode']) ?? 'inherit',
    blocks,
    ...(fragment.visibleWhen ? { visibleWhen: fragment.visibleWhen } : {}),
    animations,
  };
}

/**
 * Materialises an app preset.
 *
 * It goes through `normalizeProject` exactly like a document loaded from disk, so a preset can never
 * produce a project the rest of the app cannot handle — or an exported Kotlin file the emitter has
 * never seen. `ensureProjectBlocks` then guarantees every action id has a block record; a missing one
 * would crash the inspector, not the export.
 */
export function instantiateAppPreset(preset: AppPreset): Project {
  composureGuard(preset);
  const document = {
    ...preset.document,
    screens: preset.screens,
    name: preset.document.name ?? preset.name,
  };
  const project = normalizeProject(document);
  ensureProjectBlocks(project);
  return project;
}

/** Cheap sanity check with a message that points at the preset, not at `normalizeProject`. */
function composureGuard(preset: AppPreset): void {
  if (!Array.isArray(preset.screens) || preset.screens.length === 0) {
    throw new PresetError(`${preset.id}: an app preset needs at least one screen`);
  }
}

export function instantiatePreset(preset: Preset, theme: AppTheme, startY: number): Project | Element[] {
  return isAppPreset(preset) ? instantiateAppPreset(preset) : instantiateSnippet(preset, theme, startY);
}
