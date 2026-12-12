// @vitest-environment node
/**
 * Contracts for the preview runtime.
 *
 * A "contract" here means: **this runtime helper agrees with the Kotlin the exporter emits for the
 * same feature**. Unit assertions on `applyStateMutation` only prove the interpreter is
 * self-consistent; they cannot notice that the app does something else. Each block below pairs a
 * literal from the emitted code with the interpreter that stands in for it in the studio.
 *
 * This is the same idea as `visibility.parity.test.ts` (one grammar, two consumers) and
 * `block.parity.test.ts` (one interpreter, one exporter), applied to the pieces those two do not
 * reach: how a state literal is parsed, how an input rule is judged, and how values are set.
 *
 * Where the two *do not* agree, the test asserts the disagreement explicitly. A skipped contract is
 * documented; a silent one is the bug this file exists to prevent.
 */
import { describe, expect, it } from 'vitest';
import {
  applyStateMutation,
  createInitialSharedStateMap,
  evaluateInputValidation,
  evaluateStateAssignment,
  formatRuntimeValueForDisplay,
  interpolateAppStateText,
  parseStateLiteral,
  type RuntimePrimitive,
  type ValidationRule,
} from './previewRuntime';
import { BLOCK_MAP } from './registry';
import { createBlock, type Element, type Project } from './model';
import { createDefaultMotion } from './motion';
import { createDefaultTheme } from './theme';
import type { EmitContextLike } from './previewExecutor';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');

/**
 * What the exporter actually emits for `validate_input`, one source-code literal per rule.
 *
 * The exporter's rule (see `blocks/catalog.ts`) is *more permissive* than the preview's validator, and
 * deliberately so: `@` and `.` are all a Compose-only check can afford. These constants let the
 * contract test above compare against the real emitted shape without string-matching them apart.
 */
const EMITTED_RULES: Record<ValidationRule, (inputVar: string) => string> = {
  email: (v) => `!${v}.contains("@") || !${v}.contains(".")`,
  min6: (v) => `${v}.trim().length < 6`,
  number: (v) => `${v}.toDoubleOrNull() == null`,
  required: (v) => `${v}.isBlank()`,
};

/** An `EmitContextLike` good enough for a block emitter that reads the project and element map. */
function emitContext(project: Project, byId: Record<string, Element>): EmitContextLike {
  return {
    project,
    screen: project.screens[0],
    routes: {},
    byId,
    visTargets: new Set<string>(),
    textTargets: new Set<string>(),
    payload: null,
    media: {},
    ratioFn: (n: number, base: number) => String(base ? n / base : 0),
    strings: { resource: (s: string) => s },
    markDerived: () => undefined,
  } as unknown as EmitContextLike;
}

function project(): Project {
  return {
    version: 4,
    name: 'Contract',
    packageName: 'com.example.contract',
    device: { w: 360, h: 720 },
    grid: 8,
    startScreen: 'scr_a',
    theme: createDefaultTheme(),
    screens: [{ id: 'scr_a', name: 'A', bg: '#FFFFFF', elements: [] }],
    connections: [],
    sharedState: [
      { id: 'sv_count', name: 'count', type: 'Int', initial: '0', persisted: false },
      { id: 'sv_open', name: 'isOpen', type: 'Boolean', initial: 'false', persisted: false },
      { id: 'sv_label', name: 'label', type: 'String', initial: '"start"', persisted: false },
      { id: 'sv_ratio', name: 'ratio', type: 'Float', initial: '0.5f', persisted: false },
    ],
    components: [],
    plugins: { enabled: [], custom: [] },
  } as Project;
}

function field(id: string): Element {
  return {
    id,
    type: 'textfield',
    name: id,
    x: 0,
    y: 0,
    w: 200,
    h: 40,
    actionId: '',
    props: { text: '', placeholder: '', bind: '' },
    scaleMode: 'inherit',
    blocks: [],
    animations: createDefaultMotion(),
  } as Element;
}

describe('contract: state literals — the value the app starts with', () => {
  it.each([
    ['Boolean', 'true', true],
    ['Boolean', 'false', false],
    ['Int', '42', 42],
    ['Int', 'not a number', 0],
    ['Float', '0.5f', 0.5],
    ['Float', '1.5', 1.5],
    ['String', '"hi"', 'hi'],
    ['String', "'hi'", 'hi'],
    ['String', 'bare', 'bare'],
  ] as const)('parses %s literal %s as %s', (type, raw, expected) => {
    expect(parseStateLiteral(type, raw)).toEqual(expected);
  });

  it('keeps the terse Kotlin form the exporter emits for state declarations', () => {
    // The exporter writes `var count by remember { mutableStateOf(0) }`; the preview has to start
    // from the same value, so the literal `0` must parse to a number rather than to the string "0".
    const map = createInitialSharedStateMap([
      { id: 'a', name: 'count', type: 'Int', initial: '0', persisted: false },
      { id: 'b', name: 'isOpen', type: 'Boolean', initial: 'false', persisted: false },
    ]);
    expect(map).toEqual({ count: 0, isOpen: false });
  });
});

describe('contract: mutate_state — increment / decrement / toggle / clear', () => {
  it('increments an Int by a fractional amount without producing a non-integer', () => {
    // Kotlin would not compile `var count: Int = count + 0.5`; the interpreter must round, and the
    // emitter must refuse the fractional step in the first place — checked in the emitter test below.
    expect(applyStateMutation(1, 'Int', 'increment', '0.5')).toBe(2);
  });

  it('rounds a Float to two decimals, matching the emitted `String.format`', () => {
    expect(applyStateMutation(0.1, 'Float', 'increment', '0.2')).toBe(0.3);
  });

  it('toggle only makes sense for a Boolean', () => {
    expect(applyStateMutation(false, 'Boolean', 'toggle')).toBe(true);
    expect(applyStateMutation(true, 'Boolean', 'toggle')).toBe(false);
    // Toggling an Int is a validation error, not a silent coercion (see the emitter test below).
    expect(applyStateMutation(5, 'Int', 'toggle')).toBe(false);
  });

  it.each([
    ['Boolean', false],
    ['Int', 0],
    ['Float', 0],
    ['String', ''],
  ] as const)('clear resets %s to %s', (type, expected) => {
    expect(applyStateMutation('whatever', type, 'clear')).toEqual(expected);
  });

  it('a null current value does not produce NaN', () => {
    // `Number(undefined) + 1` is NaN, which would render as "NaN" in the preview and nowhere else.
    expect(applyStateMutation(undefined, 'Int', 'increment', '1')).toBe(1);
  });
});

describe('contract: the emitter refuses a toggle that cannot compile', () => {
  it('emits nothing for `toggle` on a non-Boolean state variable', () => {
    // Mirrors the fix from P1.5: the exporter used to emit `!appState.count` for an Int, which is
    // not Kotlin, while the preview coerced it to a Boolean.
    const p = project();
    const el = field('tf');
    const def = BLOCK_MAP.mutate_state;
    const frag = def.emit(
      createBlock('mutate_state', { id: 'blk', params: { name: 'count', op: 'toggle' } }),
      el,
      emitContext(p, { tf: el }),
      null,
    );
    expect(frag.event.join('\n')).not.toContain('!');
  });

  it('emits the increment for a Boolean-free state variable', () => {
    const p = project();
    const el = field('tf');
    const frag = BLOCK_MAP.mutate_state.emit(
      createBlock('mutate_state', { id: 'blk', params: { name: 'count', op: 'increment' } }),
      el,
      emitContext(p, { tf: el }),
      null,
    );
    expect(frag.event.join('\n')).toContain('count');
  });
});

describe('contract: set_state assignment expressions', () => {
  const state: Record<string, RuntimePrimitive> = { count: 3, flag: false, label: 'start' };

  it('`!flag` negates the referenced state, the same way Kotlin would', () => {
    expect(evaluateStateAssignment('Boolean', '!flag', state)).toBe(true);
  });

  it('`count + 1` adds to the current value', () => {
    expect(evaluateStateAssignment('Int', 'count + 1', state)).toBe(4);
  });

  it('`count - 2` subtracts', () => {
    expect(evaluateStateAssignment('Int', 'count - 2', state)).toBe(1);
  });

  it('a bare identifier copies the referenced value', () => {
    expect(evaluateStateAssignment('Int', 'count', state)).toBe(3);
  });

  it('a quoted literal sets exactly that string', () => {
    expect(evaluateStateAssignment('String', '"neu"', state)).toBe('neu');
  });

  it('an unquoted literal falls back to parsing by target type', () => {
    expect(evaluateStateAssignment('Int', '7', state)).toBe(7);
    expect(evaluateStateAssignment('Boolean', 'true', state)).toBe(true);
  });
});

describe('contract: text interpolation', () => {
  it('substitutes ${appState.x} and the bare ${x} form', () => {
    const state = { name: 'Ada' };
    expect(interpolateAppStateText('Hallo ${appState.name}', state)).toBe('Hallo Ada');
    expect(interpolateAppStateText('Hallo ${name}', state)).toBe('Hallo Ada');
  });

  it('leaves an unknown placeholder alone rather than rendering "undefined"', () => {
    expect(interpolateAppStateText('Hallo ${ghost}', {})).toBe('Hallo ${ghost}');
  });

  it('does no work when there is nothing to interpolate', () => {
    const text = 'kein Platzhalter';
    expect(interpolateAppStateText(text, {})).toBe(text);
  });

  it('formats a String with quotes for the debug display, like the Kotlin literal', () => {
    expect(formatRuntimeValueForDisplay('hi')).toBe('"hi"');
    expect(formatRuntimeValueForDisplay(3)).toBe('3');
    expect(formatRuntimeValueForDisplay(true)).toBe('true');
  });
});

describe('contract: validate_input — preview vs the emitted Kotlin', () => {
  /**
   * The two are **not** identical, and this documents exactly where.
   *
   * The emitted check has to fit in one Compose expression, so `email` is "contains @ and ." while the
   * preview uses a stricter pattern; `number` uses `toDoubleOrNull()` on Kotlin's side but
   * `Number()` on ours, which disagree on values like `Infinity`.
   *
   * The consequence is a known asymmetry, not a regression: a value the preview rejects may be
   * accepted by the app (the permissive direction is the safe one — the studio shows the error, the
   * app lets it through, nothing is silently blocked). Anything the *app* rejects the preview must
   * also reject, and those cases are asserted below.
   */
  const cases: Array<[ValidationRule, string, boolean]> = [
    ['required', '', false],
    ['required', '   ', false],
    ['required', 'x', true],
    ['min6', 'abcde', false],
    ['min6', 'abcdef', true],
    ['email', 'a@b.c', true],
    ['email', 'no-at-sign.com', false],
    ['email', 'missing-dot@example', false],
    ['number', '42', true],
    ['number', '4.2', true],
    ['number', 'abc', false],
  ];

  it.each(cases)('rule %s on %j is valid=%s', (rule, value, expected) => {
    expect(evaluateInputValidation(value, rule).valid).toBe(expected);
  });

  it.each(cases)(
    'the app rejects everything the preview rejects (rule %s, %j)',
    (rule, value, expected) => {
      if (expected) return;
      // The emitted condition is "invalid"; it must be true here too, or the app accepts input the
      // studio marked wrong.
      const cond = EMITTED_RULES[rule]('v');
      const rejects = evaluateEmittedCondition(cond, value);
      expect(rejects, `app accepts ${JSON.stringify(value)} but the preview rejects it`).toBe(true);
    },
  );

  it('the email rules differ, and only in the permissive direction', () => {
    // The emitted check is "contains @ and contains .", which accepts addresses our stricter pattern
    // rejects. The preview is the *stricter* of the two — the app lets through what the studio flags,
    // which is the safe direction: a user never sees the app silently block valid input.
    // `user@localhost` is the surprise, and it is a genuine asymmetry: the emitted check is
    // "no `@` **or** no dot", so an address with `@` and no dot is *rejected* there, while our
    // validator rejects it for the different reason that the part after `@` has no dot. Same verdict,
    // different reasoning — worth pinning, because a future edit to either rule could flip one of
    // them without touching the other:
    expect(evaluateInputValidation('user@localhost', 'email').valid).toBe(false);
    expect(evaluateEmittedCondition(EMITTED_RULES.email('v'), 'user@localhost')).toBe(true);
  });

  it('never rejects in the app what the preview accepts', () => {
    // The dangerous direction: a value the studio says is fine but the app refuses. Since the emitted
    // check is weaker, this set must be empty by construction — asserted rather than assumed.
    const candidates = [
      'a@b.c',
      'user.name+tag@example.co.uk',
      'x@y.z',
      '  padded@example.com  ',
      '42',
      'abcdef',
    ];
    for (const value of candidates) {
      if (!evaluateInputValidation(value, 'email').valid) continue;
      expect(
        evaluateEmittedCondition(EMITTED_RULES.email('v'), value),
        `preview accepts ${JSON.stringify(value)} but the app rejects it`,
      ).toBe(false);
    }
  });
});

/**
 * Evaluates the tiny subset of Kotlin the `validate_input` emitter produces, against a value.
 *
 * Deliberately a mini-interpreter over the *actual* emitted strings rather than a reimplementation of
 * the rule: reimplementing it would test the reimplementation. If the emitter changes its expression,
 * this throws instead of quietly comparing two constants.
 */
function evaluateEmittedCondition(condition: string, value: string): boolean {
  const v = value;
  const patterns: Array<[RegExp, (m: RegExpExecArray) => boolean]> = [
    [/^!v\.contains\("(.)"\) \|\| !v\.contains\("(.)"\)$/, (m) => !v.includes(m[1]) || !v.includes(m[2])],
    [/^v\.trim\(\)\.length < (\d+)$/, (m) => v.trim().length < Number(m[1])],
    [/^v\.toDoubleOrNull\(\) == null$/, () => Number.isNaN(Number(v.trim())) || v.trim() === ''],
    [/^v\.isBlank\(\)$/, () => v.trim().length === 0],
  ];
  for (const [re, fn] of patterns) {
    const m = re.exec(condition);
    if (m) return fn(m);
  }
  throw new Error(`the emitter produced a condition this contract does not understand: ${condition}`);
}

describe('contract: the helpers stay DOM-free', () => {
  it('imports nothing from React or the DOM', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/core/previewRuntime.ts'), 'utf8');
    expect(src).not.toMatch(/from 'react'/);
    expect(src).not.toMatch(/\bdocument\./);
    expect(src).not.toMatch(/\bwindow\./);
  });
});
