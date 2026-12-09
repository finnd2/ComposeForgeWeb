/**
 * Undo coalescing.
 *
 * The in-memory history is a stack of full project snapshots. Writing one snapshot per keystroke
 * made an 80-entry stack represent about one sentence of typing. This module holds the (pure)
 * decision of whether a new edit continues the previous history step or starts a new one.
 *
 * The full patch-based history model is a separate, larger piece of work; keeping the decision here
 * means that migration can swap the storage without changing the policy under test.
 */

export interface UndoMarker {
  key: string;
  at: number;
}

/** Consecutive edits of the same target within this window collapse into one step. */
export const UNDO_COALESCE_MS = 600;

/**
 * Builds the key for an edit target. Empty/absent keys never coalesce (every call is its own step),
 * which is the correct default for structural operations such as adding or deleting elements.
 */
export function coalesceKey(scope: 'field' | 'prop' | 'nudge' | 'text', ...parts: Array<string | number>): string {
  return [scope, ...parts].join(':');
}

export function shouldCoalesceUndo(
  previous: UndoMarker | null,
  key: string,
  now: number,
  windowMs: number = UNDO_COALESCE_MS,
): boolean {
  if (!key) return false;
  if (!previous) return false;
  if (previous.key !== key) return false;
  // Clock skew or a backwards jump must not merge unrelated edits.
  if (now < previous.at) return false;
  return now - previous.at < windowMs;
}

/** The marker to remember after an edit (null when the edit must not be coalesced into). */
export function nextUndoMarker(key: string, now: number): UndoMarker | null {
  return key ? { key, at: now } : null;
}
