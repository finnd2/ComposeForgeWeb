import React from 'react';
import { Download, FileWarning } from 'lucide-react';
import type { DocumentController } from '../hooks/useDocument';
import { buildReport, clearDiagnostics, getActions, getErrors } from '../core/diagnostics';
import { downloadText, latestJournalEntry } from '../core/persistence';
import { CURRENT_SCHEMA_VERSION } from '../core/migrations';
import { t } from '../i18n';

interface CrashRecoveryActionsProps {
  doc: DocumentController;
}

/**
 * Actions offered on the fatal crash screen.
 *
 * The rule: a user must **always** be able to get their project out of a broken editor. These
 * buttons do not depend on React state being healthy — they read the document ref and the
 * localStorage journal directly.
 */
export const CrashRecoveryActions: React.FC<CrashRecoveryActionsProps> = ({ doc }) => {
  const journal = latestJournalEntry();

  const exportDiagnostics = () => {
    const report = buildReport({
      app: 'ComposeForge',
      version: `schema-${CURRENT_SCHEMA_VERSION}`,
      project: {
        name: doc.project.name,
        packageName: doc.project.packageName,
        screens: doc.project.screens.length,
        elements: doc.project.screens.reduce((sum, s) => sum + s.elements.length, 0),
      },
    });
    downloadText(JSON.stringify(report, null, 2), `composeforge-diagnose-${Date.now()}.json`);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => doc.emergencyExport()}
        className="flex items-center gap-1.5 rounded-md bg-[#7c5cff] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#8d70ff]"
      >
        <Download className="h-3.5 w-3.5" />
        {t('error.exportProject')}
      </button>
      <button
        type="button"
        onClick={exportDiagnostics}
        className="flex items-center gap-1.5 rounded-md border border-[#2a3146] bg-[#171c28] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:border-[#7c5cff]"
      >
        <FileWarning className="h-3.5 w-3.5" />
        {t('error.exportDiagnostics')}
      </button>
      {journal && (
        <button
          type="button"
          onClick={() => {
            window.location.reload();
          }}
          title={`Letzte Sicherung: ${new Date(journal.at).toLocaleString('de-DE')}`}
          className="text-[11px] text-[#8e96aa] underline decoration-dotted hover:text-white"
        >
          {t('error.reloadWithBackup')}
        </button>
      )}
      <span className="sr-only" aria-live="polite">
        {getErrors().length} Fehler, {getActions().length} Aktionen protokolliert
      </span>
    </>
  );
};

export default CrashRecoveryActions;
