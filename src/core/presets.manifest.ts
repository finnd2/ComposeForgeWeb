/**
 * Building the preset index.
 *
 * Split out of `presets.ts` because it is the only *derivation* in the format layer: everything else
 * there validates input. The index is derived from the files, never hand-maintained — so rebuilds are
 * no-ops in git and a stale index is impossible when the tools are run.
 */
import {
  PRESET_MANIFEST_VERSION,
  type Preset,
  type PresetCategoryIndex,
  type PresetManifest,
} from './presets';

/**
 * Display order of categories. A list because insertion order of the JSON files is not a design
 * decision; a new category not listed here is appended alphabetically, so adding one never silently
 * lands at the top of the palette.
 */
export const CATEGORY_ORDER = [
  'Header',
  'Daten',
  'Formulare',
  'Navigation',
  'Gesundheit & Tracking',
  'Produktivität',
  'E-Commerce',
  'Auth & Flows',
];

export function categoryRank(name: string): number {
  const index = CATEGORY_ORDER.indexOf(name);
  return index === -1 ? CATEGORY_ORDER.length : index;
}

/**
 * Rebuilds the manifest from the actual presets. Used by `presets:build` and by
 * `presets:validate --write-manifest`, so the index is derived, never hand-maintained.
 *
 * Category order follows `CATEGORY_ORDER`, then alphabetically; presets within a category are sorted
 * by id. Deterministic, so a rebuild is a no-op in git.
 */
export function buildManifest(
  presets: Array<Pick<Preset, 'id' | 'kind' | 'name' | 'description' | 'category'>>,
): PresetManifest {
  const byCategory = new Map<string, PresetCategoryIndex>();
  for (const preset of [...presets].sort((a, b) => a.id.localeCompare(b.id))) {
    let category = byCategory.get(preset.category);
    if (!category) {
      const id = slugCategory(preset.category);
      category = { id, name: preset.category, chunk: id, presets: [] };
      byCategory.set(preset.category, category);
    }
    category.presets.push({
      id: preset.id,
      kind: preset.kind,
      name: preset.name,
      description: preset.description,
    });
  }
  return {
    version: PRESET_MANIFEST_VERSION,
    categories: [...byCategory.values()]
      .sort((a, b) => categoryRank(a.name) - categoryRank(b.name) || a.name.localeCompare(b.name))
      .map((category) => ({
        ...category,
        // Two categories that slug identically would silently share a chunk.
        chunk: uniqueChunk(category, byCategory),
      })),
  };
}

function uniqueChunk(category: PresetCategoryIndex, all: Map<string, PresetCategoryIndex>): string {
  const clashes = [...all.values()].filter((other) => other !== category && other.id === category.id);
  if (clashes.length === 0) return category.id;
  return `${category.id}-${[...all.keys()].indexOf(category.name)}`;
}

/** Category display name → stable chunk file name. */
export function slugCategory(name: string): string {
  const ascii = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss');
  const slug = ascii
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  // A category that is not latin at all still needs a usable file name.
  return slug || 'kategorie';
}
