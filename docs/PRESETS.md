# Presets as data (`src/presets/`)

P1.3 replaced 1 237 lines of hand-written TypeScript templates with a JSON library and three
commands. This is the format reference; the *why* is in [`P1_PLAN.md`](./P1_PLAN.md) §4.

## Adding a preset

```bash
node scripts/run.mjs presets:new hero_card --name="Hero-Karte" --category=Header
# edit src/presets/hero_card.json
node scripts/run.mjs presets:validate      # format, ids, widgets, tokens, manifest
node scripts/run.mjs presets:build         # regenerate src/presets/generated/**
```

No TypeScript edit. CI runs `doctor`, which fails on a format error **and** on generated files that
no longer match the JSON.

## One file = one preset

The file name is the id. `src/presets/manifest.json` is derived (`presets:validate
--write-manifest`), never hand-edited: it lists every preset's id, kind, name, description and the
chunk that carries it.

## Shapes

### `kind: "snippet"` — a fragment inserted into the active screen

```jsonc
{
  "id": "hero_gradient",
  "kind": "snippet",
  "name": "Gradient Hero-Banner",
  "category": "Header",
  "description": "Farbverlaufs-Karte mit Titel, Untertitel und Einblend-Animation.",
  "elements": [
    {
      "type": "card",                  // must exist in the widget catalog
      "id": "$uid:hero",               // fresh id, remembered as "hero"
      "name": "Hero-Banner",
      "x": 16, "y": "$y", "w": 328, "h": 136,
      "props": { "bg": "$theme.primary", "radius": "$theme.defaultRadius+4" },
      "animations": { "enter": { "preset": "slideDown" } },
      "blocks": [{ "id": "$blk:on-tap", "type": "show_snackbar",
                   "params": { "message": "Hallo" } }]
    }
  ]
}
```

Ids are templates, never values: a snippet is inserted repeatedly, so a literal id would make the
second insertion address the first one. `"$uid:hero"` remembers the id under a name so a block can
target a sibling (`"params": { "targetEl": "$uid:email" }`).

### `kind: "app"` — a complete starter project

```jsonc
{
  "id": "pulsefit",
  "kind": "app",
  "name": "PulseFit – Habit & Fitness",
  "category": "Gesundheit & Tracking",
  "description": "…",
  "accent": "#059669",
  "highlights": ["Gradient-Hero", "…"],
  "requires": { "widgets": ["card", "progress"], "state": ["Int"] },
  "document": { "schemaVersion": 4, "theme": {…}, "sharedState": […], "components": […], … },
  "screens": [ { "name": "Heute", "elements": [ … ] } ]
}
```

`document` is the project body; `screens` is the element content — split so the file reads as *the
document plus its screens* rather than as one blob. App presets keep **literal** element ids (they
are documents, loaded into an empty project) and go through `normalizeProject`, so a preset can never
produce a project the app or the exporter has not seen.

## Tokens

| token | meaning |
| --- | --- |
| `$theme.<token>` | resolved against the project's active theme at insertion time |
| `$theme.defaultRadius+4` | numeric tokens may carry an integer offset — nothing else |
| `$y`, `$y+24` | the insertion point (`startY`), optionally offset |
| `$uid`, `$uid:<name>` | a fresh element id / a fresh id remembered by name |
| `$blk:<label>` | a fresh block id (the label is for humans) |
| `$cid:<key>` | one connection id per key, stable within an instantiation |

Anything else — a hard-coded colour where a theme token belongs, a Kotlin string, an absolute `x`
that ignores the device width — is what `presets:validate` is for.

## Commands

| command | purpose |
| --- | --- |
| `presets:validate` | format, unique ids, id == file name, manifest agreement, widgets exist, tokens are real, no target-specific code |
| `presets:validate --write-manifest` | rebuild `manifest.json` from the files |
| `presets:build` | compile JSON → `src/presets/generated/**` (one chunk per category + a synchronous app view) |
| `presets:build --check` | fail if the generated files are stale (used by `doctor`) |
| `presets:new` | scaffold a valid preset + refresh the manifest |
| `presets:bench` | measure index vs payload cost — the "startup stays flat" claim |

## What is loaded when

- **Startup:** `src/presets/generated/manifest.ts` only — a few kB of metadata (id, kind, name,
  description per preset). Search and the category tree never load a payload.
- **Opening a category / inserting a snippet:** that category's chunk (2–25 kB).
- **App presets:** imported synchronously by `generated/apps.ts`, because `APP_TEMPLATES.create()` is
  called by the export gate and the golden snapshots, which cannot await. They cost what they cost —
  they were TypeScript literals in the same bundle before.

Measured with `presets:bench` at the time of writing: 144 B of index per preset, 0.099 ms to parse a
200-preset index, and ~1.9 MB of payload for such a library that is never fetched at startup.

## Rules the validator enforces (and why)

| rule | why |
| --- | --- |
| `id` == file name, ids unique | otherwise you cannot tell which file a palette entry came from |
| every `elements[].type` is in the catalog | a renamed widget must break the preset, not the export |
| `"$uid:<name>"` targets exist | a block pointing at nothing fails silently in the app |
| no `@Composable`, `Modifier.`, `fun `, `import androidx` | keeps the library target-independent (P1.5) |
| `$theme.<x>` where `<x>` is a token | a colour typo becomes a build error instead of a black view |
| `animations.*.preset: "none"` → warning | dead JSON that reads like intent |
| `document.schemaVersion` present | an old preset migrates like an old project |
| `screens` outside `document` | otherwise the file is a blob again |

## Adding a category

Add the display name to `CATEGORY_ORDER` in `src/core/presets.manifest.ts` (so the palette order is a
decision, not alphabetical accident), write presets with that `category`, then run
`presets:validate --write-manifest` and `presets:build`. The chunk map is generated — there is no
second place to register a category.
