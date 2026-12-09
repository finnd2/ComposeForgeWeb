import { describe, it, expect } from 'vitest';
import {
  UNDO_COALESCE_MS,
  coalesceKey,
  nextUndoMarker,
  shouldCoalesceUndo,
} from './undoCoalesce';

describe('undo coalescing policy', () => {
  it('merges consecutive edits of the same field inside the window', () => {
    const key = coalesceKey('field', 'el_1', 'text');
    const marker = nextUndoMarker(key, 1_000);

    expect(shouldCoalesceUndo(marker, key, 1_000 + UNDO_COALESCE_MS - 1)).toBe(true);
    // 8 keystrokes in a second → one undo step
    let previous = marker;
    for (let i = 1; i <= 8; i += 1) {
      const now = 1_000 + i * 60;
      const merge = shouldCoalesceUndo(previous, key, now);
      expect(merge).toBe(true);
      if (!merge) previous = nextUndoMarker(key, now);
    }
  });

  it('starts a new step after a pause', () => {
    const key = coalesceKey('field', 'el_1', 'text');
    const marker = nextUndoMarker(key, 1_000);
    expect(shouldCoalesceUndo(marker, key, 1_000 + UNDO_COALESCE_MS)).toBe(false);
    expect(shouldCoalesceUndo(marker, key, 1_000 + UNDO_COALESCE_MS + 5_000)).toBe(false);
  });

  it('never merges different targets', () => {
    const a = coalesceKey('field', 'el_1', 'text');
    const b = coalesceKey('field', 'el_1', 'name');
    const c = coalesceKey('field', 'el_2', 'text');
    const marker = nextUndoMarker(a, 1_000);

    expect(shouldCoalesceUndo(marker, b, 1_010)).toBe(false);
    expect(shouldCoalesceUndo(marker, c, 1_010)).toBe(false);
    // A prop edit on the same key path is still a different scope
    expect(shouldCoalesceUndo(marker, coalesceKey('prop', 'el_1', 'text'), 1_010)).toBe(false);
  });

  it('treats an empty key as never coalescing', () => {
    expect(shouldCoalesceUndo({ key: '', at: 1_000 }, '', 1_010)).toBe(false);
    expect(nextUndoMarker('', 1_000)).toBeNull();
  });

  it('does not merge across a backwards clock jump', () => {
    const key = coalesceKey('nudge', 'el_1');
    const marker = nextUndoMarker(key, 5_000);
    expect(shouldCoalesceUndo(marker, key, 4_000)).toBe(false);
  });

  it('keys are stable and order-independent for the same input', () => {
    expect(coalesceKey('nudge', 'a,b')).toBe(coalesceKey('nudge', 'a,b'));
    expect(coalesceKey('nudge', 'a,b')).not.toBe(coalesceKey('nudge', 'b,a'));
  });
});
