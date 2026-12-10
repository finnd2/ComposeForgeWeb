# P1 Plan — Toolkit, Binding Model, Components, Preset Library

**Scope:** P1.0 → P1.4 as agreed. P1.5 (conformance harness) and P1.6 (patch undo) are specified
here but not built yet; they are the next natural pair.

**Standing rules from P0 that still apply**

- *Stability before functionality.* Every P1 step ships with its guardrail first, then the feature.
- Each step is its own revertable commit; the golden snapshots are the referee.
- Full rewrites happen in passes. Foundations now, completion in follow-ups.
- Nothing in the preset layer may be target-specific. Presets emit *document data*, never Kotlin.

---

## 0. The problem this packet actually solves

Not "more widgets". The measured bottleneck is that **adding one widget means editing four
unrelated places**, and nothing tells you when you forgot one:

| Place | Today | Failure mode when skipped |
| --- | --- | --- |
| `widgets/catalog.ts` | hand-written entry | widget not in the palette |
| `widgets/emitters.ts` | hand-written `emit*` | `tsc` catches it (good) |
| `WidgetRenderer.tsx` | `if (type === 'x')` branch in a 705-line file | **canvas silently falls back to "Plugin · x"** — no error, no test |
| `InspectorPanel.tsx` | `FIELD_LABELS` entry | inspector shows the raw prop key |

Two of those four are guarded by the type system. The two UI seams are guarded by nothing, which is
why a missing renderer branch is invisible until a user notices a grey box. At 21 widgets that is a
papercut. At 300 it is a permanent class of bugs.

`docs/ROADMAP_STABLE.md` §1 already says the right thing: emitters and renderers are two
implementations of the same semantics and **nothing tests that they agree**. P1.0 builds the cheap
machinery that makes every future widget, block and preset arrive *complete and tested*, and P1.5
later extends the same idea to runtime semantics (preview vs. generated app).

What P1 deliberately is **not**: no framework, no DI container, no plugin host rewrite, no new
dependency. Everything below is a handful of small modules plus a script runner, because a toolkit
you build before you need it is another unfinished building.

---

## 1. P1.0 — Agent guardrails (the toolkit)

### 1.1 One command runner — `scripts/run.mjs`

The repo had no script entry point at all: every tool call had to know whether it needed `node`,
`tsx`, `vite-node` or `npx`. That is friction on every single action, human or agent.

`scripts/run.mjs <task>` is a dependency-free dispatcher (~120 LOC) that:

- runs TypeScript sources through `jiti`, which is **already in the tree** via vite — so no new
  dependency, no install-script risk on Windows (npm blocks install scripts; that was real friction
  before);
- exposes tasks: `doctor`, `catalog`, `new-widget`, `new-block`, `i18n-export`, `i18n-check`,
  `check-exports`, `bounds`;
- supports `--json` for machine-readable output and `--dry-run` for previews;
- exits non-zero with a *prescriptive* message (what is wrong, where, and what to do), not a raw
  stack trace.

Why a dispatcher and not a CLI framework: Windows/PowerShell 5.1 compatibility, zero dependency
surface, and it stays readable at 300 blocks.

### 1.2 `doctor` — the environment/baseline self-check

Answers "is this checkout healthy?" in one command: node version, single-copy dependency check
(esbuild/five duplicate-toolchain traps), golden snapshot md5, test count expectation, catalog
counts, i18n key parity. Prints a compact table, `--json` for the agent. This is the tool that makes
*my* first action in a session cheap instead of a multi-step archaeology dig.

### 1.3 `catalog` — the catalog as a queryable table

`catalog [--json] [--gaps] [--category X]`: every widget/block with category, default size, event,
inspector fields, and — the important column — **completeness**: does it have an emitter, a renderer
branch, inspector field labels, a golden fixture, a scale-fixture entry?

`--gaps` lists only the holes. This turns "did I register everything?" into a command instead of a
review.

### 1.4 `new-widget` / `new-block` — the "faster adding/combining" part

Scaffolds every registration point for a new widget in one go and **fails loudly if the list of
registration points changes**. Concretely, `new-widget button-copy`:

1. appends a `WidgetDef` entry to `widgets/catalog.ts` (inserted in the right category block);
2. appends a `emit<Name>` stub to `widgets/emitters.ts` that returns a valid, minimal Compose widget;
3. appends an isolated renderer module `renderers/<type>.tsx` (see 1.6) and registers it;
4. adds `FIELD_LABELS` entries for its props;
5. adds a fixture entry so a golden snapshot appears automatically;
6. runs `tsc` + the targeted goldens and reports exactly what still needs a human decision.

`--dry-run` prints the diff. `new-block` does the same for logic blocks (defaults + `emit` stub +
fixture).

The point is not code generation for its own sake — it is that the scaffolder *knows the checklist*,
so a fourth registration point added later forces the scaffolder to be updated or its self-test
fails.

### 1.5 `check-exports` + `docs/API.md` — documentation that cannot rot

A doc-tests style check: every exported symbol from `src/core/*` must appear in `docs/API.md`, and
every symbol in `docs/API.md` must still exist. Adding a public function without documenting it fails
the check; deleting one without updating the doc fails it too. Follows the same principle as the
golden files: *the guard is a test, not a habit.*

### 1.6 Renderer seam — `renderers/` registry

`WidgetRenderer.tsx` is 705 LOC of `if (type === …)`. New widgets append to it, with no test proving
the branch exists. P1.0 introduces:

```
src/components/renderers/index.ts      REGISTRY: type -> React component
src/components/renderers/text.tsx      one widget, one file, testable in isolation
...
```

`WidgetRenderer` keeps the shared chrome (`wrapVisual`, media resolution, state interpolation) and
delegates the widget face. Behaviour is identical — proven by the existing `App.smoke` test plus a
new renderer-coverage test that asserts **every `WIDGET_DEFS` type resolves to a renderer**. That test
is what converts "silently grey box" into a red build.

### 1.7 `utils/err.ts` — failures that carry their own context

`explain(error, context)` produces a report with the failing area, the relevant ids, and the two or
three most likely causes. Replaces raw stacks in the diagnostics bundle and in agent-facing script
output.

### 1.8 Housekeeping

`tsconfig` strictness already on. Adds `npm run x` passthroughs so the toolkit is discoverable:
`doctor`, `catalog`, `new:widget`, `new:block`, `api:check`, `i18n:export`.

**Exit criteria for P1.0**

- `npm run doctor` green, `--json` parseable.
- `npm run x:new-widget demo` on a scratch branch touches all registration points, `tsc` clean,
  goldens generated, then cleanly reverted.
- Renderer-coverage test fails if a catalog entry loses its renderer (verified by temporarily
  breaking one).
- `api:check` fails on an undocumented export and on a stale doc entry.

---

## 2. P1.1 — Two-way state binding (the foundation)

The product promise ("logic as simple as possible") is unmet while `textfield` emits
`var input_<id> by remember { mutableStateOf("") }`: local, ephemeral, addressed by a generated name
that the UI has to know. Typed input is lost on navigation, and renaming a widget breaks the Kotlin.

**Model** (`core/model.ts`)

- `ElementProps.bind` — `''` (local) or `appState.<name>`.
- `StateVarType` grows `List<String>` and `List<Record>` (the missing half of "background logic";
  P1.2 consumes it). Migration **v2 → v3** stamps existing projects; `normalizeProject` re-stamps.
- `local` binding emits `rememberSaveable` so rotation/navigation keeps typed input.

**Emitter** (`widgets/`, `kotlinExporter.ts`)

- A single resolver, `bindingOf(el)` → `{ kind: 'local' | 'state', varName, readExpr, writeExpr }`.
  *No emitter may invent a variable name* — this is the rule that kills the "rename breaks Kotlin"
  class, and it is enforced by a lint rule in P1.5.
- `textfield`/`switch`/`checkbox`/`slider` use `readExpr` / `writeExpr` instead of `input_<id>`.
- Blocks (`setText`, `validate_input`, `toggle`, `set_state`) resolve targets through the same
  resolver, so they no longer reference generated identifiers.
- Validation: binding to a missing `appState` variable is an **error** in `validate.ts`; binding a
  `textfield` to a `Boolean` is an error too (type mismatch), because both produce Kotlin that
  compiles but misbehaves.

**Inspector**: a "Bindung" row (`Keine (lokal)` / `appState.<var>`), filtered to compatible types.

**Guardrail**: golden snapshots change *by design* here — the diff must be reviewed once, and the new
snapshots must show `appState.x` on bound widgets and `rememberSaveable` on unbound ones.

**Exit criteria**: a form whose field is bound to `appState.email` keeps its value across navigation;
the emitted Kotlin contains no `input_<id>` for bound widgets; validation rejects incompatible
bindings; goldens reviewed and updated deliberately.

---

## 3. P1.2 — Components, LazyList, Repeater (the big one)

> **Landed so far:** component masters + instances (model, emitter, validation, palette, inspector,
> canvas/preview rendering), `LazyList` with `List<String>`/`List<Record>` state, dot-path collection for
> lists. **Open:** Repeater (bind any container to a collection), nested components, drag-to-palette for
> components. The schema is at v4.

### 3.1 Component master/instance

`Project.components: ComponentDef[]` (`{ id, name, root: Element tree, props }`). An instance is an
`Element` of type `component` with `props.componentId` and text/media overrides only.

Emitter: one `@Composable fun MyCard(card: CardData)` per component, instances call it. This is also
exactly what the later targets need (one function in React, one `QWidget` subclass in Qt), which is
why it belongs in P1 rather than in the Kotlin emitter's private toolbox.

Editor: *Create component* from a selection; instances render the master with overrides highlighted.
Renaming the master updates every instance (references, not copies).

### 3.2 LazyList + list state

`LazyList` widget (`LazyColumn`/`LazyRow`) with an item template bound to a `List<T>` appState var;
`item`/`index` in scope inside the template. Preview renders a bounded number of rows and reports the
bound list length.

### 3.3 Repeater

Bind any container to a collection; children get `item`/`index`. Implemented on top of the same
collection state, so it is one concept with two presentations.

**Exit criteria**: a detail screen built from one template + one bound list produces a single
`LazyColumn` with `items()`, not N copies; a component used 3x produces one `@Composable`.

**Result:** both proven by `component.export.test.ts` (7 tests) and `lazy.bound.test.ts` (5 tests) —
including "an instance is one call, not an inlined copy" and "a deleted master emits a comment, not a
call to a function that does not exist".

---

## 4. P1.3 — Preset library as data (`presets/` format) — **landed**

`templates.ts` was 1 237 LOC of hand-written project documents, loaded eagerly. It is now **88 lines**
of metadata + instantiation; the content is JSON. Full reference: [`PRESETS.md`](./PRESETS.md).

**Format** (as planned): `presets/*.json` + a derived `manifest.json`, validated at build time.
Two shape decisions came out of the conversion:

- **`kind: "app"` keeps the screens out of `document`** (`"document": {…}, "screens": [{…}]`). Nested
  screens made every app preset a single un-reviewable diff; split, the file reads as the document plus
  its screens.
- **`kind: "snippet"` carries `$uid` id templates, never literal ids.** An element id is a local
  binding (blocks and connections point at it), so it must be stable *within* one insertion and fresh
  *across* insertions. `$uid:<name>` is what lets a block target a sibling field. App presets are
  documents and keep their literal ids — that is why the four shipped templates still produce the
  exact Kotlin the goldens recorded.

**Tooling:** `presets:validate` (format, ids, catalog, tokens, manifest, no target-specific code),
`presets:validate --write-manifest`, `presets:build` (+ `--check`), `presets:new`, `presets:bench`.
`doctor` gained a `presets` row that fails on a format error *and* on a stale generated chunk.

**Lazy loading:** one module per category (`src/presets/generated/<chunk>.js`) plus a generated import
map. The studio imports the index (metadata) and a category only when it is opened; `insertSnippet` is
async and resolves the preset *before* its mutation, so the theme tokens resolve against the live theme.

**Conversion was proven, not asserted:** `src/core/__fixtures__/legacy-snippets.json` was captured from
the deleted factories on the last commit that had them; `presets.test.ts` compares the JSON-derived
elements against it element for element, and checks the generated chunks against the JSON.

**Exit criteria — met:**
- adding a preset = drop a JSON file + `presets:validate` + `presets:build`, no TypeScript edit;
- startup cost is measured, not claimed: `presets:bench` reports **144 B of index per preset**,
  **0.099 ms** to parse a 200-preset index, and **~1.9 MB** of payload that is never fetched;
- `templates.ts` 1 237 → 88 lines; the four app templates are JSON with unchanged exported Kotlin
  (the only golden change is the derived block-local names, 84 lines, listed in the commit).

**Cost that was accepted:** the main bundle grew 716 → 735 kB raw (**212 → 214 kB gzip**). The app
presets are imported synchronously because `APP_TEMPLATES.create()` is called by the export gate and
the golden snapshots; before, they were TypeScript literals in the same bundle.

---

## 5. P1.4 — `stringResource` emission — **landed**

Every user-visible label used to be a Kotlin literal, so no exported app could be translated.
`stringsXml()` wrote one string (`app_name`) and nothing else.

**What the rule is:** a string becomes a resource when it is static text a user reads. It stays a Kotlin
expression when it is not — interpolated text (`${appState.count}`) cannot be a resource, symbols are not
language, and internal identifiers never were text.

- `core/strings.ts` — the registry, key derivation (`<screen-id>_<element-id>_<field>`), the
  translatable-ness predicate, Android name sanitisation, and **one** XML escaper (apostrophe, `%`,
  `&`, `<`, `>`, leading `@`/`?`, newlines, UTF-8 pass-through).
- `EmitContext.stringExpr` / `itemExpr` — the single decision point. Widgets call `textExpr`; the few
  paths that resolve text themselves (input placeholder, image placeholder, nav-bar labels, dialog copy,
  snackbar messages) call these, so "this widget forgot resources" is not a per-widget question.
- Strings touched that the plan had not listed: the **initial value** of a `setText` target's state,
  dialog title/message/buttons, snackbar message + its "OK" action, list labels, and the image
  placeholder. Each was found by asserting "no hard-coded label survives", not by reading the code.
- `strings.xml` is generated from the *same* registry the Kotlin reads, so a reference can never be
  undeclared. Locales: `project.extensions.locales.others` → `values-<tag>/strings.xml`, with
  `extensions.i18n.<tag>` translations and default-text fallback.
- New export-gate rules: `undeclared-string` (blocking) and `invalid-string-name` (blocking). They run
  over the real export, so an emitter that registers into the wrong registry fails the gate.

**Exit criteria — met:**
- an exported app's UI strings all come from `strings.xml`: the P1.4 test scans every shipped export
  for `Text("…")` and finds only the one legitimate interpolated string;
- goldens show `stringResource(...)`: 111 substitutions across the goldens, reviewed as a
  substitution-only diff (no other line changed);
- apostrophe / `%` / umlaut / `&` / `<` / leading `@` round-trip through aapt escaping in tests.

**Known gap:** `values-<tag>` is emitted only when a project declares other locales. The shipped
templates do not, so their exports have one `values/` file — the mechanism is tested, the content
decision is the user's.

### Follow-up landed with P1.4 (size debt paid where it was safe)

Three extractions, none behaviour-changing, each verified rather than assumed:

| Extraction | Before → after | Proof |
| --- | --- | --- |
| `core/kotlinSources.ts` (base imports + `ActionRegistry.kt` + `MainActivity.kt`) | 1 391 → 1 322 | goldens unchanged |
| `components/inspector/sections.tsx` (project, screen, field editor, logic overview) | 2 534 → 2 057 | **byte-identical inspector DOM** on all four tabs, before vs after (`md5` equal) |
| `kitchen-sink` UI test (`src/ui.e2e.test.tsx`) | new, 6 tests | clicks the real app: preset insert, template load + unsaved guard, locale switch, all four inspector tabs |

The DOM-equality check is the reason this was safe: a section that renders nothing still typechecks.
While writing it, `ScreenSection` *was* empty for exactly that reason — the UI test caught it, which is
why the extraction is now covered by a test that would fail if any section went dark.

Remaining over-budget: `InspectorPanel` (block cards + element properties are the bulk; the next split is
by panel page, with the same DOM-diff check), `useDocument` (1 590), `PreviewModal` (921).

---

## 6. P1.5 — Conformance harness (specified, not built)

Golden *state traces*: run a scripted scenario (navigate, type, toggle, http) through the preview
interpreter and through the emitter's logic, assert identical state transitions. Interpreter-only
first (fast, ~1 day); optional `kotlinc` compile of one representative fixture per widget in CI
(slower, needs a JDK, catches invalid Kotlin). This is where "proof" for preview/export parity begins
— the machinery from P1.0 is its prerequisite.

## 7. P1.6 — Patch-based undo (specified, not built)

Replace the per-mutation full-project JSON clone (measured: part of the 16 ms keystroke budget at
5 000 elements) with a command/patch log. Coalescing and gesture boundaries already exist in
`undoCoalesce.ts`, so this is a storage change behind an existing interface.

## 8. Deliberately out of scope

Two-way binding for *custom plugin widgets* beyond declared props (needs a plugin contract revision),
Room/DataStore, deep links, a11y pass, Room-style DB designer, any second target, in-browser
APK/Gradle build.
