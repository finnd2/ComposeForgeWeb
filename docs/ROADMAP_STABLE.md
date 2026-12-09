# ComposeForge — Must-Have Features for the Next Stable Version

**Scope of this document:** what has to be true before the Kotlin/Compose target can be called
"stable", plus the architecture decisions that decide whether the later targets
(PySide6/PyQt6, React/React Native, Tauri/WebView2) are a rewrite or a two-week job.

Status legend: `[P0]` blocking for stable · `[P1]` needed for a credible v1.0 · `[P2]` post-1.0

---

## 0. Where the project actually stands (audited, not assumed)

Everything below was verified against the source on `main` @ `347d03a`.
This matters, because the plan only makes sense if we agree on the starting point.

**Solid already**

| Area | Evidence |
| --- | --- |
| Clean core/UI separation | `src/core/*` is DOM-free and unit-tested (10 tests, all pass) |
| `tsc --noEmit` is clean | verified in this branch |
| Codegen breadth | 22 widgets + 15 logic blocks, 1 253 LOC `registry.ts` |
| Material 3 theming | 6 presets, full color roles → `AppTheme.kt` |
| Motion engine | enter/tap/loop presets, easings, stagger, screen transitions → `MotionHelpers.kt` |
| Plugin manifests | Coil, Icons-Extended, Lottie, Retrofit, CameraX; Gradle/permissions injected only when enabled |
| Diff-aware re-export | baseline fingerprints, protected user-owned files, selective update ZIP |
| Media pipeline | IndexedDB `idb://` refs so project JSON stays small and Git-friendly |

**Gaps that block "stable" (all confirmed in code)**

1. **No two-way state binding.** `textfield` emits `var input_x by remember { mutableStateOf("") }` —
   local, ephemeral state. `setText`/`validate_input` address it by the variable name `input_<elementId>`,
   i.e. the UI knows the *generated* variable name. Nothing binds a widget to `AppState`.
   Consequence: typed input is lost on recomposition/navigation, and forms can't feed logic.
2. **`validate_input` emits `return@Button`** — hardcoded to the Button receiver. It silently
   produces invalid Kotlin when used on a FAB, icon button, list row or outlined button.
3. **`http_get` ignores `jsonField`.** The param is defined and used in templates, but the emitter
   does `readText().take(240)` and assigns the raw body — no JSON field extraction.
4. **Only one widget instance per screen.** `screen.elements` is flat with document-coordinate
   `x/y`; `column`/`row` containers only reorder absolute children (`arrangeContainerChildren`).
   There is no repeat/list construct at all: zero `LazyColumn`/`LazyRow`/`items()` in the exporter.
5. **No reusable components / variants.** `grep` for component/instance/master/variant in `core/`
   returns nothing. Every screen is a copy. This is the single biggest scaling problem for a
   "giant library".
6. **No schema version field.** `normalizeProject` is defensively tolerant, which is good, but with
   no `schemaVersion` there is no place to key migrations. Silence here is a guaranteed
   data-loss path the first time the model changes after users have projects.
7. **Autosave fails silently.** `localStorage.setItem` is wrapped in `catch {}` with the comment
   *"Ignore quota exceeded errors"*. Full-quota = the user keeps editing and loses everything with no
   warning. `Project` is one monolithic JSON blob.
8. **Undo is full-project deep clones**, max 80 entries, per keystroke. Every keystroke deep-clones
   the entire project. No command/patch model.
9. **No error boundaries, no error state anywhere.** `ErrorBoundary` appears zero times. Any
   exception in the 2 318-line inspector or 1 094-line canvas white-screens the whole studio,
   with autosave already broken.
10. **All UI strings hardcoded German** (~129 literals in JSX), no i18n layer. Same for the exported
    app: `stringsXml()` writes exactly one string (`app_name`), and the exporter never emits
    `stringResource(...)` — every label is inlined into Kotlin. The *generated* app can never be
    localized. That's a product limitation, not a cosmetic one.
11. **No `test` script, no CI, no lockfile policy.** Tests only run via `npx tsx --test`.
    22 of 37 widget/block types have no direct test reference.
12. **"APK" is misleading.** Nothing builds an APK. `SETUP-APK.md`-style instructions say
    `./gradlew assembleDebug` or open in Android Studio. The nav rail entry labelled *APK* promises
    something the product doesn't do.

---

## 1. The decision that everything else depends on `[P0]`

> **Is ComposeForge a Kotlin code *generator* or a *cross-platform app framework*?**

The current design answers "generator": one AST → one emitter → Kotlin files. That answer is
correct for the Kotlin target, and it is exactly the answer that makes targets 2–4 painful later,
because:

- web/React needs real DOM/JSX semantics, not `offset(x, y)` absolute boxes;
- PySide6 needs Qt layouts, not Compose modifiers;
- an interpreter-only "preview" diverges from generated code the moment logic gets non-trivial —
  today it already does (preview runs logic in JS, export runs it in Kotlin; **the two are
  maintained separately and nothing tests that they agree**).

**Recommendation: commit to an Interpreter-first architecture before v1.0.**

```
                    ┌──────────────────────────────┐
   .cfproject.json  │  Document  (schemaVersion)   │
                    └──────────────┬───────────────┘
                                   │  normalized, single source of truth
                    ┌──────────────┴───────────────┐
                    │  Runtime IR / VM (pure TS)   │   ← logic, expressions, state, nav
                    │  deterministic, event-sourced│
                    └───┬──────────┬──────────┬────┘
                        │          │          │
                   Preview UI   Emitter A   Emitter B  …
                    (React)     (Kotlin)   (Qt/React/…)
```

Rationale, concretely:

- **`js/core` stays the source of truth and must run on Node as a real package.** Right now
  `exportDiff`, `previewRuntime`, `motion` are pure and could become `@composeforge/core` tomorrow.
  That single step is what makes "more targets" cheap and the Tauri/WebView2 option irrelevant —
  the core is already portable.
- **Emitters become thin and testable.** A widget def should own *semantics* (this is a text input bound
  to `state.x`) and each target owns a *renderer* (how to draw it). Today `registry.ts` fuses both;
  splitting it is the highest-leverage refactor in the codebase and it is bounded work (~1 200 LOC).
- **Emit-interpreter agreement must be a test, not a hope.** Golden-file tests: run a scenario on the
  VM, run the same scenario through the emitter, assert identical state traces. This is the only
  mechanism that keeps preview ≠ export from drifting for years.

If this is *not* done, the honest expectation is: target 2 costs 60–70 % of a rewrite, target 3 more.

---

## 2. P0 — Blocking for stable (Kotlin/Compose)

### 2.1 Two-way state binding `[P0]`
The core usability promise ("background logic as simple as possible") is unmet until a widget can be
bound to state declaratively.

- Every stateful widget gets a **bind** slot in the inspector: `none | local | appState.<var>`.
- Emitters use the binding instead of hardcoded `input_<id>` variables:
  `value = appState.email, onValueChange = { appState.email = it }`.
- `validate_input`, `setText`, `mutate_state` reference *bindings*, not generated identifiers.
  Removes the entire class of "renaming a widget breaks the Kotlin" bugs.
- `rememberSaveable` for local (unbound) widget state so rotation/navigation doesn't wipe input.
- Emitter contract: **no other emitter may reference a binding by its generated name.**

### 2.2 Fix the emitter correctness bugs `[P0]`
- `validate_input`: emit a labelled `return@<receiver>` resolved from the actual widget, or better,
  restructure to a guard function (`fun validateX(): String?`) with no early-return label at all.
- `http_get`: implement `jsonField` (parse JSON, extract path, typed fallback), add HTTP error
  handling, timeouts, and a real `errorState` target. Today it's `readText().take(240)`.
- Add a **generated-Kotlin syntax check** to CI. Cheapest possible: run the exported fixture projects
  through `kotlinc -Xskip-metadata-version-check` (or compile one representative fixture per widget) so
  invalid emissions fail the build instead of failing the user.

### 2.3 Reusable components + real lists `[P0]`
Without these, "comprehensive, beautiful UI" turns into copy-paste at screen 8.

- **Component master/instance**: select elements → *Create component*; instances are references with
  per-instance overrides of text/media only. Emitter outputs `@Composable fun MyCard(...)` once per
  component, instances call it. This is also the mechanism the later targets need (React: one
  function; Qt: one `QWidget` subclass).
- **`LazyList` widget**: a real `LazyColumn`/`LazyRow` with an item template bound to a state list.
  Requires `List<T>` state type (`List<String>`, `List<Record>`) — which is the missing half of
  "background logic". Today state is scalar-only (`String/Boolean/Int/Float`).
- **Repeater/each**: bind any container to a collection with `item`, `index` in scope.

This is the single largest feature block in this document. It is also the one that most determines
whether the library is usable at 50 screens.

### 2.4 Data safety `[P0]`
- `schemaVersion` in the document + ordered migration registry (`migrations[]`, each `from → to`).
- Autosave must **fail loudly**: quota errors surface a blocking banner with *Export now* /
  *Free space*; never swallow.
- Split media out of the project blob (already IndexedDB — finish the job; no inline data URLs ever).
- **Save-as-file** as the primary path: File System Access API handles + IndexedDB fallback,
  versioned snapshots, and a crash-recovery journal. `localStorage` must not be the primary store.
- Undo: move to a **command/patch model** in the VM (diff-based, coalesced per gesture/keystroke
  window), so history is cheap and can later be shared/persisted.

### 2.5 Stability & error containment `[P0]`
- React error boundaries at app, panel, modal and canvas granularity; a crashed panel must not
  kill the studio or the document.
- Global `onerror`/`unhandledrejection` capture with an exportable diagnostics bundle.
- Exporter must **never** produce a half-written project silently: validate → emit → self-check →
  only then offer the download.

### 2.6 Honest build story `[P0]`
- Rename the *APK* entry to what it does (*Android-Projekt*) and add a capability table.
- Keep "open in Android Studio" as the documented path for v1.0 (in-browser Gradle is a P2
  unless the desktop/Tauri packaging lands — see §4).

---

## 3. P1 — Needed for a credible v1.0

### 3.1 i18n, decided once, for both layers `[P1]`
Two separate problems; don't conflate them.

- **Studio UI language:** English-first. The technical vocabulary (Auto Layout, constraint, binding,
  variant, stack) is English everywhere, including in German Android development. German does not
  buy simpler code. Keep German as a shipped second locale.
- **Generated app localization:** emit `stringResource(R.string.…)` + `strings.xml` entries keyed by
  element. Without this, no exported app can ever be translated — a hard requirement for "beautiful,
  comprehensive" production apps. This belongs in v1.0 because retrofitting it after 22 emitters exist
  is expensive.
- Implementation: a tiny `t()` layer for the studio (typed keys, no runtime lookup cost), and a
  `StringsRegistry` in the emitter. Both are a few hundred lines, not a framework.

### 3.2 Asset & theme pipeline `[P1]`
- Image variants (`drawable` mdpi→xxxhdpi / `drawable-nodpi` already exists), SVG→vector drawable,
  icon set selection, per-screen adaptive layouts (portrait/landscape, sw600dp stub).
- Theme tokens beyond the current 9 roles (typography scale, shape scale, spacing scale), exported as
  `Type.kt`/`Shape.kt` — M3 correctness, and it's what makes themes feel "designed", not tinted.

### 3.3 Navigation & app shell `[P1]`
- Deep links, argument passing between screens (`navigate(route, arg)` — typed), back-stack policy,
  scaffold patterns (drawer, bottom-nav host that actually swaps destinations rather than only
  navigating), splash screen.
- These are the things every real app needs on day one and every builder gets wrong first.

### 3.4 Data layer `[P1]`
- Local persistence: Room or DataStore emitters (currently only `SharedPreferences` for global scalars).
- REST helper as a first-class, typed block (retrofit plugin exists; the `http_get` block should be
  built on the same abstraction).
- Error/loading/empty state as **first-class UI states per widget**, not something the user hand-builds.

### 3.5 Quality & release infrastructure `[P1]`
- `npm test` script; CI running `tsc`, unit tests, emitter golden tests, and a bundle-size budget.
- Raise coverage on the 22 untested widget/block types; every emitter needs at least a golden fixture.
- Immutable `package-lock.json` committed, Dependabot/Renovate, semver + changelog.
- Performance budget tests: 50 screens × 100 elements project must stay interactive (see §5).

### 3.6 Accessibility & preview fidelity `[P1]`
- `contentDescription` / semantics for interactive widgets (partially present: `el.name` used as
  contentDescription — needs to be a real, editable field with a11y lint in the export check).
- Preview must render at the real Material metrics and expose a "device frame" with system bars,
  dark mode, font scale, and RTL — the three things that break every sketch-to-real transition.

---

## 4. Target expansion — what "later" costs, and how to keep it cheap

Only the *emitter* should be target-specific. If §1 is done, each target is:

| Target | Emitter work | Shared (already exists if §1 done) | Honest scope |
| --- | --- | --- | --- |
| **Kotlin / Compose (M3)** | v1.0 | everything | — |
| **PySide6 / PyQt6** (PySide6 recommended: LGPL, avoids PyQt GPL/commercial split) | Layout mapping (absolute-box → QGridLayout/QVBoxLayout), signal/slot binding, `.ui` or pure-Python emit, `qss` theming | VM, document, widgets semantics, motion model (→ `QPropertyAnimation`) | Medium. "pybind" is **not needed** unless you ship a native accelerator; pure Python emit + `pyside6-rcc`/`pyside6-uic` covers it and keeps the app portable |
| **React / React Native** | Two distinct emitters (web DOM+CSS vs RN primitives). Layout mapping to flex is the hard part; absolute `offset` boxes map poorly | VM, document | Medium–large; web first, RN shares ~80 % of the DOM emitter's semantics |
| **Tauri / WebView2** | Not a new target — **a packaging target**. Same React emitter, wrapped | everything | Small, if the core is portable (`@composeforge/core` on Node). Doing this early is the cheapest way to get a desktop app without a native rewrite |

Two architectural notes that save months:

- **Layout abstraction is the real portability bottleneck**, not widgets. Introduce a layout model
  (stack/absolute/grid + constraints) now, so each emitter maps *one* model instead of 22 widgets'
  absolute coordinates. This is cheap to add while the Kotlin emitter is the only consumer.
- **Motion is the second bottleneck.** Motion is currently emitted as Compose helper code. Model motion
  as *data* (tween specs, targets) in the document, let each emitter render it. Otherwise every new
  target re-implements easing math.

---

## 5. Performance & footprint budget

Your constraints: giant library, great performance, ≤5–10 GB total (excl. SDKs/JDK/Android Studio).

**Footprint is not the problem — do not optimize for it.**

- Studio app (web/Tauri): tens of MB. Plugins, themes, templates, icon sets: MBs.
- Even 2 000 templates × 200 KB ≈ 400 MB. That is *far* under budget.
- The only path that threatens 5 GB is bundling an SDK/JDK/Gradle distribution or shipping
  prebuilt APKs. Keep all of that outside the app and download on demand — the budget then never
  becomes a design pressure.
- **Corollary:** avoid designing around binary size. Design around *load time and editor responsiveness*.

Define the budgets as tests instead:

| Budget | Target |
| --- | --- |
| Open a 50-screen / 5 000-element project | < 1.5 s to interactive |
| Canvas frame budget with 500 elements on screen | 60 fps, virtualized rendering |
| Keystroke → document state | < 16 ms, no full-project clone (requires §2.4 undo model) |
| Cold start | < 2 s (web), < 1 s (Tauri) |
| Bundle | tracked per release, regression fails CI |
| Library scale | 1 000+ templates/snippets/components with lazy loading + incremental search, no startup cost |

The 80-entry deep-clone undo stack and `JSON.parse(JSON.stringify(project))` on every mutation are
the two concrete things that will break these budgets at scale. Both are addressed in §2.4.

---

## 6. Suggested sequencing

```text
Now ──► Stabilize        : P0 #2.2 bugfixes + #2.5 error containment + #2.6 honesty
      ► Data safety      : #2.4 schemaVersion, loud autosave, file-based save, patch undo
      ► Model refactor   : §1 split widget semantics vs emitters, extract @composeforge/core
      ► Binding + lists  : #2.1 two-way binding, #2.3 components + LazyList + list state
      ► v1.0 gates       : #3.1 i18n+stringResource, #3.3 nav/shell, #3.5 CI/coverage
      ► Fleet proof      : 3–5 real apps built end-to-end in ComposeForge, shipped to Play
      ► Target 2 (PySide6) ── only after core is a package and layout/motion are data
      ► Desktop packaging (Tauri) ── cheapest win once core is portable
      ► React/RN ── largest emitter effort, last
```

**The v1.0 definition of done I'd defend:** a non-trivial app (auth → list → detail → form →
persisted state → network) can be built without touching Kotlin, exported, opened in Android Studio,
compiled, and *the preview behaved identically to the running APK*. Item 1 in that last clause is what
"stable" means — everything else is features.

---

## 7. Explicitly out of scope for v1.0

Called out so they don't silently creep into the stable release:

- In-browser Gradle/APK builds (needs a JVM toolchain or a build service; a P2 product decision)
- iOS/Kotlin Multiplatform
- Visual debugging of the exported app (attach, breakpoints)
- Collaboration/multiplayer editing
- Database schema designers, visual state-machine editors
- Any second target (the emitters must prove themselves on Kotlin first)
