// @vitest-environment node
/**
 * Block parity: every block the exporter knows must also be understood by the preview interpreter.
 *
 * The failure this is written for: `show`, `hide`, `toggle` and `dispatch` emitted Kotlin but had no
 * preview branch, so a designed interaction did nothing in the studio and worked in the app. Nothing
 * failed, because the exporter and the preview each had their own list of block types.
 *
 * Two kinds of assertion here:
 *   1. **Census** — the catalog's type list and the interpreter's switch agree, so adding a block
 *      without preview behaviour turns this red (it is the P1.0 "registration points" idea applied
 *      to behaviour).
 *   2. **Traces** — the same scripted scenario produces the state transitions the *generated app*
 *      would produce, asserted as data. These are the golden state traces P1.5 called for, in
 *      interpreter-only form.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { BLOCK_DEFS } from './blocks/catalog';
import { compileConditionToKotlin, isConditionVisible } from './visibility';
import {
  applyNav,
  isElementActionable,
  runTransition,
  type RuntimeMap,
  type SharedState,
  type TransitionInput,
} from './previewExecutor';
import { createInitialSharedStateMap } from './previewRuntime';
import { createDefaultTheme } from './theme';
import { createDefaultMotion } from './motion';
import type { Element, Project } from './model';
import { createBlock, ensureElementBlocks } from './model';
import { validateProject } from './validate';
import { exportKotlinCompose } from './kotlinExporter';

const ROOT = path.resolve(__dirname, '../..');

/** Reads the types the interpreter handles straight from the source, so the census cannot go stale. */
function interpreterTypes(): Set<string> {
  const src = fs.readFileSync(path.join(ROOT, 'src/core/previewExecutor.ts'), 'utf8');
  const out = new Set<string>();
  // Grouped labels (`case 'a':` / `case 'b': {`) share one body; both must count, otherwise the
  // census reports a block as missing while it is handled two lines below.
  for (const m of src.matchAll(/case '([a-zA-Z_]+)':?/g)) out.add(m[1]);
  return out;
}

function baseProject(): Project {
  return {
    version: 4,
    name: 'Parity',
    packageName: 'com.example.parity',
    device: { w: 360, h: 720 },
    grid: 8,
    startScreen: 'scr_a',
    theme: createDefaultTheme(),
    screens: [
      {
        id: 'scr_a',
        name: 'A',
        bg: '#FFFFFF',
        elements: [],
      } as Project['screens'][number],
      {
        id: 'scr_b',
        name: 'B',
        bg: '#FFFFFF',
        elements: [],
      } as Project['screens'][number],
    ],
    connections: [],
    sharedState: [
      { id: 'sv_count', name: 'count', type: 'Int', initial: '0', persisted: false },
      { id: 'sv_open', name: 'isOpen', type: 'Boolean', initial: 'false', persisted: false },
      { id: 'sv_label', name: 'label', type: 'String', initial: '"start"', persisted: false },
    ],
    components: [],
    plugins: { enabled: [], custom: [] },
  } as Project;
}

function element(id: string, type = 'button', props: Record<string, unknown> = {}): Element {
  return {
    id,
    type,
    name: id,
    x: 0,
    y: 0,
    w: 100,
    h: 40,
    actionId: '',
    props: { text: '', bg: '#fff', fg: '#000', radius: 8, fontSize: 14, hidden: false, ...props },
    scaleMode: 'inherit',
    blocks: [],
    animations: createDefaultMotion(),
  } as Element;
}

function block(type: string, params: Record<string, string> = {}) {
  // Start from the catalog defaults so the fixture is a *valid* block, the way the inspector makes it.
  const def = BLOCK_DEFS.find((d) => d.type === type);
  return createBlock(type, { id: `blk_${type}`, params: { ...(def?.defaults ?? {}), ...params } });
}

function input(project: Project, el: Element, blocks: Element['blocks']): TransitionInput {
  return {
    project,
    element: el,
    blocks,
    runConnections: true,
    runtime: {},
    shared: createInitialSharedStateMap(project.sharedState),
    backStack: [project.startScreen],
    textOf: (e, rt) => (rt[e.id]?.text !== undefined ? String(rt[e.id].text) : e.props.text),
    checkedOf: (e, rt) =>
      rt[e.id]?.checked !== undefined ? Boolean(rt[e.id].checked) : Boolean(e.props.checked),
    isActionable: (e) => isElementActionable(project, e),
  };
}

describe('block census: the interpreter knows every block the exporter emits', () => {
  it('has a preview path for every block type in the catalog', () => {
    const known = interpreterTypes();
    const missing = BLOCK_DEFS.map((d) => d.type).filter((t) => !known.has(t));
    expect(missing, `blocks without preview behaviour: ${missing.join(', ')}`).toEqual([]);
  });

  it('has no preview branch for a block type the catalog does not declare', () => {
    const declared = new Set(BLOCK_DEFS.map((d) => d.type));
    // `case` groups inside applyBlock/applyConnections only ever name catalog types; anything else
    // is dead code that makes the census look healthier than it is.
    const extras = [...interpreterTypes()].filter((t) => !declared.has(t));
    expect(extras, `preview handles undeclared blocks: ${extras.join(', ')}`).toEqual([]);
  });
});

describe('state traces: the generated app and the preview perform the same transitions', () => {
  it('set_state writes the literal into AppState', () => {
    const project = baseProject();
    const el = element('btn');
    const out = runTransition(input(project, el, [block('set_state', { name: 'label', value: '"neu"' })]));
    expect(out.shared.label).toBe('neu');
    expect(out.sharedChanged).toBe(true);
  });

  it('mutate_state increments, toggles and clears by type', () => {
    const project = baseProject();
    const el = element('btn');
    const inc = runTransition(input(project, el, [block('mutate_state', { name: 'count', op: 'increment' })]));
    expect(inc.shared.count).toBe(1);

    const toggle = runTransition(
      input(project, el, [block('mutate_state', { name: 'isOpen', op: 'toggle' })]),
    );
    expect(toggle.shared.isOpen).toBe(true);

    const clear = runTransition(input(project, el, [block('mutate_state', { name: 'label', op: 'clear' })]));
    expect(clear.shared.label).toBe('');
  });

  it('skips a state write for an undeclared variable instead of inventing one', () => {
    // The exporter emits nothing here (`kIdent('')` guard). The preview must not create `ghost`.
    const project = baseProject();
    const out = runTransition(
      input(project, element('btn'), [block('set_state', { name: 'ghost', value: '1' })]),
    );
    expect(out.shared.ghost).toBeUndefined();
    expect(out.messages.join('\n')).toContain('nicht deklariert');
  });

  it('hide then show leaves the element visible, matching toggle semantics', () => {
    const project = baseProject();
    const target = element('card', 'card');
    project.screens[0].elements = [target];
    const source = element('btn');

    const hidden = runTransition(input(project, source, [block('hide', { targetEl: 'card' })]));
    expect(hidden.runtime.card.hidden).toBe(true);

    const shown = runTransition(input(project, source, [block('show', { targetEl: 'card' })]));
    expect(shown.runtime.card.hidden).toBe(false);

    // toggle flips the *current* value. The exporter initialises `visible_<id>` to `!hidden`, and
    // its Kotlin is `visible_x = !visible_x`, so an initially visible element becomes hidden.
    const toggled = runTransition(input(project, source, [block('toggle', { targetEl: 'card' })]));
    expect(toggled.runtime.card.hidden).toBe(true);

    // …and an explicitly hidden element becomes visible again.
    const hiddenFirst: RuntimeMap = { card: { hidden: true } };
    const flip = { ...input(project, source, [block('toggle', { targetEl: 'card' })]), runtime: hiddenFirst };
    expect(runTransition(flip).runtime.card.hidden).toBe(false);
  });

  it('setText writes into the target element text', () => {
    const project = baseProject();
    project.screens[0].elements = [element('lbl', 'text', { text: 'alt' })];
    const out = runTransition(
      input(project, element('btn'), [block('setText', { targetEl: 'lbl', text: 'neu' })]),
    );
    expect(out.runtime.lbl.text).toBe('neu');
  });

  it('validate_input stops the sequence on failure and continues on success', () => {
    const project = baseProject();
    project.screens[0].elements = [element('email', 'textfield', { text: '' })];
    const src = element('btn');

    const failed = runTransition(
      input(project, src, [
        block('validate_input', { targetEl: 'email', rule: 'required' }),
        block('set_state', { name: 'label', value: '"erreicht"' }),
      ]),
    );
    // The block after a failed validation must NOT run — the exported Kotlin returns early too.
    expect(failed.shared.label).toBe('start');
    expect(failed.sideEffects.some((e) => e.kind === 'validation-failed')).toBe(true);

    project.screens[0].elements = [element('email', 'textfield', { text: 'a@b.de' })];
    const passed = runTransition(
      input(project, src, [
        block('validate_input', { targetEl: 'email', rule: 'email' }),
        block('set_state', { name: 'label', value: '"erreicht"' }),
      ]),
    );
    expect(passed.shared.label).toBe('erreicht');
  });

  it('show_dialog suspends the rest of the sequence until confirmed', () => {
    const project = baseProject();
    const out = runTransition(
      input(project, element('btn'), [
        block('show_dialog', { title: 'Sicher?' }),
        block('set_state', { name: 'label', value: '"danach"' }),
      ]),
    );
    const dialog = out.sideEffects.find((e) => e.kind === 'dialog');
    expect(dialog, 'dialog effect missing').toBeDefined();
    expect(out.shared.label).toBe('start'); // not yet
    if (dialog?.kind === 'dialog') expect(dialog.remaining).toHaveLength(1);
  });

  it('navigate updates the stack exactly once and does not duplicate the current screen', () => {
    const project = baseProject();
    const out = runTransition(
      input(project, element('btn'), [block('navigate', { targetScreen: 'scr_b' })]),
    );
    expect(out.nav).toEqual({ mode: 'navigate', targetId: 'scr_b' });
    expect(applyNav(['scr_a'], out.nav!)).toEqual(['scr_a', 'scr_b']);
    expect(applyNav(['scr_a', 'scr_b'], out.nav!)).toEqual(['scr_a', 'scr_b']);

    const clear = runTransition(
      input(project, element('btn'), [block('navigateAndClear', { targetScreen: 'scr_b' })]),
    );
    expect(applyNav(['scr_a', 'scr_b', 'scr_a'], clear.nav!)).toEqual(['scr_b']);
  });

  it('a connection toggles a target element, using the same helper as the toggle block', () => {
    const project = baseProject();
    project.screens[0].elements = [element('card', 'card')];
    project.connections = [
      { id: 'c1', from: 'btn', action: 'hide', targetEl: 'card' } as Project['connections'][number],
    ];
    const out = runTransition(input(project, element('btn'), []));
    expect(out.runtime.card.hidden).toBe(true);
    expect(out.messages.join(' ')).toContain('hide(card)');
  });

  it('resolves a block target through its connection, like the emitter does', () => {
    const project = baseProject();
    project.screens[0].elements = [element('card', 'card')];
    project.connections = [
      { id: 'c1', from: 'btn', action: 'hide', targetEl: 'card' } as Project['connections'][number],
    ];
    // Block says nothing, connection says `card` — the connection must win.
    const out = runTransition(input(project, element('btn'), [block('hide', { connectionId: 'c1' })]));
    expect(out.runtime.card.hidden).toBe(true);
  });
});

describe('mutate_state · toggle is only valid for Boolean', () => {
  it('is an error in validation, not a silent coercion', () => {
    const project = baseProject();
    const el = element('btn');
    el.blocks = [block('mutate_state', { name: 'count', op: 'toggle' })];
    project.screens[0].elements = [el];
    const issues = validateProject(project);
    const issue = issues.find((i) => i.code === 'block-op-type-mismatch');
    expect(issue, `issues: ${issues.map((i) => i.code).join(', ')}`).toBeDefined();
    expect(issue!.severity).toBe('error');
    expect(issue!.message).toContain('Boolean');
  });

  it('is accepted for a Boolean state variable', () => {
    const project = baseProject();
    const el = element('btn');
    el.blocks = [block('mutate_state', { name: 'isOpen', op: 'toggle' })];
    project.screens[0].elements = [el];
    expect(validateProject(project).some((i) => i.code === 'block-op-type-mismatch')).toBe(false);
  });

  it('emits nothing for the invalid combination, so no broken Kotlin can escape', () => {
    const project = baseProject();
    const el = element('btn');
    el.blocks = [block('mutate_state', { name: 'count', op: 'toggle', targetEl: '' })];
    project.screens[0].elements = [el];
    ensureElementBlocks(project, el);
    const kotlin = exportKotlinCompose(project, {})
      .filter((f) => !f.binaryBase64)
      .map((f) => f.code)
      .join('\n');
    expect(kotlin).not.toContain('!appState.count');
  });
});

describe('the trace format is assertable as data', () => {
  it('a scripted scenario yields a deterministic state sequence', () => {
    const project = baseProject();
    project.screens[0].elements = [element('card', 'card'), element('email', 'textfield', { text: '' })];
    const src = element('btn');

    // Type into the field, then run a sequence that touches every state kind.
    const session = (shared: SharedState) => ({
      ...shared,
      email: 'a@b.de',
    });

    const start = session(createInitialSharedStateMap(project.sharedState));
    const step1 = runTransition({
      ...input(project, src, [
        block('set_state', { name: 'label', value: '"eingeloggt"' }),
        block('mutate_state', { name: 'count', op: 'increment' }),
        block('mutate_state', { name: 'count', op: 'increment' }),
        block('toggle', { targetEl: 'card' }),
      ]),
      shared: start,
    });

    expect(step1.shared).toEqual({ count: 2, isOpen: false, label: 'eingeloggt', email: 'a@b.de' });
    // toggle on a visible card hides it (the exporter's `visible_x = !visible_x`, starting true).
    expect(step1.runtime.card.hidden).toBe(true);

    // Toggle on an Int is refused by *both* sides (it would be `!Int` in Kotlin), and the trace says
    // so instead of silently coercing the number to a Boolean.
    const step2 = runTransition({
      ...input(project, src, [block('mutate_state', { name: 'count', op: 'toggle' })]),
      shared: step1.shared,
      runtime: step1.runtime,
    });
    expect(step2.shared.count).toBe(2);
    expect(step2.messages.join(' ')).toContain('Toggle nur für Boolean');
  });
});

describe('visibility: the interpreter and the compiled Kotlin agree on what is shown', () => {
  it('a visibleWhen condition hides an element exactly when the Kotlin would', () => {
    const project = baseProject();
    const shared = { count: 3, isOpen: false, label: 'start' } as SharedState;
    const expr = 'count >= 2 && !isOpen';
    expect(isConditionVisible(expr, shared)).toBe(true);
    // The Kotlin the exporter writes for the same expression:
    expect(compileConditionToKotlin(expr)).toBe('appState.count >= 2 && !appState.isOpen');
  });

  it('an element is actionable only when something would happen', () => {
    const project = baseProject();
    const quiet = element('q', 'text');
    ensureElementBlocks(project, quiet);
    expect(isElementActionable(project, quiet)).toBe(false);

    const withTap = element('t', 'button');
    withTap.animations = { tap: { preset: 'bounce', durationMs: 180 } } as Element['animations'];
    ensureElementBlocks(project, withTap);
    expect(isElementActionable(project, withTap)).toBe(true);
  });
});
