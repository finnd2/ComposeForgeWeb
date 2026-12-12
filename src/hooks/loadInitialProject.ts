/**
 * Loading the working document at startup.
 *
 * Three sources, in order of recency and loss tolerance:
 *
 *   1. **the autosave cache** — what the user last had open;
 *   2. **the recovery journal** — a previous *explicit* save, used only when the cache is corrupt.
 *      This is why a damaged document is not fatal: there is always somewhere to step back to;
 *   3. **the demo project** — never an empty canvas, which reads as a bug rather than as a blank page.
 *
 * The precedence is the whole reason this is a module with its own tests rather than a closure in
 * the hook: getting the order wrong silently discards the user's work, and the failure looks like
 * "it forgot my project" with no error.
 */
import { createDemoProject } from '../core/demo';
import { latestJournalEntry, loadProjectCache, type PersistFailure } from '../core/persistence';
import { describeMigration } from '../core/migrations';
import { normalizeProject } from '../core/model';
import { recordError } from '../core/diagnostics';
import { t } from '../i18n';
import type { Project } from '../core/model';

export interface LoadResult {
  project: Project;
  /** Non-fatal facts about the load (migration, recovery) to surface in the status bar. */
  notice: string;
  /** Blocking problem the UI must show. */
  problem: PersistFailure | null;
}

/** Normalises a stored payload, collecting a migration notice rather than throwing it away. */
function parseStoredProject(raw: string): { project: Project; notice: string } {
  let notice = '';
  const project = normalizeProject(JSON.parse(raw) as Record<string, unknown>, {
    onMigration: (result) => {
      notice = describeMigration(result);
      if (result.futureVersion) {
        recordError({
          kind: 'persistence',
          message: describeMigration(result),
          context: { fromVersion: result.fromVersion },
        });
      }
    },
  });
  return { project, notice };
}

export function loadInitialProject(): LoadResult {
  const cached = loadProjectCache();
  if (cached) {
    try {
      const { project, notice } = parseStoredProject(cached.json);
      return { project, notice, problem: null };
    } catch (error) {
      recordError({
        kind: 'persistence',
        message: 'Autosave konnte nicht gelesen werden.',
        stack: error instanceof Error ? error.stack : undefined,
      });
      const journal = latestJournalEntry();
      if (journal) {
        try {
          const project = normalizeProject(JSON.parse(journal.json) as Record<string, unknown>);
          return {
            project,
            notice: t('persist.restoredFrom', {
              date: new Date(journal.at).toLocaleString('de-DE'),
            }),
            problem: null,
          };
        } catch {
          /* the journal is damaged too — fall through to the demo project */
        }
      }
      return {
        project: createDemoProject(),
        notice: '',
        problem: { reason: 'unknown', message: t('persist.corrupted') },
      };
    }
  }
  return { project: createDemoProject(), notice: '', problem: null };
}
