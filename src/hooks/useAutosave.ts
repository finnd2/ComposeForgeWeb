/**
 * Autosave: debounced writes, loud failures, and no lost edits on tab close.
 *
 * Extracted from `useDocument`, where it sat between the media migration effect and the undo stack
 * and was impossible to reason about in isolation. Its two guarantees are worth stating because both
 * were once broken:
 *
 *   1. **Debounced** — typing used to serialise the whole project on every keystroke.
 *   2. **Loud on failure** — a quota error used to be swallowed, so the UI said "saved" while the
 *      last edit was already gone. It now raises a blocking problem, which the caller shows as a
 *      banner, and records a diagnostic.
 *
 * `flush` is returned so the caller can force a write (before an export, say) and so a closing tab
 * gets the pending edit.
 */
import { useCallback, useEffect, useRef } from 'react';
import { persistProjectCache, storageAvailable, type PersistFailure } from '../core/persistence';
import { recordError } from '../core/diagnostics';
import { t } from '../i18n';
import type { Project } from '../core/model';

/** Long enough to coalesce typing, short enough that a crash loses little. */
export const AUTOSAVE_DEBOUNCE_MS = 400;

export interface AutosaveOptions {
  project: Project;
  /** Called with the failure, or `null` after a successful write. */
  onProblem: (problem: PersistFailure | null) => void;
  /** Called with the timestamp of a write that actually reached storage. */
  onSaved: (at: number) => void;
}

export interface Autosave {
  /** Writes any pending project immediately. Returns whether the write succeeded. */
  flush: () => boolean;
  /** Writes a specific project now (used after a successful disk save). */
  writeNow: (project: Project) => boolean;
}

export function useAutosave({ project, onProblem, onSaved }: AutosaveOptions): Autosave {
  const saveTimerRef = useRef<number | null>(null);
  const pendingProjectRef = useRef<Project | null>(null);
  // Kept in refs so the debounce effect does not reschedule on every render of the caller.
  const onProblemRef = useRef(onProblem);
  onProblemRef.current = onProblem;
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  const writeNow = useCallback((value: Project): boolean => {
    if (!storageAvailable()) {
      onProblemRef.current({ reason: 'unavailable', message: t('persist.unavailableHint') });
      return false;
    }
    const result = persistProjectCache(value);
    if (!result.ok) {
      const failure = result.failure ?? { reason: 'unknown', message: 'Autosave fehlgeschlagen.' };
      onProblemRef.current(failure);
      recordError({
        kind: 'persistence',
        message: failure.message,
        context: { reason: failure.reason },
      });
      return false;
    }
    onProblemRef.current(null);
    onSavedRef.current(Date.now());
    return true;
  }, []);

  const flush = useCallback((): boolean => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingProjectRef.current;
    pendingProjectRef.current = null;
    if (!pending) return true;
    return writeNow(pending);
  }, [writeNow]);

  useEffect(() => {
    pendingProjectRef.current = project;
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      const pending = pendingProjectRef.current;
      pendingProjectRef.current = null;
      if (pending) writeNow(pending);
    }, AUTOSAVE_DEBOUNCE_MS);
  }, [project, writeNow]);

  // A closing or backgrounded tab must not lose the pending edit.
  useEffect(() => {
    const onHide = () => flush();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      flush();
    };
  }, [flush]);

  return { flush, writeNow };
}
