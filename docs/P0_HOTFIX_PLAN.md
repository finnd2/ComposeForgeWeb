# P0 Hotfix Packet — Execution Plan

**Goal of this packet:** make the existing app *trustworthy* — no silent data loss, no crashes that
kill the studio, no Kotlin that fails to compile in Android Studio — and install the guard rails that
make 300 blocks and a second target survivable.

**Rule for this packet:** stability before functionality. Nothing in here adds a feature a user can
see, except the removal of failure modes. Every item is independently revertable (one commit each)
and lands with a test.

Companion document: `docs/ROADMAP_STABLE.md` (the full must-have list).

---

## 0. Verified starting state

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | clean |
| `npm test` | **does not exist** |
| `node --test src/core/core.test.ts` | **fails to run** — `.ts` + extensionless imports; needs `tsx` |
| `npx tsx --test src/core/core.test.ts` | 10 pass (manual invocation only) |
| CI | none, no `.github/` |
| Error boundaries | 0 |
| Emitter syntax validation | none |

So: 10 tests exist and pass, but *nothing runs them automatically*. That is item 1.

---

## 1. P0-A — Guard rails (must land first)

Nothing else is safe to touch before this, because every later item needs a way to prove it changed
nothing except what it intended.

### 1.1 Make the test suite runnable (`package.json`, `vite.config.ts`)
- Add `vitest` + `jsdom` as devDependencies; `vite.config.ts` gets a `test` block
  (`environment: 'node'` default, `jsdom` per-file via `// @vitest-environment jsdom`).
- Convert the 10 existing `node:test` cases in `src/core/core.test.ts` to `vitest`
  (`describe/it` are compatible; `assert` → `expect`). Mechanical, no logic changes.
- Scripts: `test`, `test:watch`, `typecheck` (`tsc --noEmit`), `verify` (`typecheck && test`).
- Commit `package-lock.json` (currently untracked and absent from the repo).
- **Why vitest over keeping `tsx`:** the packet adds a component test for error boundaries (§4), which
  needs DOM. One runner now beats two later. `tsx` remains the zero-config fallback if vitest fights the
  build.

### 1.2 Golden emitter snapshots — the safety net (`src/core/__fixtures__/`, `emitter.golden.test.ts`)
- Fixture projects: one minimal, one from each of the 4 app templates, one per widget type and one
  per block type (auto-generated from `WIDGET_DEFS`/`BLOCK_DEFS`, so the catalog cannot grow without
  a fixture).
- Snapshot the full emitted file set (`exportKotlinCompose` + `androidProjectFiles`) as `.snap`/`.txt`.
- **First run snapshots current output as-is, including current bugs.** That is the point: the snapshot
  becomes the proof that later refactors (registry split, binding model) are behaviour-neutral, and any
  *intended* output change has to be reviewed as a diff.

### 1.3 Emitter structural lint (`src/core/emitterLint.ts`)
A cheap validator over emitted files, run in tests *and* before every export:
- balanced braces/parens/brackets per file, no unterminated string literal
- `return@X` where `X` is not a lambda that encloses the site
- references to `input_<id>` for an element that is no longer a local-state field
- empty `{ }` handler where a block is configured
- duplicate top-level declarations in a file (`var input_x` emitted twice)
- every referenced generated symbol (`text_<id>`, `visible_<id>`, state var) is actually declared

Real `kotlinc` compilation belongs in P1 CI (needs a JDK in the runner). This lint catches the three
known bugs today, in milliseconds, with zero toolchain.

### 1.4 CI (`/.github/workflows/verify.yml`)
`npm ci` → `npm run verify` → upload the golden snapshot diff on failure. Bundle-size budget comes in P1.

**Exit criteria:** `npm ci && npm run verify` is green from a clean clone, and a deliberately broken
emitter makes CI red.

---

## 2. P0-B — Emitter correctness (the confirmed bugs)

### 2.1 `validate_input` emits `return@Button` on any widget (registry.ts:~1179)
Today the emitter hardcodes the receiver, so on a FAB / icon button / list row the exported Kotlin does
not compile. Note `listitem` doesn't even have a lambda receiver — it uses `Modifier.clickable`, so
there is no label to return to at all.

**Fix: stop depending on the widget type.** Add `earlyExit: boolean` to `BlockFragment`
(`emptyFragment`), set it in `validate_input`, and have `clickLines`/`callback` wrap the whole body in
`run { … }` when any block requests it:

```kotlin
onClick = { run {
    if (input_x.isBlank()) { Toast.makeText(ctx, "…", Toast.LENGTH_SHORT).show(); return@run }
    // …remaining blocks still execute correctly
} }
```

Uniform across all 22 widgets, no widget→label map to maintain, and it also fixes the subtler bug that
blocks *after* a failed validation currently never run. Same treatment for any future block that needs
an early exit.

### 2.2 `http_get` ignores `jsonField` and swallows failures (registry.ts:~1213)
`jsonField` is defined, offered in the inspector and used by the PulseFit template, but the emitter does
`readText().take(240)` and assigns the raw body.

- Extract via `org.json.JSONObject` — **already on Android, zero dependency added**:
  `JSONObject(body).optString(jsonField, fallback)`, with dotted-path support (`a.b`) and array index
  (`a[0].b`) through a small generated helper in `DataHelpers.kt` (only emitted when used).
- Add timeout (`HttpURLConnection` with `connectTimeout`/`readTimeout`) instead of bare `URL.readText()`.
- Add `errorState` param: on exception, write the fallback and set the error flag, so the UI can show a
  real error state instead of silently freezing on the fallback.
- Cap the response *after* extraction, not before.

### 2.3 Prove the visibility/text helpers actually work
`toggle` / `show` / `hide` / `setText` emit references to `visible_<id>` / `text_<id>`. No test covers
them. §1.3's "symbol is declared" check will catch the case where they reference a variable that the
target element never declares. Fix whatever it finds; if it's clean, the golden test locks it in.

**Exit criteria:** every widget × every block combination passes the structural lint, and the exported
`PulseFit` template's `jsonField: 'tip'` path actually produces a field extraction.

---

## 3. P0-C — Data safety (highest user risk)

### 3.1 `schemaVersion` + migration registry (`core/model.ts`, new `core/migrations.ts`)
- `Project.schemaVersion: number`, `CURRENT_SCHEMA_VERSION = 1`.
- `normalizeProject` becomes: read version (missing → 0) → apply ordered migrations → normalize.
  Existing tolerant normalisation stays as the final safety net.
- Migration tests with fixture JSONs of the old shapes (v0 → v1 covered by a no-op that just stamps
  the version, so the *mechanism* is proven before it's needed).
- **This is the cheapest it will ever be.** After the first real model change it costs data loss.

### 3.2 Autosave must fail loudly (`hooks/useDocument.ts:135`)
Today:
```ts
try { localStorage.setItem(STORAGE_KEY, JSON.stringify(project)); }
catch { /* Ignore quota exceeded errors */ }
```
Full storage → the user keeps editing → everything since the last successful write is gone, silently.

- Detect quota errors (`QuotaExceededError`, `NS_ERROR_DOM_QUOTA_REACHED`, code 22) vs. other errors.
- On failure: blocking banner — *Sofort exportieren* / *Speicher freigeben* — plus a persistent
  "nicht gesichert" state in the title bar. Never swallow.
- Debounce writes (400 ms) and flush on `pagehide` / `visibilitychange` instead of writing the whole
  project on every keystroke.
- Also guard `JSON.stringify` itself (cycles/bigint) — a throw here currently kills the whole effect.

### 3.3 File-based saving as the primary path (`core/fileStore.ts`)
`localStorage` must stop being the primary store; it is the *cache*.
- File System Access API: *Speichern unter* → persist the `FileSystemFileHandle` in IndexedDB →
  subsequent saves write directly to disk (still the same `.composeforge.json` format).
- Fallback (Firefox/Safari): download + `showOpenFilePicker`-less import, with the existing
  `importProjectJson`.
- Recovery journal: keep the last 5 snapshots under a separate key so a corrupt project can always be
  stepped back, independent of the undo stack.

### 3.4 Media must never re-enter the project JSON (`core/mediaStore.ts`)
There's already a legacy-migration effect in `useDocument` that converts inline `data:image/…` to
`idb://` refs. Add an invariant + test: a project containing any `data:` URL in `props.src` is rejected
by `normalizeProject` (rewritten in memory, never written back), and the exporter references drawables,
not base64. This is what keeps projects small enough for a 300-block library and Git.

### 3.5 Undo — only the worst offender, not the rewrite
Full patch/command model is P1. In P0: coalesce consecutive edits of the same `(elementId, key)` inside
500 ms into one history entry, and confirm `updateGeometryLive`/`beginGesture`/`endGesture` don't clone
per pointer move. Measure with the 50-screen fixture; record the number in the PR.

**Exit criteria:** kill the browser mid-edit → project recoverable from journal; fill the quota → banner
appears instead of silence; `schemaVersion` present in every saved file.

---

## 4. P0-D — Error containment

### 4.1 `ErrorBoundary` (`src/components/ErrorBoundary.tsx`)
Class component, `resetKeys`-aware. Mount at:
- **App root** — fatal screen: *Neu laden*, *Projekt exportieren*, *Diagnose exportieren*, and
  "letzte Sicherung wiederherstellen" (from §3.3 journal). A white screen with no way to get the
  project out is the worst possible failure.
- **Each panel**: LeftPanel, DesignCanvas, InspectorPanel, each modal, each bottom dock.

A crashed inspector must not take the document with it.

### 4.2 Global error capture (`src/core/diagnostics.ts`)
`window.onerror` + `unhandledrejection` → in-memory ring buffer (last 50, with timestamps, app version,
`activeScreenId`, last 10 document actions) → *Diagnose exportieren* writes a JSON file. No network,
no telemetry in P0.

### 4.3 Transactional mutations (`hooks/useDocument.ts` `mutate`)
`mutate` already clones → applies → commits. Wrap the apply step so a throw keeps the previous state,
notifies, and logs to diagnostics. Then add `validateProject()` (duplicate ids, element outside screen
bounds sanity, dangling connection targets, block params pointing at deleted state/elements) and run it:
always in dev, and **on every export** — a project that fails validation cannot be exported silently.

### 4.4 Preview cannot crash the studio (`components/PreviewModal.tsx`)
User logic runs there (`executeBlocksAndNav`, `http_get` fetch). Wrap every dispatch in try/catch →
surface the error *inside the preview* as a toast with the block name. A bad `http_get` URL must never
white-screen the editor.

**Exit criteria:** throw deliberately in each panel → only that panel shows a fallback, canvas and
document stay alive; a throwing block shows a preview error, not a crash.

---

## 5. P0-E — Honesty & affordances

- **Rename `APK` → `Android-Projekt`** in the nav rail and header (`App.tsx:449` region) and add a
  capability table to `AndroidExportDock`: does / needs / does *not* do. Nothing in the app builds an
  APK; `./gradlew assembleDebug` or Android Studio does. Say so.
- `README.md`: same correction; mark in-browser build as "not in v1.0".
- `notify()` auto-expires (5 s) with an error-severity variant that doesn't (add `notify(msg, level)`).
- Surface `doc.dirty` consistently in the title bar and before destructive actions (load template /
  new project currently discard work with no confirmation — verify and fix).

**Exit criteria:** no string in the UI promises a capability the code doesn't have.

---

## 6. P0-F — i18n: the decision, landed minimally

**Short answer to your question: no YAML at runtime, no transpile step for the app.**

I'd use **typed TS catalogs** as the source of truth, with YAML only as a build-time export for
translators:

```
src/i18n/en.ts          // export const en = { 'inspector.radius': 'Radius', … } as const
src/i18n/de.ts          // satisfies typeof en   ← missing key = compile error
src/i18n/index.ts       // t(key, vars?) → 15 lines, no runtime lookup cost
scripts/i18n-export.ts  // optional: writes locales/de.yaml for translation review
```

Why this and not YAML:
- YAML in the browser needs a parser (~40 KB gzipped) and gives you **zero** key safety.
- Typed catalogs make a *missing German string a build error* — the single most valuable property of a
  two-locale product. No codegen, no parser, no transpile step, tree-shakeable, ~8 KB gzipped for both
  locales. The "bloat" argument favors TS here, not YAML.
- If translators or a TMS need neutral files, generate YAML *on demand* (`npm run i18n:export`) — that's
  the only place YAML belongs.

**The part that actually matters at 300 blocks:** do **not** put block/widget labels and descriptions in
the UI dictionary. Catalog strings belong to the catalog (they already do for plugin manifests:
`PluginManifest.label/description`). Otherwise every new block forces edits in every locale file — that
is the real bloat, and it explodes at 300 blocks. Rule:

| Kind of string | Where it lives | Translated by |
| --- | --- | --- |
| UI chrome (menus, tooltips, ~129 literals) | `src/i18n/*.ts` | TS catalogs |
| Block / widget / plugin / template labels + descriptions | inside the definition | the definition (optional `labelDe`) |
| Strings in the *generated app* | `strings.xml` + `stringResource()` | Android `values-de/`, `values-fr/`… |

That third row is a **separate mechanism** and must not be confused with the studio layer: the generated
app gets `res/values/strings.xml` per locale. That is scheduled for P1 (§3.1 of the roadmap) because
retrofitting it across 22 emitters later is expensive — but it is *not* this packet.

**P0 scope for i18n:** `src/i18n/` + `t()` + `en`/`de` parity test + *only the new P0 strings*
(banners, errors, diagnostics). The 129-string sweep is mechanical P1 work and doing it during a bugfix
packet is exactly the unfinished-building trap. Add an ESLint rule in P1 that forbids raw literals in JSX.

---

## 7. P0-G — Library-scale structural prep (300 blocks, later PyQt presets)

Cheap, mechanical, zero behaviour change — validated by §1.2 snapshots.

### 7.1 Split `registry.ts` (1 253 LOC)
```
src/core/widgets/        text.ts, button.ts, containers.ts, …
src/core/widgets/index.ts   merges into WIDGET_DEFS / WIDGET_MAP
src/core/blocks/         state.ts, navigation.ts, ui.ts, data.ts, forms.ts, …
src/core/blocks/index.ts    merges into BLOCK_DEFS / BLOCK_MAP
src/core/registry.ts     keeps only shared helpers (kstr, kColor, kIdent, EmitContext)
```
170 lines of block definitions and ~600 lines of widget emitters currently share one file. At 300 blocks
that file is unmaintainable and the merge index is also the seam where per-group lazy loading (`import()`)
can later cut initial bundle size. Do the split now, defer the lazy loading.

### 7.2 Presets must stay target-neutral
This is the answer to "if PyQt6 arrives there needs to be a lot of preset stuff ready": a preset library is
only reusable if it is expressed in the **document model**, not in Kotlin.

- `templates.ts` (1 402 LOC) already builds documents (`makeEl(…, 'card', …)`) — good, keep it that way.
  No Kotlin strings in the preset layer, ever.
- Block the common failure mode now: element props are Compose-flavoured (`elevation`, `radius`,
  `gradientAngle`). When the Qt/React emitters arrive they need a *style vocabulary*, not Compose props.
  P0 only enforces the boundary (presets emit document data, nothing else); the token layer is P1 §3.2.

### 7.3 Catalog scale — measure before optimizing
300 blocks in the palette ≈ 300 small DOM nodes; that is not a performance problem.
Do **not** add virtualization in P0. Add only a search/filter box to the palette (users need it at 300
items regardless) and record a measurement in the PR: palette open time + canvas fps with the
50-screen/5 000-element fixture.

**Exit criteria:** `registry.ts` < 150 LOC, all snapshots byte-identical, palette searchable.

### 7.4 Completion record (landed)

| Exit criterion | Result |
| --- | --- |
| `registry.ts` < 150 LOC | **33 LOC** — pure re-export barrel |
| Snapshots byte-identical | ✅ `emitter.golden.test.ts.snap` md5 `a77c271f9f1b8da2ed3613cc9ed81132`, unchanged across the split |
| Palette searchable | ✅ search box (label / type / category) + category chips were already present in `LeftPanel`; verified, no change needed |

New layout:

```
src/core/widgets/shared.ts    BlockFragment, WidgetDef, BlockDef, EmitContextLike,
                              k-helpers (kstr, kColor, kIdent, …), routeOf, safePackage
src/core/widgets/emitters.ts  19 export function emit* — one per widget
src/core/widgets/catalog.ts   WIDGET_DEFS / WIDGET_MAP / getWidgetDef
src/core/blocks/catalog.ts    resolveConnection, BLOCK_DEFS / BLOCK_MAP
src/core/registry.ts          re-exports only (public surface unchanged)
```

The public surface is identical: every name the old file exported is still exported from
`registry.ts`, and the `emit*` helpers stay module-private exactly as before. Lazy-loading the
per-group modules is deliberately deferred (§7.1), but the seams now exist.

### 7.5 Measurement (50 screens / 5 000 elements)

Fixture: `src/core/__fixtures__/scale.ts` (`buildScaleProject()`), measured by
`src/core/scale.measure.test.ts`, which also **asserts the fixture project validates clean** and lints
with zero errors — so the numbers below are for a *valid* project, not a pathological one.

| Step | Time | Notes |
| --- | --- | --- |
| Fixture build | 15 ms | 50 screens, 5 000 elements, every widget type + one logic block each |
| Palette filter | < 0.01 ms / keystroke | full catalog, 50 iterations in 0.4 ms — no virtualization needed, as predicted |
| `validateProject` | 9 ms | 0 issues |
| Kotlin export | 409 ms | 57 files, 4 291 kB |
| Emitter lint | 1 580 ms | 0 errors |
| Canvas fps | **not measured** | needs a real browser; no headless browser in the build environment. Recorded as unmeasured rather than guessed — see the P1 note below |

Two findings worth carrying into P1:

1. **Palette scale is a non-issue** (confirms §7.3): 0.01 ms per keystroke means 300 blocks is still
   free. No virtualization.
2. **Emitter lint is the slowest step** and it is O(files × lines) with several regex passes per line.
   At 57 files it is 1.6 s — acceptable for an export-time gate, but it must **not** be put on a
   per-keystroke path in the code preview dock. If the code preview ever lints live, cache by
   `(file.path, code.length)`.
3. Canvas fps stays an open measurement: run the studio with `buildScaleProject()` loaded, scroll the
   canvas and pan for 10 s while recording a performance profile. Do that once a browser harness exists
   (Playwright is the natural choice) — until then the roadmap stays honest that it is unmeasured.

---

## 8. Ordering, size, and what "done" means

| # | Item | Size | Depends on |
| --- | --- | --- | --- |
| 1.1 | Vitest + scripts + lockfile | S | — |
| 1.3 | Emitter lint | M | 1.1 |
| 1.2 | Golden snapshots (incl. current bugs) | M | 1.1 |
| 1.4 | CI | S | 1.1 |
| 2.1 | `validate_input` → `run { }` | S | 1.2 |
| 2.2 | `http_get` + `jsonField` + errors | M | 1.2 |
| 2.3 | Visibility/text helper proof | S | 1.3 |
| 3.1 | schemaVersion + migrations | M | 1.1 |
| 3.2 | Loud autosave + debounce | S | — |
| 3.3 | File-based save + journal | L | 3.1 |
| 3.4 | Media invariant | S | 3.1 |
| 4.1 | ErrorBoundary everywhere | M | — |
| 4.3 | Transactional mutate + validateProject | M | 4.1 |
| 4.2 | Diagnostics capture | S | 4.1 |
| 4.4 | Preview isolation | S | — |
| 5 | Honesty pass | S | — |
| 6 | i18n scaffold (new strings only) | S | — |
| 7.1 | registry split | M | 1.2 |
| 7.3 | Palette search + measurement | S | 7.1 |

Suggested order of landing: `1.1 → 1.3 → 1.2 → 1.4` (rails), then `4.1 → 4.3 → 4.4` (containment, so
subsequent breakage is survivable), then `3.2 → 3.1 → 3.4 → 3.3` (data safety), then `2.1 → 2.2 → 2.3`
(emitter bugs, now provable), then `5 → 6 → 7.1 → 7.3` (cleanup and seams).

**Packet is done when:**
1. `npm ci && npm run verify` green from a clean clone, CI enforcing it.
2. Every generated fixture passes the structural lint; `PulseFit` extracts `jsonField`.
3. Quota exhaustion shows a banner; killing the browser mid-edit loses nothing recoverable.
4. A deliberate throw in each panel is contained; a throwing block doesn't crash preview.
5. `schemaVersion` in every project file, with a proven migration path.
6. No UI string promises an APK.
7. `registry.ts` < 150 LOC, snapshots byte-identical.

**Status: P0-A … P0-G landed on branch `arena/9c42097d-composeforgeweb` (PR #1).** 253 tests green,
`npm run verify` + `npm run build` clean, golden snapshots byte-identical to the pre-hotfix baseline
where they were meant to be and deliberately changed where §2 fixed a bug. Remaining P0-adjacent work
that this packet deliberately left out is listed under "Deliberately not in P0" above; the two items to
carry forward are the canvas-fps measurement (§7.5) and the 129-literal i18n sweep.

**Deliberately not in P0** (they change the model and need the rails first): two-way state binding,
components/instances, `LazyList` + list state types, patch-based undo, i18n sweep, `stringResource`
emission, layout/style token abstraction, APK building, any second target.

---

## 9. Risk notes

- **Golden snapshots will look ugly on day one** (they encode the bugs). That is intentional; §2 changes
  them with a reviewed diff.
- **`3.3` (File System Access) has browser-support edges.** Firefox/Safari fall back to
  download + import; the journal (§3.3) and loud autosave (§3.2) still protect them. Don't block the
  packet on it — it can ship a commit later than the rest.
- **`validateProject` may surface pre-existing invalid projects** (dangling connection targets after
  deleting an element). Expect it to fail on existing demo/template data; fix `cleanConnections` first
  rather than loosening the validator.
- **Vitest conversion touches the only tests we have.** Do it in one commit, verify 10/10 still pass,
  and only then start changing emitters.
