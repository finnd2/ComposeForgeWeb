import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary';
import { initLocale, t } from './i18n';

// Restore the persisted locale before the first render, so the UI never flashes the wrong language.
initLocale();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root-Element #root nicht gefunden.');
}

/**
 * The root boundary is intentionally *outside* `App`: if `useDocument` or the layout throws, the
 * user still gets a screen that can export the project and the diagnostics. A white page with no
 * exit is the one failure mode a design tool must never have.
 */
ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <ErrorBoundary
      label="ComposeForge"
      variant="app"
      actions={<EmergencyProjectDownload />}
    >
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);

/**
 * Root-fallback escape hatch that does not need the document controller (which may itself have
 * thrown): it reads the last autosaved/journal copy straight out of storage.
 */
function EmergencyProjectDownload() {
  const [status, setStatus] = React.useState<string>('');

  const handleExport = React.useCallback(() => {
    void (async () => {
      try {
        const { latestJournalEntry, downloadText } = await import('./core/persistence');
        const entry = latestJournalEntry();
        if (!entry) {
          setStatus(t('error.noBackup'));
          return;
        }
        downloadText(entry.json, `${entry.projectName || 'ComposeForge'}-sicherung.json`);
        setStatus(
          t('error.backupExported', { date: new Date(entry.at).toLocaleString('de-DE') }),
        );
      } catch (error) {
        setStatus(error instanceof Error ? error.message : 'Export fehlgeschlagen.');
      }
    })();
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={handleExport}
        className="rounded-md bg-[#7c5cff] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#8d70ff]"
        title="Exportiert die letzte Sicherung aus dem Browser-Speicher"
      >
        {t('error.exportBackup')}
      </button>
      {status && <span className="text-[11px] text-[#9aa3b8]">{status}</span>}
    </>
  );
}
