// @vitest-environment node
/**
 * P1.3 — the preset library.
 *
 * The guardrail here has two jobs, and they are different:
 *
 * 1. **The format rejects bad input.** A preset is authored by hand in JSON, so the validator is the
 *    only thing between a typo and a broken palette entry.
 * 2. **The migration is exact.** The five screen snippets used to be TypeScript factories; they are
 *    now JSON interpreted by `presets.ops.ts`. "Looks the same" is not good enough — the converted
 *    presets are compared element for element against a fixture captured from the deleted factories.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  THEME_TOKENS,
  buildManifest,
  findTargetStrings,
  slugCategory,
  validatePresetShape,
  validatePresets,
  type Preset,
  type SnippetPreset,
} from './presets';
import { PresetError, instantiateSnippet, instantiateSnippetWithIds, resolveThemeRef } from './presets.ops';
import { CATEGORY_ORDER } from './presets.manifest';
import { THEME_PRESETS } from './theme';
import { WIDGET_DEFS } from './widgets/catalog';
import { SCREEN_SNIPPET_META, createSnippetElements } from './templates';
import { exportKotlinCompose } from './kotlinExporter';
import { createEmptyProject } from './model';

const ROOT = path.resolve(__dirname, '../..');
const THEME = THEME_PRESETS[0].theme;
const themeById = (id: string) => THEME_PRESETS.find((p) => p.id === id)!.theme;

function readLibrary(): { files: Array<{ file: string; raw: unknown }>; manifest: any } {
  const dir = path.join(ROOT, 'src/presets');
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json') && f !== 'manifest.json')
    .sort()
    .map((file) => ({ file: `src/presets/${file}`, raw: JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) }));
  return { files, manifest: JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) };
}

describe('preset format', () => {
  it('accepts every shipped preset and requires them to be listed in the manifest', () => {
    const { files, manifest } = readLibrary();
    const { issues, presets } = validatePresets(files, manifest);
    expect(issues).toEqual([]);
    expect(presets.length).toBe(files.length);
    // The manifest is derived, not hand-maintained: rebuilding it must be a no-op.
    expect(buildManifest(presets as any)).toEqual(manifest);
  });

  it('rejects a preset whose id does not match its file name', () => {
    const { files, manifest } = readLibrary();
    const renamed = files.map((f) => (f.file.endsWith('kpi_duo.json') ? { ...f, file: 'src/presets/other.json' } : f));
    const { issues } = validatePresets(renamed, manifest);
    expect(issues.some((i) => i.message.includes('does not match file name'))).toBe(true);
  });

  it('rejects unknown fields, bad ids, and a missing payload', () => {
    const base = { kind: 'snippet', name: 'X', category: 'Header', description: 'd' };
    expect(validatePresetShape({ ...base, id: 'Bad Id', elements: [] }).issues[0].message).toMatch(/invalid id/);
    expect(validatePresetShape({ ...base, id: 'ok_id', typo: true, elements: [] }).issues[0].message).toMatch(
      /unknown field\(s\): typo/,
    );
    expect(validatePresetShape({ ...base, id: 'ok_id', elements: [] }).issues[0].message).toMatch(/non-empty/);
  });

  it('rejects target-specific code inside the payload', () => {
    const result = validatePresetShape({
      id: 'leaky',
      kind: 'snippet',
      name: 'Leaky',
      category: 'Header',
      description: 'd',
      elements: [
        {
          type: 'text',
          name: 'T',
          x: 0,
          y: '$y',
          w: 10,
          h: 10,
          props: { text: '@Composable fun leaked() {}' },
        },
      ],
    });
    expect(result.preset).toBeUndefined();
    expect(result.issues[0].message).toMatch(/target-specific code/);
  });

  it('finds Kotlin in nested structures, not just top-level strings', () => {
    expect(findTargetStrings({ a: [{ b: 'import androidx.compose.foundation' }] })).toEqual([
      'a[0].b: import androidx',
    ]);
  });

  it('an app preset requires a schema version and at least one screen, outside "document"', () => {
    const app = { id: 'a', kind: 'app', name: 'A', category: 'X', description: 'd', accent: '#112233', highlights: [] };
    // Screens nested in `document` are the shape that made a preset un-reviewable as a diff.
    expect(validatePresetShape({ ...app, document: { screens: [{}] }, screens: [{}] }).issues[0].message).toMatch(
      /screens belong in the top-level/,
    );
    expect(validatePresetShape({ ...app, document: {}, screens: [{}] }).issues[0].message).toMatch(/schemaVersion/);
    expect(validatePresetShape({ ...app, document: { schemaVersion: 4 }, screens: [] }).issues[0].message).toMatch(
      /non-empty array/,
    );
  });

  it('rejects an unknown requirement', () => {
    const result = validatePresetShape({
      id: 'r',
      kind: 'snippet',
      name: 'R',
      category: 'Header',
      description: 'd',
      requires: { widgets: ['card'], couleur: ['x'] },
      elements: [{ id: '$uid', type: 'card', name: 'C', x: 0, y: 0, w: 1, h: 1 }],
    });
    expect(result.issues[0].message).toMatch(/"requires.couleur" is not a known requirement/);
  });

  it('builds stable category slugs and a deterministic order', () => {
    expect(slugCategory('Gesundheit & Tracking')).toBe('gesundheit-tracking');
    expect(slugCategory('Größen')).toBe('grossen');
    expect(slugCategory('日本語')).toBe('kategorie');
    const manifest = buildManifest([
      { id: 'b', kind: 'snippet', name: 'B', description: '', category: 'Navigation' },
      { id: 'a', kind: 'snippet', name: 'A', description: '', category: 'Header' },
    ]);
    expect(manifest.categories.map((c) => c.name)).toEqual(['Header', 'Navigation']);
    // Every shipped category is in the explicit order list, so the palette order is a decision.
    const shipped = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/presets/manifest.json'), 'utf8'));
    for (const category of shipped.categories) {
      expect(CATEGORY_ORDER).toContain(category.name);
    }
  });
});

describe('preset tokens', () => {
  it('resolves colours and numbers, including a numeric offset', () => {
    expect(resolveThemeRef('$theme.primary', THEME, 'p')).toBe(THEME.primary);
    expect(resolveThemeRef('$theme.defaultRadius+4', THEME, 'p')).toBe(THEME.defaultRadius + 4);
    expect(resolveThemeRef('$theme.defaultRadius-4', THEME, 'p')).toBe(THEME.defaultRadius - 4);
  });

  it('refuses arithmetic on a colour and unknown tokens', () => {
    expect(() => resolveThemeRef('$theme.primary+4', THEME, 'p')).toThrow(PresetError);
    expect(() => resolveThemeRef('$theme.nope', THEME, 'p')).toThrow(/not a theme token/);
    expect(() => resolveThemeRef('$colour.primary', THEME, 'p')).toThrow(/unknown token/);
  });

  it('mints fresh ids on every insertion, and keeps named ones stable within one', () => {
    const preset: SnippetPreset = {
      id: 'x',
      kind: 'snippet',
      name: 'X',
      category: 'Header',
      description: '',
      elements: [
        { id: '$uid:left', type: 'card', name: 'Links', x: 0, y: 0, w: 10, h: 10 },
        {
          id: '$uid',
          type: 'button',
          name: 'Rechts',
          x: 20,
          y: 0,
          w: 10,
          h: 10,
          blocks: [{ type: 'show', params: { targetEl: '$uid:left' } }],
        },
      ],
    };
    const first = instantiateSnippet(preset, THEME, 0);
    const second = instantiateSnippet(preset, THEME, 0);
    // Cross-insertion: no collision, or the second card's handler would move the first card.
    expect(first[0].id).not.toBe(second[0].id);
    // Within one insertion: the block targets its own sibling.
    expect(first[1].blocks[0].params.targetEl).toBe(first[0].id);
    expect(second[1].blocks[0].params.targetEl).toBe(second[0].id);
  });

  it('document mode keeps literal ids, fresh mode replaces them', () => {
    const preset = {
      id: 'kept',
      kind: 'snippet' as const,
      name: 'K',
      category: 'Header',
      description: '',
      elements: [{ id: 'el_fixed', type: 'text', name: 'T', x: 0, y: 0, w: 10, h: 10 }],
    };
    // A literal id is only *valid* in document mode; in fresh mode the allocator replaces it, so the
    // same content is safe to insert twice.
    expect(instantiateSnippet(preset as SnippetPreset, THEME, 0, { mode: 'document' })[0].id).toBe('el_fixed');
    expect(instantiateSnippet(preset as SnippetPreset, THEME, 0)[0].id).not.toBe('el_fixed');
    // …and the format rejects literal ids on `elements`, which is what keeps the library honest.
    expect(
      validatePresetShape({ id: 'q', kind: 'snippet', name: 'Q', category: 'H', description: 'd', elements: preset.elements })
        .issues[0].message,
    ).toMatch(/inserted repeatedly/);
  });

  it('document mode selects the picked element by name', () => {
    const preset: SnippetPreset = {
      id: 'picks',
      kind: 'snippet',
      name: 'P',
      category: 'Header',
      description: '',
      elements: [
        { id: '$uid', type: 'card', name: 'Karte', x: 0, y: 0, w: 10, h: 10 },
        { id: '$uid', type: 'text', name: 'Titel', x: 0, y: 0, w: 10, h: 10 },
      ],
    };
    const insertion = instantiateSnippetWithIds(preset, THEME, 0, { pick: 'Titel' });
    expect(insertion.selection).toEqual([insertion.elements[1].id]);
    // Without a pick, the whole insertion is the selection.
    expect(instantiateSnippetWithIds(preset, THEME, 0).selection).toHaveLength(2);
  });

  it('fails loudly when a block points at an unknown sibling', () => {
    const preset: SnippetPreset = {
      id: 'x',
      kind: 'snippet',
      name: 'X',
      category: 'Header',
      description: '',
      elements: [
        {
          id: '$uid',
          type: 'button',
          name: 'B',
          x: 0,
          y: 0,
          w: 10,
          h: 10,
          blocks: [{ type: 'validate_input', params: { targetEl: '$uid:missing' } }],
        } as any,
      ],
    };
    expect(() => instantiateSnippet(preset, THEME, 0)).toThrow(/does not exist/);
  });
});

describe('preset ↔ legacy migration', () => {
  const legacy: Array<{ id: string; startY: number; themeId: string; elements: any[] }> = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'src/core/__fixtures__/legacy-snippets.json'), 'utf8'),
  );

  it('the palette still lists every snippet', () => {
    expect(SCREEN_SNIPPET_META.map((s) => s.id).sort()).toEqual(legacy.map((l) => l.id).sort());
  });

  it.each(legacy.map((entry) => [entry.id, entry] as const))(
    'preset %s reproduces the old factory element for element',
    async (_id, entry) => {
      const created = await createSnippetElements(entry.id, themeById(entry.themeId), entry.startY);
      // Ids are random by design; compare everything else, positionally.
      const strip = (elements: any[]) =>
        elements.map((el) => {
          const { id, blocks, ...rest } = el;
          void id;
          return {
            ...rest,
            blocks: blocks.map((b: any) => ({ ...b, id: undefined, params: Object.fromEntries(Object.entries(b.params).map(([k, v]) => [k, typeof v === 'string' && v.startsWith('textfield_') ? '<id>' : v])) })),
          };
        });
      expect(strip(created as any)).toEqual(strip(entry.elements));
    },
  );

  it('the converted snippets still export clean Kotlin with the active theme', async () => {
    const project = createEmptyProject();
    project.sharedState = [{ id: 'sv', name: 'ok', type: 'Boolean', initial: 'true' }];
    for (const meta of SCREEN_SNIPPET_META) {
      const elements = await createSnippetElements(meta.id, THEME, 40);
      expect(elements.length).toBeGreaterThan(0);
      // Insert each snippet into a fresh screen and export: a preset that only *looks* right in the
      // palette but emits an unknown widget would otherwise ship.
      const copy = createEmptyProject();
      copy.theme = THEME;
      copy.screens[0].elements = elements;
      const files = exportKotlinCompose(copy, {});
      expect(files.some((f) => f.path.endsWith('Screen.kt'))).toBe(true);
    }
  });
});

describe('generated preset chunks', () => {
  const generatedDir = path.join(ROOT, 'src/presets/generated');

  it('are committed for every category in the manifest', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/presets/manifest.json'), 'utf8'));
    for (const category of manifest.categories) {
      const file = path.join(generatedDir, `${category.chunk}.js`);
      expect(fs.existsSync(file), `${category.chunk}.js missing`).toBe(true);
    }
    expect(fs.existsSync(path.join(generatedDir, 'manifest.ts'))).toBe(true);
  });

  it('carry the same presets the JSON has — no drift between source and chunk', async () => {
    const { files } = readLibrary();
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/presets/manifest.json'), 'utf8'));
    const byId = new Map<string, Preset>(files.map((f) => [String((f.raw as Preset).id), f.raw as Preset]));
    for (const category of manifest.categories) {
      const module = await import(`../presets/generated/${category.chunk}.js`);
      const presets = (module as { PRESETS: Record<string, Preset> }).PRESETS;
      expect(Object.keys(presets).sort()).toEqual(category.presets.map((p: { id: string }) => p.id).sort());
      for (const [id, preset] of Object.entries(presets)) {
        expect(preset).toEqual(byId.get(id));
      }
    }
  });

  it('every referenced widget exists in the catalog', () => {
    const { files } = readLibrary();
    const known = new Set(WIDGET_DEFS.map((w) => w.type));
    for (const { file, raw } of files) {
      for (const element of ((raw as SnippetPreset).elements ?? []) as Array<{ type: string }>) {
        expect(known.has(element.type), `${file}: unknown widget ${element.type}`).toBe(true);
      }
    }
  });

  it('only uses real theme tokens', () => {
    const { files } = readLibrary();
    for (const { file, raw } of files) {
      const json = JSON.stringify(raw);
      for (const match of json.matchAll(/\$theme\.([a-zA-Z]+)/g)) {
        expect(THEME_TOKENS as readonly string[], `${file}: $theme.${match[1]}`).toContain(match[1]);
      }
    }
  });
});
