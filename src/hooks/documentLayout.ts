/**
 * Multi-selection layout: align, distribute, z-order.
 *
 * All three were inline `mutate` bodies in `useDocument`. They are pure arithmetic over a screen's
 * elements, which makes them the most valuable thing in that file to be able to test directly — a
 * one-pixel error in `distribute` is invisible in the UI and obvious in a unit test.
 *
 * Conventions that were implicit in the originals and are now written down:
 *   - a single selected element aligns against the **screen**, not against itself (which would be a
 *     no-op the user could not distinguish from "the button is broken");
 *   - distribute needs three elements to define two gaps, and rounds to whole pixels because the
 *     document coordinates are integers.
 */
import { findScreen, type Element, type Project } from '../core/model';

export type AlignKind = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
export type ZOrder = 'back' | 'backward' | 'forward' | 'front';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The box alignment is measured against: the bounding box of the selection, or the screen when a
 * single element is selected.
 */
export function alignBox(project: Project, elements: Element[]): Rect {
  if (elements.length === 1) {
    return { x: 0, y: 0, w: project.device.w, h: project.device.h };
  }
  const minX = Math.min(...elements.map((e) => e.x));
  const minY = Math.min(...elements.map((e) => e.y));
  return {
    x: minX,
    y: minY,
    w: Math.max(...elements.map((e) => e.x + e.w)) - minX,
    h: Math.max(...elements.map((e) => e.y + e.h)) - minY,
  };
}

/** Positions one element within `box`. Separated so the test table can cover all six kinds. */
export function alignInto(element: Element, box: Rect, kind: AlignKind): void {
  switch (kind) {
    case 'left':
      element.x = Math.round(box.x);
      break;
    case 'center':
      element.x = Math.round(box.x + (box.w - element.w) / 2);
      break;
    case 'right':
      element.x = Math.round(box.x + box.w - element.w);
      break;
    case 'top':
      element.y = Math.round(box.y);
      break;
    case 'middle':
      element.y = Math.round(box.y + (box.h - element.h) / 2);
      break;
    case 'bottom':
      element.y = Math.round(box.y + box.h - element.h);
      break;
  }
}

/** Aligns the selected elements of a screen. Returns the elements touched (empty if none). */
export function alignElements(
  project: Project,
  screenId: string,
  selectedIds: string[],
  kind: AlignKind,
): Element[] {
  const screen = findScreen(project, screenId) ?? project.screens[0];
  const selected = new Set(selectedIds);
  const elements = screen.elements.filter((e) => selected.has(e.id));
  if (elements.length === 0) return [];
  const box = alignBox(project, elements);
  for (const el of elements) alignInto(el, box, kind);
  return elements;
}

/**
 * Spreads three or more elements so the gaps between them are equal.
 *
 * The outermost two keep their positions; everything between is re-placed. Fewer than three elements
 * means fewer than two gaps, which is not a distribution problem — returns false rather than
 * inventing a result.
 */
export function distributeElements(
  project: Project,
  screenId: string,
  selectedIds: string[],
  axis: 'horizontal' | 'vertical',
): boolean {
  const screen = findScreen(project, screenId) ?? project.screens[0];
  const selected = new Set(selectedIds);
  if (selected.size < 3) return false;
  const elements = screen.elements.filter((e) => selected.has(e.id));
  if (elements.length < 3) return false;

  if (axis === 'horizontal') {
    elements.sort((a, b) => a.x - b.x);
    const minX = elements[0].x;
    const last = elements[elements.length - 1];
    const totalW = elements.reduce((acc, e) => acc + e.w, 0);
    const gap = (last.x + last.w - minX - totalW) / (elements.length - 1);
    let cursor = minX;
    for (const el of elements) {
      el.x = Math.round(cursor);
      cursor += el.w + gap;
    }
  } else {
    elements.sort((a, b) => a.y - b.y);
    const minY = elements[0].y;
    const last = elements[elements.length - 1];
    const totalH = elements.reduce((acc, e) => acc + e.h, 0);
    const gap = (last.y + last.h - minY - totalH) / (elements.length - 1);
    let cursor = minY;
    for (const el of elements) {
      el.y = Math.round(cursor);
      cursor += el.h + gap;
    }
  }
  return true;
}

/** Moves an element within its screen's painting order. */
export function reorderElements(project: Project, screenId: string, elementId: string, where: ZOrder): void {
  const screen = findScreen(project, screenId) ?? project.screens[0];
  const index = screen.elements.findIndex((e) => e.id === elementId);
  if (index < 0) return;
  let target = index;
  if (where === 'back') target = 0;
  else if (where === 'backward') target = Math.max(0, index - 1);
  else if (where === 'forward') target = Math.min(screen.elements.length - 1, index + 1);
  else if (where === 'front') target = screen.elements.length - 1;
  if (target === index) return;
  const [item] = screen.elements.splice(index, 1);
  screen.elements.splice(target, 0, item);
}
