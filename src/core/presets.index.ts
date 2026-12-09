/**
 * The preset index — everything the studio needs to *show* the library, without loading it.
 *
 * `MANIFEST` carries one entry per preset (id, kind, name, description) and one chunk name per
 * category. Importing this module costs a few kB; a category's payload is only fetched when the user
 * opens that category. That is what keeps startup flat as the library grows.
 */
import { MANIFEST } from '../presets/generated/manifest';
import type { PresetEntry, PresetManifest, SnippetPreset } from './presets';

/** Static import map — Vite can only code-split on literal paths, so the list is literal. */
const CHUNKS: Record<string, () => Promise<Record<string, unknown>>> = {
  header: () => import('../presets/generated/header'),
  daten: () => import('../presets/generated/daten'),
  formulare: () => import('../presets/generated/formulare'),
  navigation: () => import('../presets/generated/navigation'),
};

export function presetManifest(): PresetManifest {
  return MANIFEST;
}

export function presetCategories(): PresetManifest['categories'] {
  return MANIFEST.categories;
}

/** Every preset's metadata, without a payload. */
export function allPresetEntries(): PresetEntry[] {
  return MANIFEST.categories.flatMap((category) => category.presets);
}

export function entryById(id: string): PresetEntry | undefined {
  return allPresetEntries().find((entry) => entry.id === id);
}

export function categoryOfPreset(id: string): PresetManifest['categories'][number] | undefined {
  return MANIFEST.categories.find((category) => category.presets.some((p) => p.id === id));
}

/**
 * Case-insensitive search over the manifest. Never loads a chunk — an empty query is the caller's
 * business (it usually wants the tree, not everything).
 */
export function searchPresets(query: string): PresetEntry[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return allPresetEntries().filter(
    (entry) =>
      entry.id.includes(needle) ||
      entry.name.toLowerCase().includes(needle) ||
      entry.description.toLowerCase().includes(needle),
  );
}

const cache = new Map<string, Record<string, unknown>>();

/**
 * Loads one category's payload, once. Cached per session; the module import is already deduped by the
 * bundler, the map only avoids re-running the lookup.
 */
export async function loadCategory(
  categoryId: string,
): Promise<Record<string, unknown>> {
  const cached = cache.get(categoryId);
  if (cached) return cached;
  const category = MANIFEST.categories.find((c) => c.id === categoryId);
  if (!category) throw new Error(`Unknown preset category "${categoryId}"`);
  const loader = CHUNKS[category.chunk];
  if (!loader) {
    // `CHUNKS` is generated from the same manifest, so this means the generated files are stale.
    throw new Error(
      `Preset category "${categoryId}" has no chunk "${category.chunk}". Run \`node scripts/run.mjs presets:build\`.`,
    );
  }
  const module = await loader();
  const presets = (module as { PRESETS: Record<string, unknown> }).PRESETS;
  cache.set(categoryId, presets);
  return presets;
}

/**
 * Loads a snippet preset by id, or `undefined` when the id is not a snippet.
 *
 * The caller is usually a click handler, so "not a snippet" is a normal answer rather than an
 * exception: a palette entry from a newer manifest must not crash an older session's import.
 */
export async function loadSnippetPreset(id: string): Promise<SnippetPreset | undefined> {
  const entry = entryById(id);
  if (!entry || entry.kind !== 'snippet') return undefined;
  const preset = (await loadPreset(id)) as SnippetPreset | undefined;
  return preset && preset.kind === 'snippet' ? preset : undefined;
}

/** Loads one preset by id, fetching only its category. */
export async function loadPreset(id: string): Promise<unknown> {
  const category = categoryOfPreset(id);
  if (!category) throw new Error(`Unknown preset "${id}"`);
  const presets = await loadCategory(category.id);
  const preset = presets[id];
  if (!preset) throw new Error(`Preset "${id}" is in the manifest but missing from chunk "${category.chunk}"`);
  return preset;
}
