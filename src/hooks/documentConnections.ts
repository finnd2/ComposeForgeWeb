/**
 * Connections (element → element / screen navigation) as project transforms.
 *
 * The rules here are the ones a user notices when they are wrong:
 *
 *   - an element may have **one** navigation target: adding `navigate` replaces any existing
 *     navigation from the same source, so a button cannot end up going to two screens;
 *   - but it may have **many** non-navigation actions, each target at most once — adding a second
 *     "show the same element" is a duplicate, not an addition;
 *   - the target fields are mutually exclusive: a navigation carries `targetScreen`, an element
 *     action carries `targetEl`, and switching an existing connection's kind must clear the other.
 *
 * All of it used to be inline in `useDocument`, where it was untestable without React.
 */
import {
  ensureElementBlocks,
  ensureProjectBlocks,
  findElement,
  findScreen,
  isNavAction,
  uid,
  type ConnAction,
  type Project,
} from '../core/model';

export interface ConnectionTargets {
  targetScreen?: string;
  targetEl?: string;
  param?: string;
}

export type ConnectionChanges = {
  action?: ConnAction;
  targetScreen?: string;
  targetEl?: string;
  param?: string;
};

/**
 * Adds a connection from `source`. Returns the new connection's id, or `null` when the addition was
 * a duplicate and nothing changed.
 */
export function addConnectionTo(
  project: Project,
  source: string,
  action: ConnAction,
  opts: ConnectionTargets = {},
): string | null {
  let connections = project.connections;
  if (isNavAction(action)) {
    // One navigation per element: the new one wins.
    connections = connections.filter((c) => !(c.from === source && isNavAction(c.action)));
  } else if (
    connections.some((c) => c.from === source && c.action === action && c.targetEl === opts.targetEl)
  ) {
    return null;
  }

  const id = uid('c');
  project.connections = [
    ...connections,
    {
      id,
      from: source,
      action,
      ...(action !== 'popBackStack' && opts.targetScreen ? { targetScreen: opts.targetScreen } : {}),
      ...(!isNavAction(action) && opts.targetEl ? { targetEl: opts.targetEl } : {}),
      ...(opts.param !== undefined ? { param: opts.param } : {}),
    },
  ];
  const el = findElement(project, source);
  if (el) ensureElementBlocks(project, el);
  return id;
}

/**
 * Applies a change to an existing connection and re-establishes the target invariants.
 *
 * `activeScreenId` matters here: when a navigation has no valid target (or its target was deleted),
 * it is repointed at *another* screen rather than left dangling, because a navigation with an empty
 * target is a validation error the user cannot act on.
 */
export function updateConnectionIn(
  project: Project,
  connId: string,
  changes: ConnectionChanges,
  activeScreenId: string,
): void {
  const conn = project.connections.find((c) => c.id === connId);
  if (!conn) return;
  Object.assign(conn, changes);
  if (conn.action === 'popBackStack') {
    delete conn.targetEl;
    delete conn.targetScreen;
  } else if (isNavAction(conn.action)) {
    delete conn.targetEl;
    if (!conn.targetScreen || !findScreen(project, conn.targetScreen)) {
      const other =
        project.screens.find((s) => s.id !== activeScreenId) ?? project.screens[0];
      if (other) conn.targetScreen = other.id;
    }
  } else {
    delete conn.targetScreen;
  }
  ensureProjectBlocks(project);
}

export function removeConnectionFrom(project: Project, connId: string): void {
  project.connections = project.connections.filter((c) => c.id !== connId);
  ensureProjectBlocks(project);
}
