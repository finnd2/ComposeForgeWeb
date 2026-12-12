import React, { useEffect, useMemo, useState } from 'react';
import { BookmarkCheck, Download, GitCompare, Package, ShieldCheck, X } from 'lucide-react';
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
  prepareAndroidProjectFiles,
} from '../core/androidTemplate';
import {
  computeFileDiffs,
  loadBaselineSnapshot,
  saveBaselineSnapshot,
  selectUpdateExportFiles,
  type BaselineSnapshot,
  type FileDiffStatus,
} from '../core/exportDiff';
import { formatLintIssues, lintEmittedFiles, type LintIssue } from '../core/emitterLint';
import { allElements } from '../core/model';
import { recordError } from '../core/diagnostics';
import { t } from '../i18n';
import { formatValidationIssues, validateProject } from '../core/validate';
import { getEnabledPlugins } from '../core/plugins';
import type { DocumentController } from '../hooks/useDocument';

interface AndroidExportDockProps {
  doc: DocumentController;
  onOpenPlugins: () => void;
  onClose: () => void;
}

const STATUS_META: Record<FileDiffStatus, { label: string; cls: string }> = {
  new: { label: 'Neu', cls: 'text-emerald-400' },
  modified: { label: 'Geändert', cls: 'text-amber-300' },
  unchanged: { label: 'Unverändert', cls: 'text-[#717990]' },
  protected: { label: 'Geschützt', cls: 'text-[#c4b5fd]' },
};

export const AndroidExportDock: React.FC<AndroidExportDockProps> = ({
  doc,
  onOpenPlugins,
  onClose,
}) => {
  const [tab, setTab] = useState<'schema' | 'diff' | 'help'>('schema');
  const [exporting, setExporting] = useState(false);

  const projectKey = `${doc.project.packageName}::${doc.project.name}`;
  const [baseline, setBaseline] = useState<BaselineSnapshot | null>(() =>
    loadBaselineSnapshot(projectKey),
  );

  useEffect(() => {
    setBaseline(loadBaselineSnapshot(projectKey));
  }, [projectKey]);

  const currentFiles = useMemo(
    () => androidProjectFiles(doc.project),
    // mediaVersion refreshes when IndexedDB assets hydrate
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.project, doc.mediaVersion],
  );

  const manifest = useMemo(
    () => androidExportManifest(doc.project),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.project, doc.mediaVersion],
  );

  const diffs = useMemo(
    () => computeFileDiffs(currentFiles, baseline),
    [currentFiles, baseline],
  );

  const [selectedDiffPath, setSelectedDiffPath] = useState<string>('');
  const [checkedPaths, setCheckedPaths] = useState<Record<string, boolean>>({});

  // Auto-select first modified/new file for diff preview & sync default checked state
  useEffect(() => {
    setCheckedPaths((prev) => {
      const next: Record<string, boolean> = {};
      for (const d of diffs) {
        if (d.userOwned) {
          next[d.path] = false;
        } else if (prev[d.path] !== undefined) {
          next[d.path] = prev[d.path];
        } else {
          next[d.path] = d.status === 'new' || d.status === 'modified';
        }
      }
      return next;
    });
  }, [diffs]);

  const activeDiff =
    diffs.find((d) => d.path === selectedDiffPath) ??
    diffs.find((d) => d.status === 'modified') ??
    diffs.find((d) => d.status === 'new') ??
    diffs[0];

  const diffCounts = useMemo(() => {
    let changed = 0;
    let protectedCount = 0;
    let unchanged = 0;
    for (const d of diffs) {
      if (d.userOwned) protectedCount++;
      else if (d.status === 'new' || d.status === 'modified') changed++;
      else unchanged++;
    }
    return { changed, protectedCount, unchanged };
  }, [diffs]);

  const selectedUpdateCount = useMemo(
    () => diffs.filter((d) => !d.userOwned && checkedPaths[d.path]).length,
    [diffs, checkedPaths],
  );

  const totalBytes = useMemo(
    () => manifest.reduce((acc, m) => acc + m.sizeBytes, 0),
    [manifest],
  );
  const sizeLabel =
    totalBytes < 1024 * 1024
      ? `${(totalBytes / 1024).toFixed(1)} KB`
      : `${(totalBytes / 1024 / 1024).toFixed(1)} MB`;

  const enabledPlugins = getEnabledPlugins(doc.project.plugins);

  /** Project-level validation — dangling references, duplicate ids, invalid expressions. */
  const validation = useMemo(() => {
    try {
      const issues = validateProject(doc.project);
      return {
        errors: issues.filter((i) => i.severity === 'error'),
        warnings: issues.filter((i) => i.severity === 'warning'),
        report: formatValidationIssues(issues),
      };
    } catch (error) {
      recordError({
        kind: 'export',
        message: 'Projektprüfung fehlgeschlagen.',
        stack: error instanceof Error ? error.stack : undefined,
      });
      return {
        errors: [
          {
            severity: 'error' as const,
            code: 'unknown-symbol' as const,
            message: 'Projekt konnte nicht geprüft werden.',
          },
        ],
        warnings: [],
        report: '',
      };
    }
  }, [doc.project]);

  /**
   * Structural lint of the exact bytes that would be written. Blocking issues stop the export;
   * advisories (empty handlers) are shown but do not block.
   */
  const lint = useMemo(() => {
    const generate = () => {
      const elementIds = allElements(doc.project).map((e) => e.id);
      const stringsFile = currentFiles.find((f) => f.path.endsWith('res/values/strings.xml'));
      const declaredStrings = stringsFile
        ? [...stringsFile.code.matchAll(/<string name="([^"]+)"/g)].map((m) => m[1])
        : undefined;
      const issues = lintEmittedFiles(currentFiles, {
        elementIds,
        declaredStrings,
        includeWarnings: true,
      });
      return {
        blocking: issues.filter((i) => i.severity === 'error'),
        advisory: issues.filter((i) => i.severity === 'warning'),
      };
    };
    try {
      return generate();
    } catch (error) {
      recordError({
        kind: 'export',
        message: 'Export-Prüfung fehlgeschlagen.',
        stack: error instanceof Error ? error.stack : undefined,
      });
      return {
        blocking: [
          {
            file: '—',
            line: 0,
            rule: 'unknown-symbol' as const,
            severity: 'error' as const,
            message:
              error instanceof Error
                ? `Projekt konnte nicht geprüft werden: ${error.message}`
                : 'Projekt konnte nicht geprüft werden.',
          },
        ] as LintIssue[],
        advisory: [] as LintIssue[],
      };
    }
  }, [doc.project, currentFiles]);

  const blockingCount = lint.blocking.length + validation.errors.length;

  const handleDownloadAndroidZip = async () => {
    if (blockingCount > 0) {
      doc.notify(t('export.blockedToast', { count: blockingCount }));
      return;
    }
    setExporting(true);
    try {
      const files = await prepareAndroidProjectFiles(doc.project);
      const slug = (doc.project.name || 'ComposeForgeApp').replace(/[^A-Za-z0-9._-]+/g, '-');
      await downloadExportZip(files, `${slug}-android-project.zip`);
      const nextBase = saveBaselineSnapshot(projectKey, files);
      setBaseline(nextBase);
      doc.notify(`Android-Projekt exportiert: ${files.length} Dateien (${sizeLabel}) · Baseline gespeichert`);
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadSelectiveUpdateZip = async () => {
    if (blockingCount > 0) {
      doc.notify(t('export.blockedToast', { count: blockingCount }));
      return;
    }
    setExporting(true);
    try {
      const freshFiles = await prepareAndroidProjectFiles(doc.project);
      const freshDiffs = computeFileDiffs(freshFiles, baseline);
      const picked = freshDiffs
        .filter((d) => !d.userOwned && checkedPaths[d.path])
        .map((d) => d.file);
      const toExport = picked.length > 0 ? picked : selectUpdateExportFiles(freshDiffs);
      if (toExport.length === 0) {
        doc.notify('Keine geänderten Dateien zum Re-Export vorhanden.');
        return;
      }
      const slug = (doc.project.name || 'ComposeForgeApp').replace(/[^A-Za-z0-9._-]+/g, '-');
      await downloadExportZip(toExport, `${slug}-update-only.zip`);
      const nextBase = saveBaselineSnapshot(projectKey, freshFiles);
      setBaseline(nextBase);
      doc.notify(
        `Selektiver Re-Export: ${toExport.length} Datei(en) (AppLogic.kt & MainActivity.kt geschützt)`,
      );
    } finally {
      setExporting(false);
    }
  };

  const handleSaveBaseline = async () => {
    const files = await prepareAndroidProjectFiles(doc.project);
    const snap = saveBaselineSnapshot(projectKey, files);
    setBaseline(snap);
    doc.notify(`Export-Baseline gemerkt (${files.length} Dateien)`);
  };

  return (
    <div className="h-[340px] shrink-0 bg-[#12151c] border-t border-[#1d212c] flex flex-col">
      {/* Header Bar */}
      <div className="h-10 px-3 bg-[#0f1219] border-b border-[#1d212c] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-white whitespace-nowrap hidden 2xl:inline">
            Android-Projekt
          </span>
          <div className="flex items-center gap-0.5 bg-[#12151c] p-0.5 rounded-md border border-[#1d212c]">
            <button
              type="button"
              onClick={() => setTab('schema')}
              className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap ${
                tab === 'schema'
                  ? 'bg-[#8b5cf6]/25 text-white'
                  : 'text-[#8b92a6] hover:text-white'
              }`}
            >
              Schema ({manifest.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('diff')}
              className={`flex items-center gap-1 px-2 py-1 text-xs rounded transition-colors whitespace-nowrap ${
                tab === 'diff'
                  ? 'bg-[#8b5cf6]/25 text-white'
                  : 'text-[#8b92a6] hover:text-white'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" />
              Diff ({diffCounts.changed})
            </button>
            <button
              type="button"
              onClick={() => setTab('help')}
              className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap ${
                tab === 'help'
                  ? 'bg-[#8b5cf6]/25 text-white'
                  : 'text-[#8b92a6] hover:text-white'
              }`}
            >
              Anleitung
            </button>
          </div>
          <span className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
            {blockingCount > 0 ? (
              <span
                className="rounded bg-[#3a1520] px-1.5 py-0.5 text-[#ff9db0]"
                title={`${formatLintIssues(lint.blocking, 8)}${validation.report}`}
              >
                ✗ {t('export.gateErrors', { count: blockingCount })}
              </span>
            ) : lint.advisory.length + validation.warnings.length > 0 ? (
              <span
                className="rounded bg-[#3a2f15] px-1.5 py-0.5 text-[#ffd79d]"
                title={`${formatLintIssues(lint.advisory, 8)}${validation.report}`}
              >
                ! {t('export.gateWarnings', { count: lint.advisory.length + validation.warnings.length })}
              </span>
            ) : (
              <span className="rounded bg-[#15321f] px-1.5 py-0.5 text-emerald-300">
                ✓ {t('export.gatePassed')}
              </span>
            )}
            <span className="text-[#8b92a6] hidden 2xl:inline">{sizeLabel}</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenPlugins}
            title="Plugins & Gradle-Dependencies verwalten"
            className="flex items-center gap-1 px-2 py-1.5 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] rounded-md text-xs text-[#d7dae3] whitespace-nowrap"
          >
            <Package className="w-3.5 h-3.5 text-[#c4b5fd]" />
            <span className="font-mono tabular-nums">{enabledPlugins.length}</span>
          </button>
          <button
            type="button"
            disabled={exporting || selectedUpdateCount === 0 || blockingCount > 0}
            onClick={handleDownloadSelectiveUpdateZip}
            title="Exportiert nur geänderte Dateien – AppLogic.kt und MainActivity.kt bleiben garantiert unberührt"
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#1c2030] border border-[#2a3042] hover:border-emerald-500/70 disabled:opacity-40 rounded-md text-xs font-medium text-emerald-300 whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Update ({selectedUpdateCount})
          </button>
          <button
            type="button"
            disabled={exporting || blockingCount > 0}
            onClick={handleDownloadAndroidZip}
            title={
              lint.blocking.length > 0
                ? 'Export blockiert: der generierte Kotlin-Code enthält strukturelle Fehler'
                : 'Vollständiges Android-Projekt als ZIP'
            }
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#7c3aed] hover:bg-[#8b5cf6] disabled:opacity-50 rounded-md text-xs font-semibold text-white whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? 'Packt …' : 'Voll-ZIP'}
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

      {/* Tab Content */}
      {tab === 'schema' ? (
        <div className="flex-1 overflow-auto p-3 space-y-2.5">
          <p className="text-xs text-[#8b92a6]">
            Enthält Gradle-Skripte (ohne Binär-JAR), AndroidManifest, Ressourcen, Kotlin-Compose-Quellen und{' '}
            <code className="font-mono text-[#c4b5fd]">ANLEITUNG.md</code>.{' '}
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
                        entry.overwrittenOnExport
                          ? 'text-[#d7dae3]'
                          : 'text-[#c4b5fd] font-medium'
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
      ) : tab === 'diff' ? (
        <div className="flex-1 min-h-0 flex">
          {/* File list */}
          <div className="w-[268px] shrink-0 border-r border-[#1d212c] flex flex-col bg-[#0f1219]">
            <div className="px-3 py-2 border-b border-[#1d212c] flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[#8b92a6] tabular-nums">
                {baseline
                  ? `${diffCounts.changed} geändert · ${diffCounts.protectedCount} geschützt`
                  : `Erst-Export (${diffCounts.changed} generiert)`}
              </span>
              <button
                type="button"
                onClick={handleSaveBaseline}
                title="Aktuellen Stand als Vergleichs-Baseline speichern"
                className="flex items-center gap-1 px-2 py-0.5 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] rounded text-[11px] text-[#d7dae3]"
              >
                <BookmarkCheck className="w-3 h-3" />
                Baseline merken
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[#1d212c]">
              {diffs.map((d) => {
                const active = activeDiff?.path === d.path;
                const meta = STATUS_META[d.status];
                return (
                  <div
                    key={d.path}
                    onClick={() => setSelectedDiffPath(d.path)}
                    className={`flex items-center gap-2 px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                      active ? 'bg-[#8b5cf6]/20 text-white' : 'hover:bg-[#171c28] text-[#d7dae3]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={d.userOwned}
                      checked={!d.userOwned && Boolean(checkedPaths[d.path])}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        setCheckedPaths((prev) => ({ ...prev, [d.path]: e.target.checked }))
                      }
                      title={
                        d.userOwned
                          ? 'Nutzerdatei ist beim Update-Export geschützt'
                          : 'In Update-Export einschließen'
                      }
                      className="accent-[#8b5cf6] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[11px] truncate">{d.path}</div>
                      <div className="flex items-center gap-2 text-[10px]">
                        <span className={meta.cls}>{meta.label}</span>
                        {d.addedCount > 0 && (
                          <span className="text-emerald-400 font-mono tabular-nums">
                            +{d.addedCount}
                          </span>
                        )}
                        {d.removedCount > 0 && (
                          <span className="text-rose-400 font-mono tabular-nums">
                            -{d.removedCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Diff Viewer */}
          <div className="flex-1 min-w-0 flex flex-col bg-[#0b0d12]">
            {activeDiff ? (
              <>
                <div className="px-3 py-1.5 bg-[#0f1219] border-b border-[#1d212c] flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-[#d7dae3] truncate">{activeDiff.path}</span>
                  <span className={STATUS_META[activeDiff.status].cls}>
                    {STATUS_META[activeDiff.status].label}
                  </span>
                </div>
                <div className="flex-1 overflow-auto font-mono text-[11px] leading-relaxed p-2">
                  {activeDiff.userOwned ? (
                    <div className="p-3 text-xs text-[#c4b5fd] bg-[#151a25] border border-[#8b5cf6]/30 rounded-lg leading-relaxed">
                      <span className="font-semibold">Dateischutz aktiv:</span>{' '}
                      <code>{activeDiff.path}</code> gehört dir und wird beim Update-Export bewusst übersprungen, damit deine eigene Kotlin-Logik erhalten bleibt.
                    </div>
                  ) : activeDiff.status === 'unchanged' ? (
                    <div className="p-3 text-xs text-[#8b92a6]">
                      Keine Änderungen seit der letzten gespeicherten Baseline.
                    </div>
                  ) : activeDiff.binary ? (
                    <div className="p-3 text-xs text-[#8b92a6]">
                      Binäre Bildressource ({activeDiff.status === 'new' ? 'neu' : 'aktualisiert'}).
                    </div>
                  ) : (
                    activeDiff.lines.map((line, i) => (
                      <div
                        key={i}
                        className={`px-2 whitespace-pre ${
                          line.kind === 'add'
                            ? 'bg-emerald-500/12 text-emerald-300'
                            : line.kind === 'remove'
                              ? 'bg-rose-500/12 text-rose-300'
                              : 'text-[#8b92a6]'
                        }`}
                      >
                        <span className="inline-block w-4 select-none opacity-70">
                          {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '}
                        </span>
                        {line.text}
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              <div className="p-4 text-xs text-[#717990]">Keine Dateien zum Vergleichen.</div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-auto p-4 grid grid-cols-1 md:grid-cols-2 gap-6 text-xs leading-relaxed text-[#d7dae3]">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-[#c4b5fd]">
              Binärfreier Export – einmalig lokal vorhanden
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
            <h3 className="text-sm font-semibold text-[#c4b5fd]">
              {t('export.externalBuildTitle')}
            </h3>
            {/* Honesty note: the studio generates sources, it does not compile them. Saying so
                prevents the single most common support question. */}
            <p className="rounded border border-[#2a3146] bg-[#0f1219] px-2 py-1.5 text-[11px] leading-relaxed text-[#9aa3b8]">
              {t('export.noApkNote')}
            </p>
            <ol className="list-decimal list-inside space-y-1.5 text-[#aeb5c6]">
              <li>
                ZIP entpacken und den Ordner in Android Studio öffnen (lädt Gradle {GRADLE_VERSION} automatisch ohne eingechecktes <code className="font-mono text-[#c4b5fd]">gradle-wrapper.jar</code>).
              </li>
              <li>
                Alternativ im Terminal Wrapper einmalig laden:{' '}
                <code className="font-mono text-[#c4b5fd]">
                  gradle wrapper --gradle-version {GRADLE_VERSION}
                </code>{' '}
                (oder <code className="font-mono text-[#c4b5fd]">./setup-gradle-wrapper.sh</code>).
              </li>
              <li>
                Build starten:{' '}
                <code className="font-mono text-[#c4b5fd]">./gradlew assembleDebug</code> →{' '}
                <code className="font-mono text-[#c4b5fd]">
                  app/build/outputs/apk/debug/app-debug.apk
                </code>
                .
              </li>
              <li>
                Installation per USB:{' '}
                <code className="font-mono text-[#c4b5fd]">
                  adb install -r app/build/outputs/apk/debug/app-debug.apk
                </code>
                .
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
