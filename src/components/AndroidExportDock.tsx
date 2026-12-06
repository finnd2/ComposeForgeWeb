import React, { useMemo, useState } from 'react';
import { Download, X } from 'lucide-react';
import {
  AGP_VERSION,
  BUILD_TOOLS,
  COMPILE_SDK,
  EXTERNAL_REQUIREMENTS,
  GRADLE_VERSION,
  KOTLIN_VERSION,
  androidExportManifest,
  androidProjectFiles,
  downloadExportZip,
} from '../core/androidTemplate';
import type { DocumentController } from '../hooks/useDocument';

interface AndroidExportDockProps {
  doc: DocumentController;
  onClose: () => void;
}

export const AndroidExportDock: React.FC<AndroidExportDockProps> = ({ doc, onClose }) => {
  const [tab, setTab] = useState<'schema' | 'help'>('schema');
  const [exporting, setExporting] = useState(false);

  const manifest = useMemo(() => androidExportManifest(doc.project), [doc.project]);
  const totalBytes = useMemo(
    () => manifest.reduce((acc, m) => acc + m.sizeBytes, 0),
    [manifest],
  );
  const sizeLabel =
    totalBytes < 1024 * 1024
      ? `${(totalBytes / 1024).toFixed(1)} KB`
      : `${(totalBytes / 1024 / 1024).toFixed(1)} MB`;

  const handleDownloadAndroidZip = async () => {
    setExporting(true);
    try {
      const files = androidProjectFiles(doc.project);
      const slug = (doc.project.name || 'ComposeForgeApp').replace(/[^A-Za-z0-9._-]+/g, '-');
      await downloadExportZip(files, `${slug}-android-project.zip`);
      doc.notify(`Android-Projekt vorbereitet: ${files.length} Dateien (${sizeLabel})`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="h-[320px] shrink-0 bg-[#12151c] border-t border-[#1d212c] flex flex-col">
      <div className="h-10 px-3 bg-[#0f1219] border-b border-[#1d212c] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xs font-semibold text-white whitespace-nowrap">
            Android / APK vorbereiten
          </span>
          <div className="flex items-center gap-1 bg-[#12151c] p-0.5 rounded-md border border-[#1d212c]">
            <button
              type="button"
              onClick={() => setTab('schema')}
              className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap ${
                tab === 'schema'
                  ? 'bg-[#8b5cf6]/25 text-white'
                  : 'text-[#8b92a6] hover:text-white'
              }`}
            >
              Projekt-Schema ({manifest.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('help')}
              className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap ${
                tab === 'help'
                  ? 'bg-[#8b5cf6]/25 text-white'
                  : 'text-[#8b92a6] hover:text-white'
              }`}
            >
              Benötigte Dateien & Anleitung
            </button>
          </div>
          <span className="text-[11px] text-[#8b92a6] font-mono tabular-nums hidden md:inline">
            ca. {sizeLabel} ohne Build-Caches
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={exporting}
            onClick={handleDownloadAndroidZip}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#7c3aed] hover:bg-[#8b5cf6] disabled:opacity-50 rounded-md text-xs font-semibold text-white whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? 'Wird gepackt …' : 'Android-Projekt (.zip) herunterladen'}
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Schließen"
            className="p-1 text-[#8b92a6] hover:text-white rounded hover:bg-[#1c2030]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {tab === 'schema' ? (
        <div className="flex-1 overflow-auto p-3 space-y-2.5">
          <p className="text-xs text-[#8b92a6]">
            Enthält Gradle-Skripte, AndroidManifest, Ressourcen, Kotlin-Compose-Quellen und <code className="font-mono text-[#c4b5fd]">ANLEITUNG.md</code>.{' '}
            <span className="text-[#c4b5fd]">AppLogic.kt</span> und{' '}
            <span className="text-[#c4b5fd]">MainActivity.kt</span> gehören dir.
          </p>
          <div className="border border-[#1d212c] rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#0f1219] text-[#8b92a6] border-b border-[#1d212c]">
                  <th className="py-2 px-3 font-medium">Datei</th>
                  <th className="py-2 px-3 font-medium">Aufgabe</th>
                  <th className="py-2 px-3 font-medium text-right whitespace-nowrap">
                    Erneut exportieren
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1d212c]">
                {manifest.map((entry) => (
                  <tr key={entry.path} className="hover:bg-[#171c28]/70">
                    <td
                      className={`py-1.5 px-3 font-mono text-[11px] ${
                        entry.overwrittenOnExport ? 'text-[#d7dae3]' : 'text-[#c4b5fd] font-medium'
                      }`}
                    >
                      {entry.path}
                    </td>
                    <td className="py-1.5 px-3 text-[#9aa3b8]">{entry.role}</td>
                    <td className="py-1.5 px-3 text-right whitespace-nowrap text-[11px] text-[#8b92a6]">
                      {entry.overwrittenOnExport ? 'aktualisieren' : 'bleibt erhalten'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-auto p-4 grid grid-cols-1 md:grid-cols-2 gap-6 text-xs leading-relaxed text-[#d7dae3]">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-[#c4b5fd]">
              Nicht im Export enthalten – einmalig lokal installieren
            </h3>
            <ol className="list-decimal list-inside space-y-1.5 text-[#aeb5c6]">
              {EXTERNAL_REQUIREMENTS.map((req) => (
                <li key={req.name}>
                  <span className="font-semibold text-white">{req.name}</span> — {req.purpose}
                </li>
              ))}
            </ol>
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-[#c4b5fd]">APK bauen</h3>
            <ol className="list-decimal list-inside space-y-1.5 text-[#aeb5c6]">
              <li>ZIP entpacken und den Ordner in Android Studio öffnen.</li>
              <li>
                Gradle-Sync abwarten und <span className="text-white font-medium">Build → Build APK(s)</span> wählen (oder im Terminal{' '}
                <code className="font-mono text-[#c4b5fd]">./gradlew assembleDebug</code>).
              </li>
              <li>
                Ergebnis: <code className="font-mono text-[#c4b5fd]">app/build/outputs/apk/debug/app-debug.apk</code>.
              </li>
              <li>
                Installation per USB:{' '}
                <code className="font-mono text-[#c4b5fd]">adb install -r app/build/outputs/apk/debug/app-debug.apk</code>.
              </li>
            </ol>
            <p className="text-[11px] text-[#717990] pt-1">
              Konfiguriert für Kotlin {KOTLIN_VERSION}, AGP {AGP_VERSION}, Gradle {GRADLE_VERSION}, Android SDK {COMPILE_SDK} und Build-Tools {BUILD_TOOLS}.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
