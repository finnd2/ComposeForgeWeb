/**
 * The undo/redo stacks, gesture snapshots and undo coalescing.
 *
 * Behaviour that used to be interleaved with document state in `useDocument` and therefore could only
 * be tested through a full React mount:
 *
 *   - **Bounded history** — `MAX_HISTORY` entries, oldest dropped. Unbounded history is a memory
 *     leak that only shows up on a long session.
 *   - **A failed edit leaves no trace** — the snapshot is pushed *after* the mutation succeeded, so
 *     the history can never contain a state that was never applied.
 *   - **Coalescing** — consecutive edits with the same key inside the window collapse into one step.
 *     Typing a sentence used to produce one entry per keystroke.
 *   - **Gestures** — a drag records one snapshot from `beginGesture` and commits it in `endGesture`,
 *     and only if something actually changed.
 *
 * Stacks live in refs (they are not rendered); `version` is the render-visible counter that tells the
 * UI whether the undo button is enabled.
 */
import { useCallback, useRef, useState } from 'react';
import { cloneProject, type Project } from '../core/model';
import {
  UNDO_COALESCE_MS,
  nextUndoMarker,
  shouldCoalesceUndo,
  type UndoMarker,
} from '../core/undoCoalesce';

/** How many steps the history keeps. Deep enough to undo a session's worth of edits, bounded. */
export const MAX_HISTORY = 80;

export interface UndoHistory {
  /** Records a pre-edit snapshot. Clears the redo stack. */
  push: (snapshot: Project) => void;
  /** Pops the previous state, pushing the current one onto redo. */
  undo: (current: Project) => Project | null;
  /** Pops the next state, pushing the current one back onto undo. */
  redo: (current: Project) => Project | null;
  /** Starts a gesture: the snapshot is taken now, committed in `endGesture`. */
  begin: (current: Project) => void;
  /** Commits the gesture snapshot if the document actually changed. */
  end: (current: Project) => void;
  /** True when an undo step with this key was just recorded, i.e. no new snapshot is needed. */
  shouldCoalesce: (key: string) => boolean;
  /** Remembers the marker for the edit that was just applied. */
  markApplied: (key: string, at: number) => void;
  /** Forgets coalescing, so the next edit starts a new step. */
  resetCoalesce: () => void;
  /** Drops both stacks. Used when a different document is loaded. */
  clear: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

export function useUndoHistory(onPush: () => void): UndoHistory {
  const undoStackRef = useRef<Project[]>([]);
  const redoStackRef = useRef<Project[]>([]);
  const gestureSnapRef = useRef<Project | null>(null);
  const lastUndoRef = useRef<UndoMarker | null>(null);
  // Not read directly for rendering; bumping it is what makes `canUndo`/`canRedo` re-evaluate.
  const [, setVersion] = useState(0);
  const onPushRef = useRef(onPush);
  onPushRef.current = onPush;

  const push = useCallback((snapshot: Project) => {
    undoStackRef.current.push(cloneProject(snapshot));
    if (undoStackRef.current.length > MAX_HISTORY) undoStackRef.current.shift();
    redoStackRef.current = [];
    onPushRef.current();
    setVersion((v) => v + 1);
  }, []);

  const undo = useCallback((current: Project): Project | null => {
    lastUndoRef.current = null;
    const previous = undoStackRef.current.pop();
    if (!previous) return null;
    redoStackRef.current.push(cloneProject(current));
    setVersion((v) => v + 1);
    return previous;
  }, []);

  const redo = useCallback((current: Project): Project | null => {
    lastUndoRef.current = null;
    const next = redoStackRef.current.pop();
    if (!next) return null;
    undoStackRef.current.push(cloneProject(current));
    setVersion((v) => v + 1);
    return next;
  }, []);

  const begin = useCallback((current: Project) => {
    gestureSnapRef.current = cloneProject(current);
  }, []);

  const end = useCallback((current: Project) => {
    const snapshot = gestureSnapRef.current;
    gestureSnapRef.current = null;
    if (!snapshot) return;
    if (JSON.stringify(snapshot) === JSON.stringify(current)) return;
    push(snapshot);
  }, [push]);

  const shouldCoalesce = useCallback((key: string) => {
    return shouldCoalesceUndo(lastUndoRef.current, key, Date.now(), UNDO_COALESCE_MS);
  }, []);

  const markApplied = useCallback((key: string, at: number) => {
    lastUndoRef.current = nextUndoMarker(key, at);
  }, []);

  const resetCoalesce = useCallback(() => {
    lastUndoRef.current = null;
  }, []);

  const clear = useCallback(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    lastUndoRef.current = null;
    gestureSnapRef.current = null;
    setVersion((v) => v + 1);
  }, []);

  return {
    push,
    undo,
    redo,
    begin,
    end,
    shouldCoalesce,
    markApplied,
    resetCoalesce,
    clear,
    canUndo: undoStackRef.current.length > 0,
    canRedo: redoStackRef.current.length > 0,
  };
}
