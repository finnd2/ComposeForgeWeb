/**
 * German UI catalog.
 *
 * Typed as `Catalog` (= `typeof en`), so adding a key to `en.ts` without translating it here fails
 * the typecheck. That guarantee is the reason the whole i18n layer is a few typed constants rather
 * than a YAML pipeline.
 */
import type { Catalog } from './en';

export const de: Catalog = {
  'common.confirm': 'Weiter',
  'common.cancel': 'Abbrechen',

  'unsaved.title': 'Ungespeicherte Änderungen verwerfen?',
  'unsaved.message':
    'Das aktuelle Projekt hat Änderungen, die nicht in einer Datei gesichert sind. Etwas anderes zu laden ersetzt es.',
  'unsaved.saveFirst': 'Zuerst speichern',
  'unsaved.discard': 'Verwerfen und fortfahren',

  'persist.recoveringTitle': 'Projekt wird nicht mehr automatisch gesichert',
  'persist.unavailableTitle': 'Automatisches Sichern nicht möglich',
  'persist.exportNow': 'Als Datei speichern',
  'persist.exportJson': 'JSON-Export',
  'persist.saving': 'Speichert …',
  'persist.dismiss': 'Hinweis ausblenden (Problem bleibt bestehen)',
  'persist.savedToFile': 'Gespeichert: {file}',
  'persist.saveCancelled': 'Speichern abgebrochen',
  'persist.unavailableHint':
    'Der Browser-Speicher ist nicht verfügbar (privater Modus?). Bitte das Projekt als Datei speichern.',
  'persist.corrupted': 'Das gespeicherte Projekt war beschädigt und konnte nicht geladen werden.',
  'persist.restoredFrom': 'Autosave war beschädigt – Wiederherstellung vom {date}',

  'error.panelTitle': '{label} konnte nicht gerendert werden',
  'error.panelHint':
    'Der Rest des Editors läuft weiter. Speichere dein Projekt, bevor du es erneut versuchst.',
  'error.appTitle': 'Die Oberfläche ist abgestürzt',
  'error.appHint':
    'Dein Projekt liegt weiterhin im Speicher. Exportiere es, bevor du die Seite neu lädst.',
  'error.retry': 'Erneut versuchen',
  'error.details': 'Technische Details',
  'error.hideDetails': 'Details ausblenden',
  'error.componentStack': 'Komponenten-Stack',
  'error.exportProject': 'Projekt jetzt exportieren',
  'error.exportDiagnostics': 'Diagnose exportieren',
  'error.reloadWithBackup': 'Mit letzter Sicherung neu laden',
  'error.exportBackup': 'Letzte Sicherung exportieren',
  'error.noBackup': 'Keine Sicherung im Browser-Speicher gefunden.',
  'error.backupExported': 'Sicherung vom {date} exportiert.',

  'export.gatePassed': 'Code-Prüfung bestanden',
  'export.gateErrors': '{count} Fehler – Export blockiert',
  'export.gateWarnings': '{count} Hinweis(e)',
  'export.blockedToast':
    'Export blockiert: {count} strukturelle Fehler im generierten Kotlin. Details im Android-Panel.',
  'export.noApkNote':
    'ComposeForge erzeugt Quellcode und Gradle-Konfiguration — es baut keine APK. Das Kompilieren übernimmt Android Studio oder Gradle auf deinem Rechner. Ein Build im Browser ist nicht Teil dieser Version.',
  'export.externalBuildTitle': 'Gradle-Wrapper & APK bauen (extern)',

  'migration.applied': 'Projekt migriert: Schema {from} → {to}',
  'migration.future':
    'Projekt stammt aus einer neueren Version (Schema {from}). Bitte die App aktualisieren.',

  'studio.elements': 'Elemente',
  'studio.blocks': 'Blöcke',
  'studio.layers': 'Ebenen',
  'studio.templates': 'Vorlagen',
  'studio.theme': 'Theme',
  'studio.motion': 'Motion',
  'studio.logic': 'Logik',
  'studio.plugins': 'Plugins',
  'studio.project': 'Projekt',
  'studio.android': 'Android',
  'studio.preview': 'Vorschau',
  'studio.code': 'Code',
  'studio.saveTooltip': 'Projekt speichern (Strg+S) – schreibt direkt in die gewählte Datei',
  'studio.unsaved': 'ungespeichert',
};
