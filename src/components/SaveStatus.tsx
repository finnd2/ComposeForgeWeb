import React from 'react';
import { AlertTriangle, Check, CloudOff, FileWarning } from 'lucide-react';
import type { DocumentController } from '../hooks/useDocument';
import { t } from '../i18n';

interface SaveStatusProps {
  doc: DocumentController;
}

function relativeTime(at: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 5) return 'gerade eben';
  if (seconds < 60) return `vor ${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `vor ${minutes} min`;
  return new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

/**
 * Honest save indicator for the footer.
 *
 * Three distinct states, because they mean different things to the user: *cached* (an autosave
 * exists, a crash would cost little), *unsaved changes* (bytes exist only in memory since the last
 * cache write), and *storage failing* (nothing is being written at all).
 */
export const SaveStatus: React.FC<SaveStatusProps> = ({ doc }) => {
  const [tick, setTick] = React.useState(0);

  // Re-render the relative timestamp without re-rendering the document tree.
  React.useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 15_000);
    return () => window.clearInterval(id);
  }, []);

  if (doc.persistProblem) {
    return (
      <span className="flex items-center gap-1 text-[#ff9db0]" title={doc.persistProblem.message}>
        <CloudOff className="h-3 w-3" />
        nicht gesichert
      </span>
    );
  }

  if (doc.dirty) {
    return (
      <span className="flex items-center gap-1 text-[#ffd79d]" title={t('studio.saveTooltip')}>
        <FileWarning className="h-3 w-3" />
        {t('studio.unsaved')}
        {doc.lastSavedAt ? ` · Cache ${relativeTime(doc.lastSavedAt)}` : ''}
      </span>
    );
  }

  return (
    <span
      className="flex items-center gap-1 text-emerald-300/90"
      title={doc.savedToFile ? t('persist.savedToFile', { file: doc.savedToFile }) : undefined}
      data-tick={tick}
    >
      <Check className="h-3 w-3" />
      {doc.savedToFile ? doc.savedToFile : 'gesichert'}
      {doc.lastSavedAt ? ` · ${relativeTime(doc.lastSavedAt)}` : ''}
    </span>
  );
};

export default SaveStatus;
