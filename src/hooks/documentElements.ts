/**
 * Selection-level element operations: delete, duplicate, copy, paste, nudge.
 *
 * `duplicateSelected` and `pasteClipboard` were near-identical 25-line copies that differed only in
 * where the source elements came from — the kind of pair that drifts (one gets a fix, the other does
 * not). They now share `cloneElementInto`, which is the single place that knows what makes a copy a
 * *copy*: new id, " Kopie" suffix, offset by two grid cells, a freshly routed action id, and blocks
 * cloned so the two elements do not share block objects.
 */
import {
  cleanConnections,
  cloneBlocksForCopy,
  ensureElementBlocks,
  ensureProjectBlocks,
  findScreen,
  uid,
  type Element,
  type Project,
} from '../core/model';
import { getWidgetDef, routeOf } from '../core/registry';

/** A deep, independent copy of `source`, placed `offset` away, with a routed action id. */
function cloneElementInto(
  project: Project,
  source: Element,
  offset: number,
): Element {
  const def = getWidgetDef(source.type);
  const name = `${source.name} Kopie`;
  const copy: Element = {
    ...(JSON.parse(JSON.stringify(source)) as Element),
    id: uid(source.type),
    name,
    x: source.x + offset,
    y: source.y + offset,
    // The copy is a new element in the routemap, so its action id has to be minted, not shared.
    actionId: def.event ? `${routeOf(name)}_${def.event}` : '',
    blocks: cloneBlocksForCopy(source.blocks),
  };
  ensureElementBlocks(project, copy);
  return copy;
}

/** Deletes the selected elements of a screen and the connections that pointed at them. */
export function deleteElements(project: Project, screenId: string, selectedIds: string[]): boolean {
  const selected = new Set(selectedIds);
  if (selected.size === 0) return false;
  const screen = findScreen(project, screenId) ?? project.screens[0];
  screen.elements = screen.elements.filter((e) => !selected.has(e.id));
  // A connection whose source no longer exists would emit a dangling reference.
  cleanConnections(project);
  ensureProjectBlocks(project);
  return true;
}

/** Copies the selected elements in place, offset by two grid cells. Returns the new ids. */
export function duplicateElements(
  project: Project,
  screenId: string,
  selectedIds: string[],
): string[] {
  const selected = new Set(selectedIds);
  if (selected.size === 0) return [];
  const screen = findScreen(project, screenId) ?? project.screens[0];
  const sources = screen.elements.filter((e) => selected.has(e.id));
  const newIds: string[] = [];
  for (const source of sources) {
    const copy = cloneElementInto(project, source, project.grid * 2);
    screen.elements.push(copy);
    newIds.push(copy.id);
  }
  return newIds;
}

/** Appends copies of the clipboard contents. Returns the new ids. */
export function pasteElements(
  project: Project,
  screenId: string,
  clipboard: Element[],
): string[] {
  if (clipboard.length === 0) return [];
  const screen = findScreen(project, screenId) ?? project.screens[0];
  const newIds: string[] = [];
  for (const source of clipboard) {
    const copy = cloneElementInto(project, source, project.grid * 2);
    screen.elements.push(copy);
    newIds.push(copy.id);
  }
  return newIds;
}

/** Reads the selection into a clipboard snapshot (deep copies, so later edits do not leak in). */
export function copyElements(project: Project, screenId: string, selectedIds: string[]): Element[] {
  const screen = findScreen(project, screenId) ?? project.screens[0];
  const selected = new Set(selectedIds);
  return screen.elements
    .filter((e) => selected.has(e.id))
    .map((e) => JSON.parse(JSON.stringify(e)) as Element);
}

/** Moves the selected elements by a delta. */
export function nudgeElements(project: Project, screenId: string, selectedIds: string[], dx: number, dy: number): void {
  const screen = findScreen(project, screenId) ?? project.screens[0];
  const selected = new Set(selectedIds);
  for (const el of screen.elements) {
    if (!selected.has(el.id)) continue;
    el.x += dx;
    el.y += dy;
  }
}
