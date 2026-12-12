/**
 * Component templates (masters) and their instances, as project transforms.
 *
 * A component is a saved group of elements that instances point at by id; editing the master changes
 * every instance. The logic was inside `useDocument`'s callbacks, entangled with `setSelection` and
 * `notify` — neither of which is a fact about the model. What is left here is the model part, which
 * `documentComponents.test.ts` exercises without a React root.
 */
import { BASE_PROPS, findScreen, uid, type Element, type Project } from '../core/model';
import { createDefaultMotion } from '../core/motion';

/** Types whose text/media a single instance may override. Kept here so the library is consistent. */
const OVERRIDABLE_TYPES = new Set(['text', 'button', 'image']);

/** An empty component instance, positioned and sized by the caller. */
export function createInstanceElement(
  componentId: string,
  name: string,
  geometry: { x: number; y: number; w: number; h: number },
): Element {
  return {
    id: uid('component'),
    type: 'component',
    name,
    ...geometry,
    actionId: '',
    props: { ...BASE_PROPS, componentId },
    scaleMode: 'inherit',
    blocks: [],
    animations: createDefaultMotion(),
  };
}

export interface CreateComponentResult {
  /** The new master's id. */
  componentId: string;
  /** The instance that replaced the selection. */
  instanceId: string;
}

/**
 * Turns the given elements of a screen into a component, replacing them with one instance.
 *
 * Returns `null` when nothing matched — the caller had a selection from a ref, and the selection can
 * be stale after an undo.
 */
export function createComponentFromElements(
  project: Project,
  screenId: string,
  selectedIds: string[],
  name: string,
): CreateComponentResult | null {
  const screen = findScreen(project, screenId) ?? project.screens[0];
  const selected = new Set(selectedIds);
  const picked = screen.elements.filter((e) => selected.has(e.id));
  if (picked.length === 0) return null;

  const minX = Math.min(...picked.map((e) => e.x));
  const minY = Math.min(...picked.map((e) => e.y));
  const maxX = Math.max(...picked.map((e) => e.x + e.w));
  const maxY = Math.max(...picked.map((e) => e.y + e.h));
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const label = name.trim() || 'Komponente';

  const componentId = uid('cmp');
  project.components.push({
    id: componentId,
    name: label,
    w,
    h,
    // Overridable = the elements that carry text or media; those are the only per-instance edits.
    overridable: picked.filter((e) => OVERRIDABLE_TYPES.has(e.type)).map((e) => e.id),
    // Stored relative to the component's own origin, so an instance can sit anywhere.
    elements: picked.map((e) => ({
      ...(JSON.parse(JSON.stringify(e)) as Element),
      x: e.x - minX,
      y: e.y - minY,
    })),
  });

  const instance = createInstanceElement(componentId, label, { x: minX, y: minY, w, h });
  screen.elements = screen.elements.filter((e) => !selected.has(e.id));
  screen.elements.push(instance);

  return { componentId, instanceId: instance.id };
}

/** Places an instance of an existing component, centred on the active screen. Returns its id. */
export function addInstance(
  project: Project,
  screenId: string,
  componentId: string,
): string | null {
  const def = project.components.find((c) => c.id === componentId);
  if (!def) return null;
  const screen = findScreen(project, screenId) ?? project.screens[0];
  const grid = project.grid;
  const instance = createInstanceElement(componentId, def.name, {
    x: Math.round((project.device.w - def.w) / 2 / grid) * grid,
    y: 24,
    w: def.w,
    h: def.h,
  });
  screen.elements.push(instance);
  return instance.id;
}

export function renameComponentIn(project: Project, componentId: string, name: string): void {
  const def = project.components.find((c) => c.id === componentId);
  if (def) def.name = name;
}

/**
 * Deletes a master. Instances stay on their screens and become orphaned — validation reports them,
 * which is better than silently deleting the user's elements.
 */
export function removeComponentFrom(project: Project, componentId: string): void {
  project.components = project.components.filter((c) => c.id !== componentId);
}
