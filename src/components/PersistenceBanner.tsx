import React from 'react';
import { AlertOctagon, Download, HardDriveDownload, X } from 'lucide-react';
import type { DocumentController } from '../hooks/useDocument';
import { formatBytes } from '../core/persistence';
import { t } from '../i18n';

interface PersistenceBannerProps {
  doc: DocumentController;
}

/**
 * Blocking, dismissible-but-honest banner for storage failures.
 *
 * The previous behaviour swallowed `QuotaExceededError`, so a user could keep editing a project
 * that was no longer being saved. This banner is the whole point of P0-C: if the bytes did not
 * reach storage, the UI says so and offers the escape hatch.
 */
export const PersistenceBanner: React.FC<PersistenceBannerProps> = ({ doc }) => {
  const [busy, setBusy] = React.useState(false);
  const problem = doc.persistProblem;
  if (!problem) return null;

  const isQuota = problem.reason === 'quota';

  const handleSave = async () => {
    setBusy(true);
    try {
      await doc.saveProjectJson();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="alert"
      className="flex items-start gap-3 border-b border-[#7c2d3a] bg-[#2a1116] px-3 py-2 text-xs text-[#ffd9df]"
    >
      <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-[#ff8a9b]" />
      <div className="min-w-0 flex-1">
        <strong className="font-semibold">
          {isQuota ? t('persist.recoveringTitle') : t('persist.unavailableTitle')}
        </strong>
        <p className="mt-0.5 leading-relaxed text-[#e7b8c1]">
          {problem.message}
          {typeof problem.bytes === 'number' && isQuota ? ` (${formatBytes(problem.bytes)})` : ''}
          {' '}Deine Änderungen sind nur im Arbeitsspeicher – exportiere das Projekt jetzt.
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={handleSave}
          disabled={busy}
          className="flex items-center gap-1.5 rounded-md bg-[#7c5cff] px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#8d70ff] disabled:opacity-50"
        >
          <HardDriveDownload className="h-3.5 w-3.5" />
          {busy ? t('persist.saving') : t('persist.exportNow')}
        </button>
        <button
          type="button"
          onClick={() => doc.exportProjectJson()}
          className="flex items-center gap-1.5 rounded-md border border-[#4a2a33] bg-[#1a1013] px-2.5 py-1.5 text-[11px] font-medium text-white transition-colors hover:border-[#7c5cff]"
        >
          <Download className="h-3.5 w-3.5" />
          {t('persist.exportJson')}
        </button>
        <button
          type="button"
          onClick={doc.dismissPersistProblem}
          title={t('persist.dismiss')}
          className="rounded p-1 text-[#e7b8c1] hover:bg-[#3a1a21] hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

export default PersistenceBanner;
