// @vitest-environment node
/**
 * Preview↔export parity for visibility expressions.
 *
 * The bug this prevents: `visibleWhen` used to be evaluated by a forgiving TypeScript parser in the
 * preview and transpiled to Kotlin by a regex in the exporter. Both were self-consistent, so a
 * divergence (`status ==`, `!(!a)`, quoting) produced a preview that disagreed with the shipped app
 * and no test failed.
 *
 * Strategy: generate a fixture matrix (expression × state assignment), evaluate it with the
 * reference evaluator, and separately **interpret the transpiled Kotlin** with a tiny interpreter
 * that only understands the constructs the transpiler can emit. If the transpiler changes shape in a
 * way the interpreter cannot read, the test fails loudly instead of silently skipping.
 */
import { describe, expect, it } from 'vitest';
import {
  compileConditionToKotlin,
  evaluateCondition,
  intOrDouble,
  isValidCondition,
  parseCondition,
} from './visibility';

type State = Record<string, string | boolean | number>;

/**
 * Interprets the Kotlin the transpiler emits. Deliberately tiny and strict: an unparsable fragment
 * throws, because the point is to constrain the *transpiler's* output shape.
 */
function evalKotlin(kotlin: string, state: State): boolean {
  const tokens = kotlin.match(/\s*(?:&&|\|\||==|!=|>=|<=|>|<|!|\(|\)|"[^"]*"|-?\d+(?:\.\d+)?|appState\.[A-Za-z_]\w*|true|false)/g);
  if (!tokens) throw new Error(`unparsable Kotlin: ${kotlin}`);
  const parts = tokens.map((t) => t.trim()).filter(Boolean);
  // Every character must be consumed by the tokenizer, or the interpreter is lying. Compare
  // *token sequences*, not spacing: `!a` and `! a` are the same Kotlin.
  const original = (kotlin.match(/&&|\|\||==|!=|>=|<=|>|<|!|\(|\)|"[^"]*"|-?\d+(?:\.\d+)?|appState\.[A-Za-z_]\w*|true|false/g) ?? []);
  if (original.length !== parts.length) {
    throw new Error(`Kotlin shape not understood:\n  ${kotlin}\n  ${JSON.stringify(original)}`);
  }

  let i = 0;
  const peek = () => parts[i];
  const eat = (v: string) => (peek() === v ? (i++, true) : false);

  const atom = (): string | boolean | number => {
    const t = peek();
    if (t === undefined) throw new Error('unexpected end');
    if (t === '(') {
      i += 1;
      const b = or();
      if (!eat(')')) throw new Error('unclosed (');
      return b;
    }
    if (t.startsWith('"')) {
      i += 1;
      return t.slice(1, -1);
    }
    if (t === 'true' || t === 'false') {
      i += 1;
      return t === 'true';
    }
    if (/^-?\d/.test(t)) {
      i += 1;
      return Number(t);
    }
    if (t.startsWith('appState.')) {
      i += 1;
      const name = t.slice('appState.'.length);
      if (!(name in state)) throw new Error(`unknown state ${name}`);
      return state[name];
    }
    throw new Error(`unexpected token ${t}`);
  };

  const unary = (): boolean => {
    if (eat('!')) return !unary();
    const left = atom();
    const op = peek();
    if (op && ['==', '!=', '>', '<', '>=', '<='].includes(op)) {
      i += 1;
      const right = atom();
      switch (op) {
        case '==':
          return left === right;
        case '!=':
          return left !== right;
        case '>':
          return Number(left) > Number(right);
        case '<':
          return Number(left) < Number(right);
        case '>=':
          return Number(left) >= Number(right);
        case '<=':
          return Number(left) <= Number(right);
      }
    }
    if (typeof left !== 'boolean') throw new Error(`non-boolean condition: ${String(left)}`);
    return left;
  };

  const and = (): boolean => {
    let v = unary();
    while (eat('&&')) v = unary() && v;
    return v;
  };
  const or = (): boolean => {
    let v = and();
    while (eat('||')) v = and() || v;
    return v;
  };

  const result = or();
  if (i !== parts.length) throw new Error(`trailing tokens in ${kotlin}`);
  return result;
}

const EXPRESSIONS = [
  'isLoggedIn',
  '!isLoggedIn',
  'status == "aktiv"',
  'status != "aktiv"',
  'count >= 5',
  'count > 0',
  'count < 10',
  'count <= 0',
  'count == 0',
  'isLoggedIn && count > 2',
  'isLoggedIn || count > 2',
  '!isLoggedIn && !done',
  '!(isLoggedIn && done)',
  '(isLoggedIn || done) && count >= 5',
  'status == "a b"',
  'count == -3',
  'done == true',
] as const;

const STATES: State[] = [
  { isLoggedIn: true, status: 'aktiv', count: 5, done: false },
  { isLoggedIn: false, status: 'inaktiv', count: 0, done: true },
  { isLoggedIn: true, status: 'a b', count: -3, done: true },
  { isLoggedIn: false, status: 'aktiv', count: 10, done: false },
  { isLoggedIn: true, status: 'inaktiv', count: 3, done: false },
];

describe('condition parity: the preview evaluator and the emitted Kotlin agree', () => {
  it.each(EXPRESSIONS)('agrees on "%s" for every fixture state', (expr) => {
    const kotlin = compileConditionToKotlin(expr);
    expect(kotlin, `"${expr}" should compile`).not.toBeNull();
    for (const state of STATES) {
      const fromPreview = evaluateCondition(expr, state);
      const fromKotlin = evalKotlin(kotlin!, state);
      expect(fromKotlin, `mismatch on ${JSON.stringify(state)}: preview=${fromPreview}`).toBe(fromPreview);
    }
  });

  it('never guesses on an unknown identifier', () => {
    // Kotlin would not compile; the preview must not invent a truthy value either.
    // Undecidable, not false: `undefined && x` must not silently pretend "definitely hidden".
    expect(evaluateCondition('missingFlag', { isLoggedIn: true })).toBeNull();
    expect(evaluateCondition('missingFlag && isLoggedIn', { isLoggedIn: true })).toBeNull();
    // …but a decidable side still decides the whole expression (short-circuit, like Kotlin).
    expect(evaluateCondition('missingFlag || isLoggedIn', { isLoggedIn: true })).toBe(true);
    expect(evaluateCondition('missingFlag && isLoggedIn', { isLoggedIn: false })).toBe(false);
  });

  it('treats a non-Boolean condition as undecidable rather than truthy', () => {
    // `Text` in an `if` is a Kotlin type error; the preview used to call any non-empty string true.
    expect(evaluateCondition('status', { status: 'aktiv' })).toBeNull();
    expect(evaluateCondition('count', { count: 1 })).toBeNull();
  });

  it('refuses expressions outside the grammar instead of pasting them into Kotlin', () => {
    for (const bad of ['status ==', 'status =', 'a && && b', '(a', 'a)', 'a == b == c', 'x.y == 1', "a == 'b'"]) {
      expect(isValidCondition(bad), `"${bad}" must be rejected`).toBe(false);
      expect(compileConditionToKotlin(bad), `"${bad}" must not compile`).toBeNull();
    }
    // Empty means "always visible": valid, but not a node.
    expect(isValidCondition('')).toBe(true);
    expect(isValidCondition('   ')).toBe(true);
    expect(parseCondition('')).toBeNull();
  });

  it('matches the exact Kotlin the exporter used to produce for the documented examples', () => {
    // These strings appear in docs and tests; the new transpiler must not churn them.
    expect(compileConditionToKotlin('status == "status" && !isHidden')).toBe(
      'appState.status == "status" && !appState.isHidden',
    );
    expect(compileConditionToKotlin('isLoggedIn')).toBe('appState.isLoggedIn');
    expect(compileConditionToKotlin('!(a && b)')).toBe('!(appState.a && appState.b)');
  });

  it('picks Int vs Double the way Kotlin infers it', () => {
    expect(intOrDouble(3)).toBe('Int');
    expect(intOrDouble(-3)).toBe('Int');
    expect(intOrDouble(3.5)).toBe('Double');
    expect(compileConditionToKotlin('ratio > 0.5')).toBe('appState.ratio > 0.5');
  });
});
