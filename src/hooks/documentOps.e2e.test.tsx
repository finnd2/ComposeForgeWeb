// @vitest-environment jsdom
/**
 * The document operations, through the real controller.
 *
 * `documentOps.test.ts` proves the pure functions; this proves they are *wired* into `useDocument` —
 * that the toolbar's "Duplizieren" reaches `duplicateElements`, that undo pops the same ids back, and
 * that the extracted history hook still bounds itself. It matters because the operations were pulled
 * out of callbacks: a swapped argument would still typecheck when both parameters are strings.
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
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

/**
 * Mounts the hook.
 *
 * The demo project has several screens, so every element assertion reads `activeScreen` — *not*
 * `screens[0]`, which is usually a different screen and silently makes every count wrong.
 *
 * Important: `useDocument` returns a **new controller object on every render**, carrying the project
 * for that render. A captured controller is stale the moment it mutates, so every assertion below
 * re-reads `get()` after the `act` — reading `c().project` from before an edit shows the previous state
 * and makes working code look broken.
 */
async function mount() {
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
      await act(async () => root.unmount());
    },
  };
}

/**
 * Runs one controller mutation inside `act` and returns the controller for the *new* render.
 *
 * Needed by every test here: outside `act`, React does not flush the `setState` calls the mutation
 * makes, so the next `get()` still hands back the pre-edit controller and the operation appears to
 * have done nothing.
 */
async function edit(
  doc: Awaited<ReturnType<typeof mount>>,
  run: (c: DocumentController) => void,
): Promise<DocumentController> {
  await act(async () => {
    run(doc.get());
  });
  return doc.get();
}

describe('element operations through the controller', () => {
  it('duplicating keeps the original and selects the copy', async () => {
    const doc = await mount();
    const c = () => doc.get();
    await edit(doc, (x) => x.addElementAtCenter('button'));
    const originalId = c().activeScreen.elements.at(-1)!.id;
    await edit(doc, (x) => x.setSelection([originalId]));

    const before = c().activeScreen.elements.length;
    await edit(doc, (x) => x.duplicateSelected());

    const elements = c().activeScreen.elements;
    expect(elements).toHaveLength(before + 1);
    expect(elements.map((e) => e.id)).toContain(originalId);
    // The copy is what is selected afterwards — otherwise a second Ctrl+D would duplicate the wrong
    // element, which is the classic duplicate-in-place bug.
    expect(c().selection).toHaveLength(1);
    expect(c().selection[0]).not.toBe(originalId);
    await doc.unmount();
  });

  it('deleting removes the selection and clears it', async () => {
    const doc = await mount();
    const c = () => doc.get();
    await edit(doc, (x) => x.addElementAtCenter('button'));
    const id = c().activeScreen.elements.at(-1)!.id;
    await edit(doc, (x) => x.setSelection([id]));
    const before = c().activeScreen.elements.length;

    await edit(doc, (x) => x.deleteSelected());

    expect(c().activeScreen.elements).toHaveLength(before - 1);
    expect(c().selection).toEqual([]);
    await doc.unmount();
  });

  it('undo brings back the deleted element with the same id', async () => {
    const doc = await mount();
    const c = () => doc.get();
    await edit(doc, (x) => x.addElementAtCenter('button'));
    const id = c().activeScreen.elements.at(-1)!.id;
    await edit(doc, (x) => x.setSelection([id]));
    await edit(doc, (x) => x.deleteSelected());
    expect(c().activeScreen.elements.map((e) => e.id)).not.toContain(id);

    await edit(doc, (x) => x.undo());

    // Same id, not a fresh element: undo is a state pop, and ids are referenced by connections.
    expect(c().activeScreen.elements.map((e) => e.id)).toContain(id);
    await doc.unmount();
  });

  it('redo re-applies the delete', async () => {
    const doc = await mount();
    const c = () => doc.get();
    await edit(doc, (x) => x.addElementAtCenter('button'));
    const id = c().activeScreen.elements.at(-1)!.id;
    await edit(doc, (x) => x.setSelection([id]));
    await edit(doc, (x) => x.deleteSelected());
    await edit(doc, (x) => x.undo());
    await edit(doc, (x) => x.redo());
    expect(c().activeScreen.elements.map((e) => e.id)).not.toContain(id);
    await doc.unmount();
  });

  it('does not record an undo step for an empty selection', async () => {
    const doc = await mount();
    const c = () => doc.get();
    await edit(doc, (x) => x.addElementAtCenter('button'));
    const before = c().canUndo;
    await edit(doc, (x) => x.setSelection([]));
    await edit(doc, (x) => x.deleteSelected());
    // Deleting nothing must not make the undo button claim a step that changes nothing.
    expect(c().canUndo).toBe(before);
    await doc.unmount();
  });

  it('copy and paste produce an independent element', async () => {
    const doc = await mount();
    const c = () => doc.get();
    await edit(doc, (x) => x.addElementAtCenter('button'));
    const id = c().activeScreen.elements.at(-1)!.id;
    await edit(doc, (x) => x.setSelection([id]));
    const before = c().activeScreen.elements.length;

    await edit(doc, (x) => x.copySelected());
    await edit(doc, (x) => x.pasteClipboard());

    const elements = c().activeScreen.elements;
    // Relative, not absolute: the demo project already has elements on this screen.
    expect(elements).toHaveLength(before + 1);
    const original = elements.find((e) => e.id === id)!;
    const pasted = elements.find((e) => e.id !== id && e.id === c().selection[0])!;
    expect(pasted.id).not.toBe(id);
    // Offset by two grid cells, not stacked exactly on top of the original.
    expect({ x: pasted.x, y: pasted.y }).not.toEqual({ x: original.x, y: original.y });
    await doc.unmount();
  });

  it('nudging moves only the selection', async () => {
    const doc = await mount();
    const c = () => doc.get();
    await edit(doc, (x) => x.addElementAtCenter('button'));
    await edit(doc, (x) => x.addElementAtCenter('text'));
    const [first, second] = c().activeScreen.elements;
    const secondBefore = { x: second.x, y: second.y };
    await edit(doc, (x) => x.setSelection([first.id]));

    await edit(doc, (x) => x.nudge(10, 10));

    const after = c().activeScreen.elements;
    expect(after.find((e) => e.id === first.id)).toMatchObject({
      x: first.x + 10,
      y: first.y + 10,
    });
    expect(after.find((e) => e.id === second.id)).toMatchObject(secondBefore);
    await doc.unmount();
  });
});

describe('screen operations through the controller', () => {
  it('adding a screen activates it', async () => {
    const doc = await mount();
    const c = () => doc.get();
    const before = c().project.screens.length;
    await edit(doc, (x) => x.addScreen('Details'));
    expect(c().project.screens).toHaveLength(before + 1);
    expect(c().activeScreen.id).toBe(c().project.screens.at(-1)!.id);
    await doc.unmount();
  });

  it('deleting the active screen falls back to another one', async () => {
    const doc = await mount();
    const c = () => doc.get();
    await edit(doc, (x) => x.addScreen('Temp'));
    const doomed = c().activeScreen.id;
    await edit(doc, (x) => x.deleteScreen(doomed));
    expect(c().project.screens.map((s) => s.id)).not.toContain(doomed);
    // The panel must be showing a screen that exists.
    expect(c().project.screens.map((s) => s.id)).toContain(c().activeScreen.id);
    await doc.unmount();
  });

  it('duplicating a screen gives every element a fresh id', async () => {
    const doc = await mount();
    const c = () => doc.get();
    await edit(doc, (x) => x.addElementAtCenter('button'));
    const original = c().activeScreen;
    const originalIds = original.elements.map((e) => e.id);
    await edit(doc, (x) => x.duplicateScreen(original.id));
    expect(c().activeScreen.id).not.toBe(original.id);
    for (const el of c().activeScreen.elements) expect(originalIds).not.toContain(el.id);
    await doc.unmount();
  });
});

describe('the history is bounded', () => {
  it('keeps at most MAX_HISTORY steps', async () => {
    const doc = await mount();
    const c = () => doc.get();
    await edit(doc, (x) => x.addElementAtCenter('button'));
    const id = c().activeScreen.elements.at(-1)!.id;
    await edit(doc, (x) => x.setSelection([id]));

    // 100 distinct edits: far more than the stack keeps. Each nudge is coalesced unless separated,
    // so alternate between two different coalesce keys to force separate entries.
    for (let i = 0; i < 100; i += 1) {
      await edit(doc, (x) => x.nudge(i % 2 === 0 ? 1 : -1, 0));
      await edit(doc, (x) => x.setProp(id, 'text', `t${i}`));
    }

    // Undoing more times than the bound must terminate without throwing and leave a valid project.
    let guard = 0;
    while (c().canUndo && guard < 200) {
      await edit(doc, (x) => x.undo());
      guard += 1;
    }
    expect(guard).toBeLessThanOrEqual(80);
    expect(c().activeScreen.elements.length).toBeGreaterThan(0);
    await doc.unmount();
  }, 60_000);
});
