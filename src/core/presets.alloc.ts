/**
 * Id allocation for preset instantiation.
 *
 * A preset is a template: it is instantiated many times, and every instantiation needs its own ids —
 * otherwise the second inserted card's handlers target the first card's buttons. But an id is also a
 * *document identity*: the goldens for the four app templates are keyed on them, and preview/export
 * diagnostics use them to point at elements.
 *
 * So allocation is an explicit, injectable step with two modes (see `PresetAssign` in `presets.ts`):
 *
 * - **`scope: "instance"`** — every id is minted fresh from counters. Deterministic per allocator, so a
 *   test can assert on ids without them being random.
 * - **`scope: "document"`** — the payload's literal ids are restored for that preset, and only the ids
 *   the payload cannot know (auto block ids) are minted. This keeps the shipped templates identical
 *   and lets `target: "group"` hand back the whole document as the studio selection.
 */
/**
 * How the caller wants ids treated. Chosen by the caller, **not** stored in the preset: the same
 * content is thrown away after a palette click and preserved by the exporter tests.
 *
 * - `fresh` — mint every id (the default; a snippet inserted twice must not collide with itself).
 * - `document` — keep the payload's literal per-element `id` and mint only what it cannot know (its
 *   blocks). This is the mode the golden tests use, and it is invalid for a snippet without ids.
 */
export type AssignMode = 'fresh' | 'document';

export interface AssignOptions {
  mode?: AssignMode;
  /** Element name to select afterwards, resolved once the elements exist. */
  pick?: string;
}

export interface Allocator {
  /**
   * Starts one instantiation.
   *
   * `keepIds` is set for document-scoped presets: their payload carries literal element ids, and the
   * allocator must not mint replacements — a goldened project that renames its elements is a different
   * project.
   */
  begin(options?: AssignOptions): void;
  element(prefix: string): string;
  /** An id for an element the payload names; honours `keepIds`. */
  declared(prefix: string, literal: string | undefined): string;
  block(): string;
  connection(key: string): string;
  /** Every id this instantiation owns — the `target: "group"` selection. */
  ownedIds(): string[];
  rememberName(name: string, id: string): void;
  /** The ids to select after insertion, resolved from `AssignOptions.pick`. */
  selection(options?: AssignOptions): string[];
}

/**
 * Default fresh-id source: the same generator `model.uid` uses, so a preset never becomes a second,
 * subtly different id space. Kept local (rather than importing `uid`) so this module has no document
 * dependency and stays trivially testable.
 */
function defaultMint(prefix: string): string {
  const bytes = new Uint8Array(2);
  globalThis.crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

/**
 * @param mint the fresh-id source. Defaults to the document model's `uid`, so a snippet inserted into
 * a project with existing elements cannot collide with them — a per-allocator counter would restart at
 * zero on every insertion and produce exactly that.
 */
export function createAllocator(mint: (prefix: string) => string = defaultMint): Allocator {
  let counters = new Map<string, number>();
  let connections = new Map<string, string>();
  let owned: string[] = [];
  let names = new Map<string, string>();
  let keep = false;

  const next = (prefix: string): string => mint(prefix);

  return {
    begin(options) {
      counters = new Map();
      connections = new Map();
      names = new Map();
      owned = [];
      keep = options?.mode === 'document';
    },
    element(prefix) {
      const id = next(prefix);
      owned.push(id);
      return id;
    },
    declared(prefix, literal) {
      if (keep && literal) {
        owned.push(literal);
        return literal;
      }
      return this.element(prefix);
    },
    block() {
      // A document-scoped preset cannot predict its block ids (the payload has no place for them),
      // so they are minted either way — from a counter so a reviewable project stays reviewable.
      const n = counters.get('blk') ?? 0;
      counters.set('blk', n + 1);
      const id = keep ? `blk_${n.toString(36).padStart(4, '0')}` : mint('blk');
      owned.push(id);
      return id;
    },
    connection(key) {
      const existing = connections.get(key);
      if (existing) return existing;
      const id = keep ? `conn_${key}` : next('conn');
      connections.set(key, id);
      owned.push(id);
      return id;
    },
    ownedIds() {
      return [...owned];
    },
    rememberName(name, id) {
      names.set(name, id);
    },
    selection(options) {
      if (!options?.pick) return [...owned];
      return [names.get(options.pick) ?? ''].filter(Boolean);
    },
  };
}
