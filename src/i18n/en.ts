/**
 * English UI catalog.
 *
 * Source of truth for the studio's chrome. `de.ts` must satisfy `typeof en`, so a missing German
 * string is a **compile error** — that is the whole reason these are typed TS modules instead of
 * YAML (no parser in the browser, no codegen step, no silent fallbacks).
 *
 * Scope note: this file covers the strings introduced by the P0 hotfix packet plus the studio's
 * core chrome. Widget/block/plugin/template labels are **not** here on purpose — they belong to
 * their definitions, otherwise every new block would force an edit in every locale file. Strings in
 * the *generated* app are a separate mechanism (`strings.xml` + `stringResource`, scheduled later).
 */
export const en = {
  // ── Common ────────────────────────────────────────────────────────────────
  'common.confirm': 'Continue',
  'common.cancel': 'Cancel',

  // ── Unsaved work ─────────────────────────────────────────────────────────
  'unsaved.title': 'Discard unsaved changes?',
  'unsaved.message':
    'The current project has changes that are not saved to a file. Loading something else replaces it.',
  'unsaved.saveFirst': 'Save first',
  'unsaved.discard': 'Discard and continue',

  // ── Persistence ────────────────────────────────────────────────────────────
  'persist.recoveringTitle': 'Project is no longer autosaving',
  'persist.unavailableTitle': 'Automatic saving is not possible',
  'persist.exportNow': 'Save to file',
  'persist.exportJson': 'JSON export',
  'persist.saving': 'Saving …',
  'persist.dismiss': 'Hide notice (the problem remains)',
  'persist.savedToFile': 'Saved to {file}',
  'persist.saveCancelled': 'Save cancelled',
  'persist.unavailableHint':
    'Browser storage is unavailable (private mode?). Please save the project as a file.',
  'persist.corrupted': 'The saved project was corrupted and could not be loaded.',
  'persist.restoredFrom': 'Autosave was corrupted – restored from {date}',

  // ── Errors & recovery ──────────────────────────────────────────────────────
  'error.panelTitle': '{label} could not be rendered',
  'error.panelHint': 'The rest of the editor keeps running. Save your project before retrying.',
  'error.appTitle': 'The interface crashed',
  'error.appHint':
    'Your project is still in memory. Export it before reloading the page.',
  'error.retry': 'Try again',
  'error.details': 'Technical details',
  'error.hideDetails': 'Hide details',
  'error.componentStack': 'Component stack',
  'error.exportProject': 'Export project now',
  'error.exportDiagnostics': 'Export diagnostics',
  'error.reloadWithBackup': 'Reload with last backup',
  'error.exportBackup': 'Export last backup',
  'error.noBackup': 'No backup found in browser storage.',
  'error.backupExported': 'Backup from {date} exported.',

  // ── Export gate ────────────────────────────────────────────────────────────
  'export.gatePassed': 'Code check passed',
  'export.gateErrors': '{count} error(s) – export blocked',
  'export.gateWarnings': '{count} hint(s)',
  'export.blockedToast':
    'Export blocked: {count} structural issue(s) in the generated Kotlin. Details in the Android panel.',
  'export.noApkNote':
    'ComposeForge generates source code and Gradle configuration — it does not build an APK. Compiling is done by Android Studio or Gradle on your machine. An in-browser build is not part of this version.',
  'export.externalBuildTitle': 'Gradle wrapper & building an APK (external)',

  // ── Project / migration ────────────────────────────────────────────────────
  'migration.applied': 'Project migrated: schema {from} → {to}',
  'migration.future':
    'The project comes from a newer version (schema {from}). Please update the app.',

  // ── Studio chrome (P0 scope) ───────────────────────────────────────────────
  'studio.elements': 'Elements',
  'studio.blocks': 'Blocks',
  'studio.layers': 'Layers',
  'studio.templates': 'Templates',
  'studio.theme': 'Theme',
  'studio.motion': 'Motion',
  'studio.logic': 'Logic',
  'studio.plugins': 'Plugins',
  'studio.project': 'Project',
  'studio.android': 'Android',
  'studio.preview': 'Preview',
  'studio.code': 'Code',
  'studio.saveTooltip': 'Save project (Ctrl+S) – writes directly to the chosen file',
  'studio.unsaved': 'unsaved',
} as const;

export type MessageKey = keyof typeof en;
export type Catalog = Record<MessageKey, string>;
