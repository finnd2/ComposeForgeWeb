/**
 * The interactive-preview interpreter.
 *
 * Historically this lived inside `PreviewModal.tsx` as a 200-line closure that walked blocks with an
 * `if/else if` ladder. That made block behaviour **duplicated**: a block had a Kotlin `emit` in
 * `blocks/catalog.ts` and, separately, a branch in the modal — or, for five blocks, no branch at all.
 * `show`, `hide`, `toggle` and `dispatch` therefore did nothing in the preview while working in the
 * exported app, and nothing could notice.
 *
 * This module is the single place a block's *runtime effect* is defined. The modal keeps only the
 * React plumbing: it hands over the state, receives the next state plus a description of what
 * happened, and applies navigation / dialogs / HTTP itself.
 *
 * Determinism is the point: no React, no DOM, no `fetch`, no timers. Every effect that needs the
 * outside world comes back as a descriptor (`http`, `dialog`, `validation-failed`), so tests can
 * assert the whole state transition without a browser — and `block.parity.test.ts` compares each
 * block's interpreter path against the Kotlin it emits.
 */
import type { Block, Element, Project } from './model';
import { kIdent } from './widgets/shared';
import {
  applyStateMutation,
  evaluateInputValidation,
  evaluateStateAssignment,
  formatRuntimeValueForDisplay,
  interpolateAppStateText,
  type RuntimePrimitive,
  type StateMutationOp,
  type ValidationRule,
} from './previewRuntime';

export interface RuntimeState {
  hidden?: boolean;
  text?: string;
  checked?: boolean;
  value?: number;
}

export type SharedState = Record<string, RuntimePrimitive>;
export type RuntimeMap = Record<string, RuntimeState>;

export interface NavEffect {
  mode: 'navigate' | 'popBackStack' | 'navigateAndClear';
  targetId?: string;
}

/** Something the host must do after the pure transition (it needs React state or a network). */
export type PreviewSideEffect =
  | {
      kind: 'dialog';
      title: string;
      message: string;
      confirmLabel: string;
      cancelLabel: string;
      /** Blocks that run if the user confirms. */
      remaining: Block[];
    }
  | { kind: 'http'; url: string; targetKey: string; fallback: string }
  | { kind: 'validation-failed'; message: string; shakeElementId: string }
  | { kind: 'snackbar'; message: string; isError: boolean };

export interface TransitionResult {
  runtime: RuntimeMap;
  shared: SharedState;
  /** Log lines, in the order they happened. */
  messages: string[];
  nav: NavEffect | null;
  sideEffects: PreviewSideEffect[];
  /** `false` when a `set_state`/`mutate_state` block wrote nothing (no such state declared). */
  sharedChanged: boolean;
  runtimeChanged: boolean;
}

export interface TransitionInput {
  project: Project;
  /** Element that fired. */
  element: Element;
  /** Blocks to run, in order. `[]` for a bare connection. */
  blocks: Block[];
  /** `false` while re-running the tail of a dialog confirm (connections must not fire twice). */
  runConnections: boolean;
  runtime: RuntimeMap;
  shared: SharedState;
  /** Current back stack, used only to describe `popBackStack` in the log. */
  backStack: string[];
  /** Element text/value resolution, injected so this module stays a pure function of its inputs. */
  textOf: (el: Element, runtime: RuntimeMap) => string;
  checkedOf: (el: Element, runtime: RuntimeMap) => boolean;
  isActionable: (el: Element) => boolean;
}

function findScreenOf(project: Project, id: string) {
  return project.screens.find((s) => s.id === id);
}

function findElementOf(project: Project, id: string) {
  for (const screen of project.screens) {
    const el = screen.elements.find((e) => e.id === id);
    if (el) return el;
  }
  return undefined;
}

/** The `visible` flag read by `show`/`hide`/`toggle`, mirroring the exporter's `visible_<id>`. */
function visibilityOf(el: Element, runtime: RuntimeMap): boolean {
  const manual = runtime[el.id]?.hidden;
  return manual !== undefined ? !Boolean(manual) : !Boolean(el.props.hidden);
}

/** Shared implementation for the three visibility blocks and the three visibility connections. */
function applyVisibility(
  action: 'show' | 'hide' | 'toggle' | 'setText',
  target: Element,
  runtime: RuntimeMap,
  param: string,
): void {
  const st: RuntimeState = { ...(runtime[target.id] ?? {}) };
  if (action === 'show') st.hidden = false;
  else if (action === 'hide') st.hidden = true;
  else if (action === 'toggle') st.hidden = visibilityOf(target, runtime);
  else st.text = param;
  runtime[target.id] = st;
}

/**
 * Resolves a block's target: the bound connection wins over the raw param, exactly like the
 * emitter (`resolveConnection` in `blocks/catalog.ts`). Keeping the precedence here means a block
 * wired to a connection previews against the same element the Kotlin writes to.
 */
function resolveTarget(
  block: Block,
  project: Project,
  key: 'targetEl' | 'targetScreen',
): string {
  const connectionId = block.params.connectionId;
  if (connectionId) {
    const conn = project.connections.find((c) => c.id === connectionId);
    if (conn) return (key === 'targetEl' ? conn.targetEl : conn.targetScreen) ?? '';
  }
  return block.params[key] ?? '';
}

/**
 * Applies one block. Returns `false` when the block ends the sequence (validation failure or a
 * dialog awaiting the user), which is why this is not a `for` loop with side effects inside.
 */
function applyBlock(
  block: Block,
  input: TransitionInput,
  out: TransitionResult,
): boolean {
  const { project } = input;
  const shared = out.shared;
  const runtime = out.runtime;

  switch (block.type) {
    case 'widget':
      // Marker block: the composable itself, not behaviour.
      return true;

    case 'dispatch': {
      const action = block.params.actionId || input.element.actionId;
      if (action) out.messages.push(`actions.dispatch("${action}")`);
      return true;
    }

    case 'validate_input': {
      const targetId = resolveTarget(block, project, 'targetEl');
      const target = findElementOf(project, targetId);
      const raw = target ? input.textOf(target, runtime) : '';
      const rule = (block.params.rule || 'required') as ValidationRule;
      const result = evaluateInputValidation(raw, rule);
      if (result.valid) {
        out.messages.push(`validate_input(${target?.name ?? '?'}): OK`);
        return true;
      }
      const message = block.params.errorMessage || result.defaultMessage;
      out.messages.push(`validate_input(${target?.name ?? '?'}): FEHLER – ${message}`);
      out.sideEffects.push({
        kind: 'validation-failed',
        message,
        shakeElementId: input.element.id,
      });
      return false;
    }

    case 'show_dialog': {
      const title = interpolateAppStateText(block.params.title || 'Bestätigen', shared);
      const message = interpolateAppStateText(
        block.params.message || 'Möchtest du fortfahren?',
        shared,
      );
      out.messages.push(`AlertDialog("${title}")`);
      out.sideEffects.push({
        kind: 'dialog',
        title,
        message,
        confirmLabel: block.params.confirmLabel || 'OK',
        cancelLabel: block.params.cancelLabel || 'Abbrechen',
        remaining: [],
      });
      return false;
    }

    case 'log':
      out.messages.push(
        `Log.d("${interpolateAppStateText(block.params.message ?? input.element.name, shared)}")`,
      );
      return true;

    case 'toast': {
      const text = interpolateAppStateText(block.params.message ?? input.element.name, shared);
      out.messages.push(`Toast("${text}")`);
      out.sideEffects.push({ kind: 'snackbar', message: text, isError: false });
      return true;
    }

    case 'show_snackbar': {
      const text = interpolateAppStateText(block.params.message ?? 'Gespeichert', shared);
      out.messages.push(`Snackbar("${text}")`);
      out.sideEffects.push({ kind: 'snackbar', message: text, isError: false });
      return true;
    }

    case 'set_state': {
      const rawName = (block.params.name ?? '').trim();
      if (!rawName) return true;
      const key = kIdent(rawName);
      const decl = project.sharedState.find((sv) => kIdent(sv.name) === key);
      if (!decl) {
        // The exporter emits nothing for an undeclared state (`kIdent('')` guard), so the preview
        // must not invent one either — that mismatch is how "preview works, app doesn't" starts.
        out.messages.push(`appState.${key}: nicht deklariert – übersprungen`);
        return true;
      }
      const value = evaluateStateAssignment(decl.type, block.params.value ?? '', shared);
      shared[key] = value;
      out.sharedChanged = true;
      out.messages.push(`appState.${key} = ${formatRuntimeValueForDisplay(value)}`);
      return true;
    }

    case 'mutate_state': {
      const rawName = (block.params.name ?? '').trim();
      if (!rawName) return true;
      const key = kIdent(rawName);
      const decl = project.sharedState.find((sv) => kIdent(sv.name) === key);
      if (!decl) {
        out.messages.push(`appState.${key}: nicht deklariert – übersprungen`);
        return true;
      }
      const op = (block.params.op || 'increment') as StateMutationOp;
      if (op === 'toggle' && decl.type !== 'Boolean') {
        // Same rule as the emitter: no coercion, no fake toggle. Validation reports it as an error.
        out.messages.push(`appState.${key}: Toggle nur für Boolean (${decl.type}) – übersprungen`);
        return true;
      }
      const next = applyStateMutation(shared[key], decl.type, op, block.params.amount ?? '1');
      shared[key] = next;
      out.sharedChanged = true;
      out.messages.push(`appState.${key} → ${formatRuntimeValueForDisplay(next)}`);
      return true;
    }

    case 'http_get': {
      const url = (block.params.url || '').trim();
      const targetKey = block.params.targetState ? kIdent(block.params.targetState) : '';
      out.messages.push(`HTTP GET ${url || '(leer)'}`);
      if (url && targetKey) {
        out.sideEffects.push({
          kind: 'http',
          url,
          targetKey,
          fallback: block.params.fallback || 'Offline',
        });
      }
      return true;
    }

    case 'navigate':
    case 'popBackStack':
    case 'navigateAndClear': {
      if (block.type === 'popBackStack') {
        const prevId = input.backStack.length > 1 ? input.backStack[input.backStack.length - 2] : null;
        const prevName = prevId ? findScreenOf(project, prevId)?.name : null;
        out.messages.push(
          prevName ? `onNavigateBack() → "${prevName}"` : 'onNavigateBack() (Start-Screen erreicht)',
        );
        out.nav = { mode: 'popBackStack' };
        return true;
      }
      const targetId = resolveTarget(block, project, 'targetScreen');
      const target = targetId ? findScreenOf(project, targetId) : undefined;
      if (!target) return true;
      if (block.type === 'navigate') {
        out.messages.push(`onNavigate("${target.name}")`);
        out.nav = { mode: 'navigate', targetId: target.id };
      } else {
        out.messages.push(`onNavigateAndClear("${target.name}") [Back-Stack geleert]`);
        out.nav = { mode: 'navigateAndClear', targetId: target.id };
      }
      return true;
    }

    case 'show':
    case 'hide':
    case 'toggle':
    case 'setText': {
      const targetId = resolveTarget(block, project, 'targetEl');
      const target = targetId ? findElementOf(project, targetId) : undefined;
      if (!target) return true;
      const param = block.type === 'setText' ? (block.params.text ?? '') : '';
      applyVisibility(block.type, target, runtime, param);
      out.runtimeChanged = true;
      out.messages.push(
        block.type === 'setText'
          ? `setText(${target.name}, "${param}")`
          : `${block.type}(${target.name})`,
      );
      return true;
    }

    default:
      // A block type the interpreter does not know is a *parity bug*, not a no-op: the exporter
      // declares the type and emits Kotlin for it. Surfacing it in the log is the cheapest way to
      // make that visible to whoever added the block.
      out.messages.push(`Block "${block.type}": keine Vorschau-Implementierung`);
      return true;
  }
}

/** Applies the connections of one element (navigate / visibility / setText). */
function applyConnections(input: TransitionInput, out: TransitionResult): void {
  const { project, element } = input;
  for (const conn of project.connections.filter((c) => c.from === element.id)) {
    if (conn.action === 'navigate' || conn.action === 'navigateAndClear') {
      const target = findScreenOf(project, conn.targetScreen || '');
      if (!target) continue;
      if (conn.action === 'navigate') {
        out.messages.push(`onNavigate("${target.name}")`);
        out.nav = { mode: 'navigate', targetId: target.id };
      } else {
        out.messages.push(`onNavigateAndClear("${target.name}") [Back-Stack geleert]`);
        out.nav = { mode: 'navigateAndClear', targetId: target.id };
      }
      continue;
    }
    if (conn.action === 'popBackStack') {
      const prevId = input.backStack.length > 1 ? input.backStack[input.backStack.length - 2] : null;
      const prevName = prevId ? findScreenOf(project, prevId)?.name : null;
      out.messages.push(
        prevName ? `onNavigateBack() → "${prevName}"` : 'onNavigateBack() (Start-Screen erreicht)',
      );
      out.nav = { mode: 'popBackStack' };
      continue;
    }
    const target = findElementOf(project, conn.targetEl || '');
    if (!target) continue;
    applyVisibility(conn.action, target, out.runtime, conn.param ?? '');
    out.runtimeChanged = true;
    out.messages.push(
      conn.action === 'setText'
        ? `setText(${target.name}, "${conn.param ?? ''}")`
        : `${conn.action}(${target.name})`,
    );
  }
}

/**
 * Runs an element's logic and returns the next state. Pure: the same inputs always give the same
 * output, which is what makes the parity test able to assert state traces.
 */
export function runTransition(input: TransitionInput): TransitionResult {
  const result: TransitionResult = {
    runtime: { ...input.runtime },
    shared: { ...input.shared },
    messages: [],
    nav: null,
    sideEffects: [],
    sharedChanged: false,
    runtimeChanged: false,
  };

  if (input.runConnections && input.element.actionId) {
    result.messages.push(`actions.dispatch("${input.element.actionId}")`);
  }

  let index = 0;
  for (; index < input.blocks.length; index += 1) {
    const continued = applyBlock(input.blocks[index], input, result);
    if (!continued) {
      // A dialog keeps the tail so confirming can run it; validation ends the sequence outright.
      const dialog = result.sideEffects.find((e) => e.kind === 'dialog');
      if (dialog && dialog.kind === 'dialog') dialog.remaining = input.blocks.slice(index + 1);
      break;
    }
  }

  if (input.runConnections) {
    applyConnections(input, result);

    // Toggle-style widgets flip their own state on tap; the exported app does the same via the
    // widget's `onCheckedChange`/`onValueChange`.
    if (
      input.element.type === 'switch' ||
      input.element.type === 'checkbox' ||
      input.element.type === 'chip'
    ) {
      const st: RuntimeState = { ...(result.runtime[input.element.id] ?? {}) };
      st.checked = !input.checkedOf(input.element, result.runtime);
      result.runtime[input.element.id] = st;
      result.runtimeChanged = true;
      result.messages.push(`${input.element.name}: ${st.checked ? 'aktiv' : 'inaktiv'}`);
    }
  }

  return result;
}

/**
 * Whether tapping an element can do anything. Used by the preview to decide between "run logic" and
 * "do nothing", and by the canvas to show a tap affordance.
 */
export function isElementActionable(project: Project, el: Element): boolean {
  return Boolean(
    el.actionId ||
      el.type === 'switch' ||
      el.type === 'checkbox' ||
      el.type === 'chip' ||
      el.type === 'bottombar' ||
      el.type === 'radiogroup' ||
      el.animations?.tap.preset !== 'none' ||
      project.connections.some((c) => c.from === el.id) ||
      el.blocks.some((b) => b.enabled && !b.auto && b.type !== 'widget'),
  );
}

/** Applies a back-stack change, shared by the preview and its tests. */
export function applyNav(stack: string[], nav: NavEffect): string[] {
  if (nav.mode === 'popBackStack') return stack.length > 1 ? stack.slice(0, -1) : stack;
  if (nav.mode === 'navigateAndClear') return nav.targetId ? [nav.targetId] : stack;
  if (!nav.targetId) return stack;
  if (stack[stack.length - 1] === nav.targetId) return stack;
  return [...stack, nav.targetId];
}
