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

## 4. P1.3 — Preset library as data (`presets/` format)

Today `templates.ts` is 1 407 LOC of hand-written project documents, loaded eagerly. That does not
reach 1 000 templates and does not survive a second target.

**Format** — a preset is data, validated at build time:

```json
{
  "id": "dashboard-stats",
  "name": "Dashboard · Kennzahlen",
  "tags": ["dashboard", "kpi"],
  "screens": 1,
  "requires": { "widgets": ["card", "text"], "state": ["List<Record>"] },
  "document": { "…": "partial project: screens/elements/state, no Kotlin, no colours hardcoded" }
}
```

- `presets/*.json` with a `manifest.json` index; `presets:validate` (part of `doctor`) checks schema,
  unique ids, that every referenced widget exists, and that a preset never contains target-specific
  strings.
- `presets:build` compiles JSON → a lazily imported TS chunk per category, so the library is
  searchable and instant without loading 1 000 documents.
- The existing 35 templates are converted mechanically; `templates.ts` keeps its public API so the UI
  does not change in the same commit.

**Exit criteria**: adding a preset = dropping a JSON file + running validate. No TypeScript edit.
Startup cost unchanged with 200 presets (measured, recorded in the PR).

---

## 5. P1.4 — `stringResource` emission

`stringsXml()` currently writes one string (`app_name`) and every label is inlined into Kotlin, so no
exported app can ever be translated. Retrofitting this after a 4th emitter exists is expensive, which
is why it is in this packet.

- `core/strings.ts`: a `StringsRegistry` collecting `(key, value, comment)` per screen/element;
  keys `screen_<route>_<elemid>_<field>`; deduplicated by value.
- Emitters take text from the registry (`c.string(el, 'text', value)` → `stringResource(R.string.…)`)
  for **user-visible literal text**, while interpolated/dynamic text stays a Kotlin expression.
- `strings.xml` per locale in `res/values/`, plus `values-de/` when the project declares a locale.
- Escape/quote rules live in one place, with tests for apostrophes, `%`, `&`, newlines and non-ASCII.
- Validation: `strings.xml` name validity (`[a-z0-9_]`, no leading digit) is an export-gate warning.

**Exit criteria**: an exported app's UI strings all come from `strings.xml`; goldens show
`stringResource(...)`; a fixture with an apostrophe/`%`/umlaut round-trips correctly.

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
