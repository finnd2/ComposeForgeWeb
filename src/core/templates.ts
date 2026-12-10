/**
 * The template library's public API.
 *
 * This file used to hold four hand-written project literals and five hand-written element factories.
 * Both are now preset JSON (`src/presets/`), and what remains is the *view* the studio and the tests
 * import: metadata that needs no payload, and the two instantiation functions.
 *
 * Nothing here may grow back into content — `BOUNDS` caps it at 140 lines for exactly that reason.
 */
import type { Element, Project } from './model';
import type { AppTheme } from './theme';
import { loadSnippetPreset, presetManifest } from './presets.index';
import { instantiateAppPreset, instantiateSnippet } from './presets.ops';
import { APP_PRESETS } from '../presets/generated/apps';
import type { AppPreset } from './presets';

export interface AppTemplateMeta {
  id: string;
  name: string;
  category: string;
  description: string;
  accent: string;
  screenCount: number;
  highlights: string[];
  create: () => Project;
}

/** Manifest-level description of a screen snippet: everything except the payload. */
export interface ScreenSnippetMeta {
  id: string;
  name: string;
  category: string;
  description: string;
}

/**
 * App templates — the shipped starter projects.
 *
 * All four used to be hand-written `Project` literals in this file (~1 100 LOC). They are now app
 * presets in `src/presets/*.json` (P1.3): a template is content, not code, and content is validated by
 * `presets:validate` and reviewed as a JSON diff.
 *
 * The payload is imported *synchronously* (generated `apps.ts`) because `create()` is called by the
 * export gate and the golden snapshots, which cannot await — and because four starter projects cost
 * no more than they did as literals. The snippet library, which is the part meant to grow, stays lazy;
 * if the app library ever grows past a handful, `create()` becomes async the same way.
 */
export const APP_TEMPLATES: AppTemplateMeta[] = Object.entries(APP_PRESETS)
  .filter((entry): entry is [string, AppPreset] => entry[1].kind === 'app')
  .map(([id, preset]) => ({
    id,
    name: preset.name,
    category: preset.category,
    description: preset.description,
    accent: preset.accent,
    screenCount: (preset.document.screens as unknown[] | undefined)?.length ?? 0,
    highlights: preset.highlights,
    create: () => instantiateAppPreset(preset),
  }));

/** One manifest entry per snippet: enough for the palette, no payload. */
export const SCREEN_SNIPPET_META: ScreenSnippetMeta[] = presetManifest()
  .categories.filter((category) => category.presets.some((entry) => entry.kind === 'snippet'))
  .flatMap((category) =>
    category.presets
      .filter((entry) => entry.kind === 'snippet')
      .map((entry) => ({
        id: entry.id,
        name: entry.name,
        category: category.name,
        description: entry.description,
      })),
  );

/**
 * Creates a snippet's elements. `startY` is the only position the caller owns; theme tokens resolve
 * against the theme passed in. `insertSnippet` resolves the preset *before* its mutation instead of
 * calling this, because the live theme has to be read after the await.
 */
export async function createSnippetElements(
  snippetId: string,
  theme: AppTheme,
  startY: number,
): Promise<Element[]> {
  const preset = await loadSnippetPreset(snippetId);
  if (!preset) throw new Error(`Unknown screen snippet "${snippetId}"`);
  return instantiateSnippet(preset, theme, startY);
}
