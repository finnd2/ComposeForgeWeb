/**
 * Transactional mutation primitive.
 *
 * The studio's entire edit path goes through one rule: **a failed edit must leave no trace**. Not a
 * half-edited document, not a dirty flag, and not an undo step pointing at a state that never existed.
 *
 * Applying the mutation to a throwaway draft is the cheap way to get that guarantee: the change is
 * visible only if every statement in the mutator completed. This is deliberately a pure function so the
 * guarantee is unit-tested without mounting React.
 */

export type MutationOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; error: unknown };

/**
 * Runs `fn` against a private clone of `current`.
 *
 * @param current  the live value — never mutated
 * @param clone    deep-copy strategy (the document uses a JSON round-trip)
 * @param fn       the mutator; may throw freely
 * @returns `{ ok: true, value }` with the new value, or `{ ok: false, error }` if `fn` threw
 */
export function runMutation<T>(
  current: T,
  clone: (value: T) => T,
  fn: (draft: T) => void,
): MutationOutcome<T> {
  const draft = clone(current);
  try {
    fn(draft);
    return { ok: true, value: draft };
  } catch (error) {
    return { ok: false, error };
  }
}
