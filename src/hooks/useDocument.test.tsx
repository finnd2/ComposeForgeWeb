// @vitest-environment jsdom
/**
 * Hook-level behaviour of `useDocument` that unit tests elsewhere cannot see:
 *
 * 1. Status messages are *events*: info expires after 5 s, errors stay until something succeeds. An
 *    error that silently vanishes reads as success.
 * 2. A pending expiry timer is cleaned up on unmount (no "state update on unmounted component").
 * 3. Normal edits still work and record history — the transaction wrapper must not have made the
 *    happy path cautious.
 *
 * The transactional guarantee itself (a throwing mutator leaves no trace) is proven directly against
 * `runMutation` in `src/core/tx.test.ts`; it is a pure function precisely so it needs no React harness.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import type { DocumentController } from './useDocument';

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let useDocument: () => DocumentController;

beforeAll(async () => {
  useDocument = (await import('./useDocument')).useDocument as () => DocumentController;
});

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

/** Mounts the hook in a real React root and hands the live controller back to the test. */
async function mountDoc(): Promise<{ get: () => DocumentController; unmount: () => Promise<void> }> {
  let controller: DocumentController | null = null;
  const Probe: React.FC = () => {
    controller = useDocument();
    return null;
  };
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => {
    root.render(<Probe />);
  });
  return {
    get: () => {
      if (!controller) throw new Error('controller not mounted');
      return controller;
    },
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
    },
  };
}

describe('useDocument — status message lifetimes', () => {
  it('expires info messages after 5 s', async () => {
    vi.useFakeTimers();
    const doc = await mountDoc();
    await act(async () => {
      doc.get().notify('Gespeichert');
    });
    expect(doc.get().statusMessage).toBe('Gespeichert');
    expect(doc.get().statusLevel).toBe('info');

    await act(async () => {
      vi.advanceTimersByTime(5001);
    });
    expect(doc.get().statusMessage).toBe('');
    await doc.unmount();
  });

  it('keeps error messages until something else happens', async () => {
    vi.useFakeTimers();
    const doc = await mountDoc();
    await act(async () => {
      doc.get().notify('Speichern fehlgeschlagen', 'error');
    });
    await act(async () => {
      vi.advanceTimersByTime(120_000);
    });
    expect(doc.get().statusMessage).toBe('Speichern fehlgeschlagen');
    expect(doc.get().statusLevel).toBe('error');
    await doc.unmount();
  });

  it('replaces an error with the next info message', async () => {
    vi.useFakeTimers();
    const doc = await mountDoc();
    await act(async () => {
      doc.get().notify('Fehler', 'error');
    });
    await act(async () => {
      doc.get().notify('Wieder gut');
    });
    expect(doc.get().statusMessage).toBe('Wieder gut');
    expect(doc.get().statusLevel).toBe('info');
    await doc.unmount();
  });

  it('clears a pending timer on unmount instead of warning about it', async () => {
    vi.useFakeTimers();
    const doc = await mountDoc();
    await act(async () => {
      doc.get().notify('gleich weg');
    });
    await doc.unmount();
    expect(() => vi.advanceTimersByTime(10_000)).not.toThrow();
  });
});

describe('useDocument — happy-path edits', () => {
  it('adds a screen, marks the project dirty and records undo history', async () => {
    const doc = await mountDoc();
    const before = doc.get().project.screens.length;

    await act(async () => {
      doc.get().addScreen('Zweiter');
    });

    const d = doc.get();
    expect(d.project.screens.length).toBe(before + 1);
    expect(d.project.screens.some((s) => s.name === 'Zweiter')).toBe(true);
    expect(d.dirty).toBe(true);
    expect(d.canUndo).toBe(true);

    await act(async () => {
      d.undo();
    });
    expect(doc.get().project.screens.length).toBe(before);
    await doc.unmount();
  });

  it('adds an element to the active screen', async () => {
    const doc = await mountDoc();
    await act(async () => {
      doc.get().addElement('button', 16, 16);
    });
    const screen = doc.get().activeScreen;
    expect(screen.elements.length).toBeGreaterThan(0);
    expect(screen.elements.some((e) => e.type === 'button')).toBe(true);
    await doc.unmount();
  });
});

describe('useDocument — the P1.2/P1.3 features through the real controller', () => {
  it('turns a selection into a component and places an instance of it', async () => {
    const doc = await mountDoc();
    // Two separate acts: `projectRef` updates after a commit, so two mutations in one tick would both
    // read the pre-batch screen.
    await act(async () => {
      doc.get().addElement('text', 24, 40);
    });
    await act(async () => {
      doc.get().addElement('button', 24, 100);
    });
    const elements = doc.get().activeScreen.elements;
    const selected = elements.slice(-2).map((e) => e.id);
    expect(selected).toHaveLength(2);

    // Two acts: `addElement` leaves its own selection behind and `selectionRef` settles on commit, so
    // selecting and creating in one tick would act on the previous selection.
    await act(async () => {
      doc.get().setSelection(selected);
    });
    await act(async () => {
      doc.get().createComponentFromSelection('Karte');
    });

    const after = doc.get();
    // The selection became one instance, and the master holds the two originals.
    expect(after.project.components).toHaveLength(1);
    const master = after.project.components[0];
    expect(master.elements).toHaveLength(2);
    expect(after.activeScreen.elements.filter((e) => selected.includes(e.id))).toHaveLength(0);
    const instance = after.activeScreen.elements.find((e) => e.type === 'component');
    expect(instance?.props.componentId).toBe(master.id);

    await act(async () => {
      after.addComponentInstance(master.id);
    });
    expect(doc.get().activeScreen.elements.filter((e) => e.type === 'component')).toHaveLength(2);
    await doc.unmount();
  });

  it('inserts a JSON snippet from the preset library, with fresh ids each time', async () => {
    const doc = await mountDoc();
    const start = doc.get().activeScreen.elements.length;
    await act(async () => {
      await doc.get().insertSnippet('hero_gradient');
    });
    const first = doc.get().activeScreen.elements.map((e) => e.id);
    expect(first.length).toBeGreaterThan(start);

    await act(async () => {
      await doc.get().insertSnippet('hero_gradient');
    });
    const all = doc.get().activeScreen.elements.map((e) => e.id);
    // The same snippet twice: double the elements, and no id appears twice — the property that made
    // ids templates rather than values.
    expect(all.length).toBe(start + (first.length - start) * 2);
    expect(new Set(all).size).toBe(all.length);
    await doc.unmount();
  });

  it('exports an Android project whose labels are resources', async () => {
    const doc = await mountDoc();
    await act(async () => {
      await doc.get().insertSnippet('hero_gradient');
    });
    const { androidProjectFiles } = await import('../core/androidTemplate');
    const files = androidProjectFiles(doc.get().project, {});
    const kotlin = files.filter((f) => f.path.endsWith('.kt')).map((f) => f.code).join('\n');
    const xml = files.find((f) => f.path.endsWith('values/strings.xml'))!.code;
    expect(kotlin).toContain('stringResource(R.string.');
    // Every referenced key is declared — the property the export gate now enforces.
    for (const [, key] of kotlin.matchAll(/R\.string\.([a-z0-9_]+)/g)) {
      expect(xml).toContain(`name="${key}"`);
    }
    await doc.unmount();
  });
});
