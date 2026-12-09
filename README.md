# ComposeForge

Real-Time Visual UI Designer and Logic Builder for Android apps outputting **Kotlin + Jetpack Compose (Material 3)** — running directly in the browser with React, TypeScript, Vite, and Tailwind CSS actively.

## Features

- **Visual Drag-and-Drop Canvas**: Place, move, resize, align, and layer 12 Material 3 widgets (`Text`, `Eingabefeld`, `Button`, `Outline-Button`, `FAB`, `Switch`, `Checkbox`, `Slider`, `Karte`, `Bild`, `Trennlinie`, `Fortschritt`) with grid snapping and smart alignment guides.
- **Multi-Screen & Connections**: Create and manage screens, connect elements visually (`C`) for navigation, visibility toggling (`toggle` / `show` / `hide`), and dynamic text updates (`setText`).
- **Lego Logic Blocks & Shared State**: Compose custom Kotlin logic blocks (imports, local `val`s, `remember` states, custom UI/event code) and project-wide shared state variables.
- **Interactive Preview**: Test screen navigation, interactive widgets, connections, and `ActionRegistry` dispatches live inside the browser.
- **Kotlin & Android Project Export**: Preview generated Kotlin Compose files live (`Strg+K`) and download either Kotlin sources or a ready-to-open Android Gradle project archive (`.zip`) including `ANLEITUNG.md` and drawable media resources.

## Build & Export — what this does and does not do

ComposeForge generates **Kotlin sources, Gradle configuration and resources**. It does **not** build an
APK in the browser. Compiling happens in Android Studio or via Gradle on your machine
(`./gradlew assembleDebug` / `./setup-gradle-wrapper.sh`).

## Project files, autosave and recovery

- The working document is autosaved to browser storage every 400 ms (debounced) and flushed when the
  tab is hidden. **If storage is full, the studio says so** and offers an immediate file export —
  autosave never fails silently.
- `Strg+S` writes to a real file via the File System Access API where available, and falls back to a
  download otherwise.
- The last 5 snapshots are kept in a recovery journal, so a damaged document can be stepped back.
- Projects carry a `schemaVersion`; older files are migrated forward on load, and a file from a newer
  build is never silently downgraded.

## Development

```bash
npm install
npm run dev
```

Runs the Vite dev server on `http://0.0.0.0:3000`.
