/**
 * The pure document operations extracted from `useDocument`.
 *
 * These functions were untestable before because they lived inside `useCallback` bodies; the only way
 * to reach them was to mount the hook and drive React. The cases below are the ones that were
 * previously asserted by nothing at all — and several of them encode rules that used to be implicit
 * comments rather than tests.
 */
import { describe, it, expect } from 'vitest';
import { createEmptyProject, type Element, type Project } from '../core/model';
import { createDefaultMotion } from '../core/motion';
import {
  alignElements,
  alignBox,
  alignInto,
  distributeElements,
  reorderElements,
} from './documentLayout';
import {
  addConnectionTo,
  removeConnectionFrom,
  updateConnectionIn,
} from './documentConnections';
import {
  addInstance,
  createComponentFromElements,
  removeComponentFrom,
  renameComponentIn,
} from './documentComponents';
import {
  appendScreen,
  assignScreenField,
  duplicateScreenInto,
  removeScreen,
} from './documentScreens';
import {
  copyElements,
  deleteElements,
  duplicateElements,
  nudgeElements,
  pasteElements,
} from './documentElements';
import { removeCustomPluginFrom, setPluginEnabled, upsertCustomPlugin } from './documentPlugins';

/**
 * A project with two screens and a few elements. Built from the real factory — hand-written literals
 * are a trap here: `createEmptyProject` fills in fields (grid, device, theme) that the operations
 * silently depend on.
 */
function project(): Project {
  const p = createEmptyProject();
  const screen = p.screens[0];
  screen.elements = [
    el('a', 10, 10, 40, 20),
    el('b', 100, 50, 60, 30),
    el('c', 200, 90, 20, 10),
  ];
  return p;
}

function el(id: string, x: number, y: number, w: number, h: number): Element {
  return {
    id,
    type: 'button',
    name: id,
    x,
    y,
    w,
    h,
    actionId: '',
    props: { text: id },
    scaleMode: 'inherit',
    blocks: [],
    animations: createDefaultMotion(),
  };
}

const screenId = (p: Project) => p.screens[0].id;
const byId = (p: Project, id: string) => p.screens[0].elements.find((e) => e.id === id)!;

describe('documentLayout · align', () => {
  it('measures a single selection against the screen, so the button is not a no-op', () => {
    const p = project();
    const box = alignBox(p, [byId(p, 'a')]);
    expect(box).toEqual({ x: 0, y: 0, w: p.device.w, h: p.device.h });
  });

  it('measures a multi-selection against its own bounding box', () => {
    const p = project();
    const box = alignBox(p, [byId(p, 'a'), byId(p, 'c')]);
    expect(box).toMatchObject({ x: 10, y: 10 });
  });

  it.each([
    ['left', { x: 10 }],
    ['top', { y: 10 }],
  ] as const)('%s moves the element to the box edge', (kind, expected) => {
    const target = el('t', 999, 999, 20, 20);
    alignInto(target, { x: 10, y: 10, w: 100, h: 50 }, kind);
    expect(target).toMatchObject(expected);
  });

  it.each([
    ['center', { x: 50 }],
    ['right', { x: 90 }],
  ] as const)('%s centres or right-aligns inside the box', (kind, expected) => {
    const target = el('t', 0, 0, 20, 20);
    alignInto(target, { x: 10, y: 10, w: 100, h: 50 }, kind);
    expect(target).toMatchObject(expected);
  });

  it('aligns a real selection and reports what it touched', () => {
    const p = project();
    const touched = alignElements(p, screenId(p), ['a', 'b'], 'left');
    expect(touched).toHaveLength(2);
    // Both move to the left edge of the selection's bounding box (10), not to zero.
    expect(byId(p, 'a').x).toBe(10);
    expect(byId(p, 'b').x).toBe(10);
  });

  it('ignores ids that no longer exist instead of throwing', () => {
    const p = project();
    expect(alignElements(p, screenId(p), ['gone'], 'left')).toEqual([]);
  });
});

describe('documentLayout · distribute', () => {
  it('needs three elements — two do not define a gap', () => {
    const p = project();
    expect(distributeElements(p, screenId(p), ['a', 'b'], 'horizontal')).toBe(false);
  });

  it('equalises the gaps and keeps the outermost elements in place', () => {
    const p = project();
    const before = { a: byId(p, 'a').x, c: byId(p, 'c').x };
    distributeElements(p, screenId(p), ['a', 'b', 'c'], 'horizontal');
    expect(byId(p, 'a').x).toBe(before.a);
    expect(byId(p, 'c').x).toBe(before.c);
    // gap after a == gap before c, within rounding.
    const gapA = byId(p, 'b').x - (byId(p, 'a').x + byId(p, 'a').w);
    const gapB = byId(p, 'c').x - (byId(p, 'b').x + byId(p, 'b').w);
    expect(Math.abs(gapA - gapB)).toBeLessThanOrEqual(1);
  });

  it('works on the vertical axis', () => {
    const p = project();
    expect(distributeElements(p, screenId(p), ['a', 'b', 'c'], 'vertical')).toBe(true);
    const gapA = byId(p, 'b').y - (byId(p, 'a').y + byId(p, 'a').h);
    const gapB = byId(p, 'c').y - (byId(p, 'b').y + byId(p, 'b').h);
    expect(Math.abs(gapA - gapB)).toBeLessThanOrEqual(1);
  });
});

describe('documentLayout · z-order', () => {
  it('moves an element to the front and to the back', () => {
    const p = project();
    reorderElements(p, screenId(p), 'a', 'front');
    expect(p.screens[0].elements.map((e) => e.id)).toEqual(['b', 'c', 'a']);
    reorderElements(p, screenId(p), 'a', 'back');
    expect(p.screens[0].elements.map((e) => e.id)).toEqual(['a', 'b', 'c']);
  });

  it('clamps at the ends rather than wrapping around', () => {
    const p = project();
    reorderElements(p, screenId(p), 'a', 'backward');
    expect(p.screens[0].elements.map((e) => e.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('documentElements', () => {
  it('deletes the selection', () => {
    const p = project();
    expect(deleteElements(p, screenId(p), ['a', 'b'])).toBe(true);
    expect(p.screens[0].elements.map((e) => e.id)).toEqual(['c']);
  });

  it('does nothing for an empty selection — an empty mutate would still record an undo step', () => {
    const p = project();
    expect(deleteElements(p, screenId(p), [])).toBe(false);
    expect(p.screens[0].elements).toHaveLength(3);
  });

  it('duplicates with a new id and an independent block list', () => {
    const p = project();
    const ids = duplicateElements(p, screenId(p), ['a']);
    expect(ids).toHaveLength(1);
    expect(ids[0]).not.toBe('a');
    const copy = byId(p, ids[0]);
    expect(copy.name).toBe('a Kopie');
    // Offset by two grid cells, so the copy is not hidden under the original.
    expect(copy.x).toBe(10 + p.grid * 2);
    expect(copy.blocks).not.toBe(byId(p, 'a').blocks);
  });

  it('copies the selection without linking it to the clipboard source', () => {
    const p = project();
    const clip = copyElements(p, screenId(p), ['b']);
    byId(p, 'b').name = 'changed after copy';
    expect(clip[0].name).toBe('b');
  });

  it('pastes clipboard contents as new elements', () => {
    const p = project();
    const clip = copyElements(p, screenId(p), ['a']);
    const ids = pasteElements(p, screenId(p), clip);
    expect(ids).toHaveLength(1);
    expect(p.screens[0].elements).toHaveLength(4);
    expect(p.screens[0].elements.filter((e) => e.id === ids[0])).toHaveLength(1);
  });

  it('pasting an empty clipboard is a no-op', () => {
    const p = project();
    expect(pasteElements(p, screenId(p), [])).toEqual([]);
  });

  it('nudges only the selected elements', () => {
    const p = project();
    nudgeElements(p, screenId(p), ['a'], 5, -5);
    expect(byId(p, 'a')).toMatchObject({ x: 15, y: 5 });
    expect(byId(p, 'b')).toMatchObject({ x: 100, y: 50 });
  });
});

describe('documentScreens', () => {
  it('appends an empty screen and returns its id', () => {
    const p = createEmptyProject();
    const id = appendScreen(p, 'Details');
    expect(p.screens.at(-1)?.id).toBe(id);
    expect(p.screens.at(-1)?.name).toBe('Details');
    expect(p.screens.at(-1)?.elements).toEqual([]);
  });

  it('duplicates a screen with fresh element ids', () => {
    const p = project();
    const id = duplicateScreenInto(p, screenId(p))!;
    const copy = p.screens.find((s) => s.id === id)!;
    expect(copy.name).toContain('Kopie');
    expect(copy.elements).toHaveLength(3);
    const originalIds = new Set(p.screens[0].elements.map((e) => e.id));
    for (const e of copy.elements) expect(originalIds.has(e.id)).toBe(false);
  });

  it('refuses to remove the last screen — zero screens is not a renderable state', () => {
    const p = createEmptyProject();
    expect(removeScreen(p, p.screens[0].id)).toBeNull();
    expect(p.screens).toHaveLength(1);
  });

  it('removes a screen and returns a fallback to activate', () => {
    const p = project();
    const second = appendScreen(p, 'Second');
    const fallback = removeScreen(p, second);
    expect(fallback).toBe(p.screens[0].id);
    expect(p.screens.find((s) => s.id === second)).toBeUndefined();
  });

  it('repoints startScreen when the start screen is removed', () => {
    const p = project();
    const second = appendScreen(p, 'Second');
    p.startScreen = second;
    removeScreen(p, second);
    expect(p.screens.some((s) => s.id === p.startScreen)).toBe(true);
  });

  it('assigns a screen field, and ignores a missing screen', () => {
    const p = project();
    assignScreenField(p, screenId(p), 'name', 'Umbenannt');
    expect(p.screens[0].name).toBe('Umbenannt');
    expect(() => assignScreenField(p, 'nope', 'name', 'x')).not.toThrow();
  });
});

describe('documentComponents', () => {
  it('turns a selection into a master plus one instance', () => {
    const p = project();
    const created = createComponentFromElements(p, screenId(p), ['a', 'b'], 'Box')!;
    expect(p.components).toHaveLength(1);
    expect(byId(p, created.instanceId).props.componentId).toBe(created.componentId);
    // The originals are gone, replaced by the instance.
    expect(p.screens[0].elements.map((e) => e.id)).not.toContain('a');
  });

  it('stores master elements relative to the master origin', () => {
    const p = project();
    const created = createComponentFromElements(p, screenId(p), ['a', 'b'], 'Box')!;
    const master = p.components.find((c) => c.id === created.componentId)!;
    // `a` was at 10,10 — the top-left of the bounding box — so it becomes the origin.
    expect(master.elements[0]).toMatchObject({ x: 0, y: 0 });
  });

  it('returns null for a stale selection instead of creating an empty component', () => {
    const p = project();
    expect(createComponentFromElements(p, screenId(p), ['gone'], 'Box')).toBeNull();
    expect(p.components).toHaveLength(0);
  });

  it('adds an instance of an existing master, centred horizontally', () => {
    const p = project();
    const created = createComponentFromElements(p, screenId(p), ['a'], 'Box')!;
    const id = addInstance(p, screenId(p), created.componentId)!;
    const instance = byId(p, id);
    expect(instance.props.componentId).toBe(created.componentId);
    expect(instance.x).toBeGreaterThanOrEqual(0);
    expect(instance.x + instance.w).toBeLessThanOrEqual(p.device.w);
  });

  it('refuses to instantiate a master that does not exist', () => {
    const p = project();
    expect(addInstance(p, screenId(p), 'nope')).toBeNull();
  });

  it('renaming and removing a master leave instances in place', () => {
    const p = project();
    const created = createComponentFromElements(p, screenId(p), ['a'], 'Box')!;
    renameComponentIn(p, created.componentId, 'Umbenannt');
    expect(p.components[0].name).toBe('Umbenannt');
    removeComponentFrom(p, created.componentId);
    expect(p.components).toHaveLength(0);
    // The instance stays and becomes orphaned — validation reports it.
    expect(p.screens[0].elements.some((e) => e.id === created.instanceId)).toBe(true);
  });
});

describe('documentConnections', () => {
  it('allows only one navigation per source — the new one wins', () => {
    const p = project();
    const other = appendScreen(p, 'Other');
    addConnectionTo(p, 'a', 'navigate', { targetScreen: other });
    addConnectionTo(p, 'a', 'navigateAndClear', { targetScreen: other });
    const navs = p.connections.filter((c) => c.from === 'a');
    expect(navs).toHaveLength(1);
    expect(navs[0].action).toBe('navigateAndClear');
  });

  it('allows several element actions but not the same one twice', () => {
    const p = project();
    expect(addConnectionTo(p, 'a', 'show', { targetEl: 'b' })).not.toBeNull();
    expect(addConnectionTo(p, 'a', 'show', { targetEl: 'b' })).toBeNull();
    expect(addConnectionTo(p, 'a', 'show', { targetEl: 'c' })).not.toBeNull();
    expect(p.connections.filter((c) => c.action === 'show')).toHaveLength(2);
  });

  it('switching a navigation to an element action clears the screen target', () => {
    const p = project();
    const other = appendScreen(p, 'Other');
    const id = addConnectionTo(p, 'a', 'navigate', { targetScreen: other })!;
    updateConnectionIn(p, id, { action: 'hide', targetEl: 'b' }, screenId(p));
    const conn = p.connections.find((c) => c.id === id)!;
    expect(conn.targetScreen).toBeUndefined();
    expect(conn.targetEl).toBe('b');
  });

  it('popBackStack carries no target at all', () => {
    const p = project();
    const id = addConnectionTo(p, 'a', 'navigate', { targetScreen: p.screens[0].id })!;
    updateConnectionIn(p, id, { action: 'popBackStack' }, screenId(p));
    const conn = p.connections.find((c) => c.id === id)!;
    expect(conn.targetScreen).toBeUndefined();
    expect(conn.targetEl).toBeUndefined();
  });

  it('repoints a navigation whose target screen was deleted', () => {
    const p = project();
    const other = appendScreen(p, 'Other');
    const id = addConnectionTo(p, 'a', 'navigate', { targetScreen: other })!;
    p.screens = p.screens.filter((s) => s.id !== other);
    updateConnectionIn(p, id, {}, screenId(p));
    const conn = p.connections.find((c) => c.id === id)!;
    expect(p.screens.some((s) => s.id === conn.targetScreen)).toBe(true);
  });

  it('removes a connection', () => {
    const p = project();
    const id = addConnectionTo(p, 'a', 'show', { targetEl: 'b' })!;
    removeConnectionFrom(p, id);
    expect(p.connections).toHaveLength(0);
  });
});

describe('documentPlugins', () => {
  it('enabling twice does not duplicate the id', () => {
    const p = createEmptyProject();
    setPluginEnabled(p, 'coil', true);
    setPluginEnabled(p, 'coil', true);
    expect(p.plugins.enabled.filter((id) => id === 'coil')).toHaveLength(1);
  });

  it('disabling is idempotent', () => {
    const p = createEmptyProject();
    setPluginEnabled(p, 'coil', false);
    expect(p.plugins.enabled).not.toContain('coil');
  });

  it('adding a manifest enables it, and re-adding replaces it', () => {
    const p = createEmptyProject();
    const manifest = { id: 'custom1', name: 'Custom', widgets: [], blocks: [] } as never;
    upsertCustomPlugin(p, manifest);
    upsertCustomPlugin(p, manifest);
    expect(p.plugins.custom).toHaveLength(1);
    expect(p.plugins.enabled).toContain('custom1');
  });

  it('removing a manifest also drops its enabled id', () => {
    const p = createEmptyProject();
    upsertCustomPlugin(p, { id: 'custom1', name: 'Custom', widgets: [], blocks: [] } as never);
    removeCustomPluginFrom(p, 'custom1');
    expect(p.plugins.custom).toHaveLength(0);
    expect(p.plugins.enabled).not.toContain('custom1');
  });
});
