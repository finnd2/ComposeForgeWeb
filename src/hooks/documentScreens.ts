/**
 * Screen lifecycle as pure project transforms.
 *
 * These were `useCallback` bodies inside `useDocument` that each mixed three things: a mutation of
 * the project, a decision about which screen becomes active, and a status message. Only the first is
 * a fact about the model — the other two are editor policy. Pulling the model part out makes it
 * testable without a React root and without an undo stack, and it shrinks the hook that was over its
 * size budget.
 *
 * Each function mutates the draft in place and returns what the caller needs to know; the hook keeps
 * owning `setActiveScreenId`, `setSelection` and `notify`.
 */
import {
  cloneBlocksForCopy,
  cleanConnections,
  ensureElementBlocks,
  ensureProjectBlocks,
  findScreen,
  uid,
  type Element,
  type Project,
  type Screen,
} from '../core/model';
import { createDefaultScreenTransition } from '../core/motion';

/** Appends an empty screen and returns its id, which the caller should activate. */
export function appendScreen(project: Project, name?: string): string {
  const id = uid('screen');
  project.screens.push({
    id,
    name: name || `Screen ${project.screens.length + 1}`,
    bg: project.theme?.background || '#F8FAFC',
    elements: [],
    statusBarsPadding: null,
    scrollable: false,
    transition: createDefaultScreenTransition(),
  });
  return id;
}

/**
 * Deep-copies a screen, including its elements and their blocks.
 *
 * Returns the new screen's id, or `null` when the source screen no longer exists (the caller read it
 * from a ref before the mutation, so it can be stale).
 */
export function duplicateScreenInto(project: Project, screenId: string, name?: string): string | null {
  const original = findScreen(project, screenId);
  if (!original) return null;
  const id = uid('screen');
  const clonedElements: Element[] = original.elements.map((el) => {
    const copy: Element = {
      ...(JSON.parse(JSON.stringify(el)) as Element),
      id: uid(el.type),
      blocks: cloneBlocksForCopy(el.blocks),
    };
    ensureElementBlocks(project, copy);
    return copy;
  });
  project.screens.push({
    id,
    name: name ?? `${original.name} Kopie`,
    bg: original.bg,
    elements: clonedElements,
    statusBarsPadding: original.statusBarsPadding,
    scrollable: Boolean(original.scrollable),
  });
  return id;
}

/**
 * Removes a screen.
 *
 * Refuses to remove the last one — an editor with zero screens has no valid state to render, and the
 * canvases downstream assume `screens[0]` exists. Returns the screen that should become active, or
 * `null` when nothing changed.
 */
export function removeScreen(project: Project, screenId: string): string | null {
  if (project.screens.length < 2) return null;
  project.screens = project.screens.filter((s) => s.id !== screenId);
  const fallbackId = project.screens[0].id;
  if (project.startScreen === screenId) project.startScreen = fallbackId;
  cleanConnections(project);
  ensureProjectBlocks(project);
  return fallbackId;
}

/** Sets one field on one screen. A no-op when the screen is gone. */
export function assignScreenField<K extends keyof Screen>(
  project: Project,
  screenId: string,
  key: K,
  value: Screen[K],
): void {
  const screen = findScreen(project, screenId);
  if (screen) screen[key] = value;
}
