/**
 * The visibility / condition grammar, with **one** evaluator and **one** transpiler.
 *
 * Why this file exists: the preview used to evaluate `visibleWhen` with its own forgiving
 * TypeScript parser while the exporter transpiled the same expression into Kotlin with a regex.
 * Two implementations of one grammar is the exact shape of "the preview shows the button, the app
 * doesn't" — and nothing caught it, because each side was internally consistent.
 *
 * The rule now: `evaluateCondition()` is the reference semantics, and `compileConditionToKotlin()`
 * produces Kotlin whose *evaluations* are asserted equal to it over a generated fixture matrix
 * (`visibility.parity.test.ts`). The Kotlin is a source-to-source translation of the same AST the
 * evaluator walks, so the two cannot drift apart without the parity test failing.
 *
 * Grammar (deliberately small — this is not a script language):
 *
 *   expr    := or
 *   or      := and ( '||' and )*
 *   and     := unary ( '&&' unary )*
 *   unary   := '!' unary | comparison
 *   compare := atom ( ('==' | '!=' | '>=' | '<=' | '>' | '<') atom )?
 *   atom    := '(' expr ')' | string | number | boolean | identifier
 */
import { kIdent } from './widgets/shared';

export type RuntimePrimitive = string | boolean | number;

export type ConditionValue =
  | { k: 'str'; v: string }
  | { k: 'num'; v: number }
  | { k: 'bool'; v: boolean }
  | { k: 'ident'; name: string };

/** Same arithmetic the generated Kotlin sees: whole numbers are `Int`, everything else `Double`. */
export function intOrDouble(n: number): 'Int' | 'Double' {
  return Number.isInteger(n) ? 'Int' : 'Double';
}

/** Renders a value the way Kotlin needs it written for the inferred type. */
export function renderKotlinLiteral(v: ConditionValue): string {
  switch (v.k) {
    case 'str':
      return JSON.stringify(v.v).replace(/\$/g, '\\$');
    case 'num':
      return intOrDouble(v.v) === 'Int' ? String(v.v) : String(v.v);
    case 'bool':
      return String(v.v);
    case 'ident':
      return `appState.${kIdent(v.name)}`;
  }
}

export type ConditionNode =
  | { t: 'or'; l: ConditionNode; r: ConditionNode }
  | { t: 'and'; l: ConditionNode; r: ConditionNode }
  | { t: 'not'; e: ConditionNode }
  | { t: 'cmp'; op: '==' | '!=' | '>' | '<' | '>=' | '<='; l: ConditionAtom; r: ConditionAtom }
  | { t: 'atom'; a: ConditionAtom };

export type ConditionAtom = ConditionValue | { k: 'group'; e: ConditionNode };

// ── tokenizer ────────────────────────────────────────────────────────────────

type Token =
  | { t: 'op'; v: string }
  | { t: 'str'; v: string }
  | { t: 'num'; v: number }
  | { t: 'word'; v: string }
  | { t: 'paren'; v: '(' | ')' };

const OPERATORS = ['>=', '<=', '==', '!=', '&&', '||', '>', '<', '!'] as const;

function tokenize(input: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ t: 'paren', v: ch });
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      // Only double quotes are legal in the Kotlin we emit; accepting both here would let a
      // single-quoted string typecheck in the studio and fail in Android Studio.
      if (ch === "'") return null;
      let j = i + 1;
      let out = '';
      let closed = false;
      while (j < input.length) {
        if (input[j] === '\\' && j + 1 < input.length) {
          out += input[j + 1];
          j += 2;
          continue;
        }
        if (input[j] === '"') {
          closed = true;
          j += 1;
          break;
        }
        out += input[j];
        j += 1;
      }
      if (!closed) return null;
      tokens.push({ t: 'str', v: out });
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '-' && /[0-9]/.test(input[i + 1] ?? ''))) {
      const m = /^-?\d+(?:\.\d+)?[fF]?/.exec(input.slice(i));
      if (!m) return null;
      tokens.push({ t: 'num', v: Number.parseFloat(m[0].replace(/[fF]$/, '')) });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?/.exec(input.slice(i))!;
      const word = m[0];
      // `appState.x` is accepted as a spelling of `x`; any other namespace is not the user's to write.
      if (word.includes('.') && !word.startsWith('appState.')) return null;
      tokens.push({ t: 'word', v: word.replace(/^appState\./, '') });
      i += word.length;
      continue;
    }
    const op = OPERATORS.find((o) => input.startsWith(o, i));
    if (op) {
      tokens.push({ t: 'op', v: op });
      i += op.length;
      continue;
    }
    return null;
  }
  return tokens;
}

// ── parser ───────────────────────────────────────────────────────────────────

class ParseError extends Error {}

function parseTokens(tokens: Token[]): ConditionNode {
  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const eat = (t: Token['t'], v?: string): Token | null => {
    const tok = peek();
    if (!tok || tok.t !== t || (v !== undefined && tok.v !== v)) return null;
    pos += 1;
    return tok;
  };

  const parseAtom = (): ConditionAtom => {
    if (eat('paren', '(')) {
      const e = parseOr();
      if (!eat('paren', ')')) throw new ParseError('unclosed "("');
      return { k: 'group', e };
    }
    const tok = peek();
    if (!tok) throw new ParseError('missing operand');
    if (tok.t === 'str') {
      pos += 1;
      return { k: 'str', v: tok.v };
    }
    if (tok.t === 'num') {
      pos += 1;
      return { k: 'num', v: tok.v };
    }
    if (tok.t === 'word') {
      pos += 1;
      if (tok.v === 'true' || tok.v === 'false') return { k: 'bool', v: tok.v === 'true' };
      if (tok.v === 'null') throw new ParseError('null is not supported');
      return { k: 'ident', name: tok.v };
    }
    throw new ParseError(`unexpected ${tok.v}`);
  };

  const parseUnary = (): ConditionNode => {
    if (eat('op', '!')) return { t: 'not', e: parseUnary() };
    const left = parseAtom();
    const tok = peek();
    if (tok && tok.t === 'op' && ['>=', '<=', '==', '!=', '>', '<'].includes(tok.v)) {
      pos += 1;
      const right = parseAtom();
      return { t: 'cmp', op: tok.v as '==', l: left, r: right };
    }
    return { t: 'atom', a: left };
  };

  const parseAnd = (): ConditionNode => {
    let left = parseUnary();
    while (eat('op', '&&')) left = { t: 'and', l: left, r: parseUnary() };
    return left;
  };

  const parseOr = (): ConditionNode => {
    let left = parseAnd();
    while (eat('op', '||')) left = { t: 'or', l: left, r: parseAnd() };
    return left;
  };

  if (tokens.length === 0) throw new ParseError('empty');
  const node = parseOr();
  if (pos !== tokens.length) throw new ParseError(`unexpected ${JSON.stringify(tokens[pos].v)}`);
  return node;
}

/** `null` means "the user's expression is not in the grammar". Never guesses. */
export function parseCondition(expr: string | undefined | null): ConditionNode | null {
  const trimmed = (expr ?? '').trim();
  if (!trimmed) return null;
  const tokens = tokenize(trimmed);
  if (!tokens) return null;
  try {
    return parseTokens(tokens);
  } catch {
    return null;
  }
}

/** Grammar check used by validation and by the inspector's live hint. */
export function isValidCondition(expr: string | undefined | null): boolean {
  const trimmed = (expr ?? '').trim();
  if (!trimmed) return true;
  return parseCondition(trimmed) !== null;
}

// ── evaluator (reference semantics) ──────────────────────────────────────────

/** Kotlin truthiness: only Boolean is a condition, and only a Boolean compared to numbers is an error. */
function valueOf(atom: ConditionAtom, state: Record<string, RuntimePrimitive>): RuntimePrimitive | undefined {
  switch (atom.k) {
    case 'str':
      return atom.v;
    case 'num':
      return atom.v;
    case 'bool':
      return atom.v;
    case 'ident':
      return state[kIdent(atom.name)];
    case 'group': {
      const b = truthy(evaluate(atom.e, state));
      return b;
    }
  }
}

function truthy(v: boolean | null): boolean {
  return v === true;
}

function evaluate(node: ConditionNode, state: Record<string, RuntimePrimitive>): boolean | null {
  switch (node.t) {
    case 'or': {
      const l = evaluate(node.l, state);
      const r = evaluate(node.r, state);
      if (l === true || r === true) return true;
      if (l === null || r === null) return null;
      return false;
    }
    case 'and': {
      const l = evaluate(node.l, state);
      const r = evaluate(node.r, state);
      if (l === false || r === false) return false;
      if (l === null || r === null) return null;
      return true;
    }
    case 'not': {
      const v = evaluate(node.e, state);
      return v === null ? null : !v;
    }
    case 'cmp': {
      const l = valueOf(node.l, state);
      const r = valueOf(node.r, state);
      if (l === undefined || r === undefined) return null; // unknown identifier — do not guess
      switch (node.op) {
        case '==':
          return l === r;
        case '!=':
          return l !== r;
        case '>':
          return Number(l) > Number(r);
        case '<':
          return Number(l) < Number(r);
        case '>=':
          return Number(l) >= Number(r);
        case '<=':
          return Number(l) <= Number(r);
      }
      return null;
    }
    case 'atom': {
      const v = valueOf(node.a, state);
      if (typeof v === 'boolean') return v;
      return null; // Kotlin does not treat strings/numbers as conditions
    }
  }
}

/**
 * Evaluates a visibility expression.
 *
 * Returns `null` when the expression cannot be decided (unknown identifier, non-Boolean condition,
 * unparseable). Callers treat `null` as *visible*: a broken condition must not hide content the user
 * is looking for, and validation already refuses such an expression before export.
 */
export function evaluateCondition(
  expr: string | undefined | null,
  state: Record<string, RuntimePrimitive>,
): boolean | null {
  if (!(expr ?? '').trim()) return true;
  const node = parseCondition(expr);
  if (!node) return null;
  return evaluate(node, state);
}

export function isConditionVisible(
  expr: string | undefined | null,
  state: Record<string, RuntimePrimitive>,
): boolean {
  return evaluateCondition(expr, state) !== false;
}

// ── transpiler (never emits what it did not compile) ─────────────────────────

function renderAtom(atom: ConditionAtom): string {
  if (atom.k === 'group') return `(${renderNode(atom.e)})`;
  return renderKotlinLiteral(atom);
}

function renderNode(node: ConditionNode): string {
  switch (node.t) {
    case 'or':
      return `${renderNode(node.l)} || ${renderNode(node.r)}`;
    case 'and':
      return `${renderNode(node.l)} && ${renderNode(node.r)}`;
    case 'not':
      return `!${node.e.t === 'or' || node.e.t === 'and' ? `(${renderNode(node.e)})` : renderNode(node.e)}`;
    case 'cmp':
      return `${renderAtom(node.l)} ${node.op} ${renderAtom(node.r)}`;
    case 'atom':
      return renderAtom(node.a);
  }
}

/**
 * Translates a visibility expression into Kotlin referencing `appState.<ident>`.
 *
 * Returns `null` when the expression is not in the grammar — the caller must then omit the
 * condition instead of pasting unparsed user text into Kotlin. That is the difference between a
 * validated exporter and a string concatenator: `status ==` used to reach the generated app.
 */
export function compileConditionToKotlin(expr: string | undefined | null): string | null {
  const node = parseCondition(expr);
  if (!node) return null;
  return renderNode(node);
}

/** Every identifier the expression reads. Used to check the condition against declared state. */
export function conditionIdentifiers(expr: string | undefined | null): string[] {
  const out = new Set<string>();
  const walk = (node: ConditionNode): void => {
    switch (node.t) {
      case 'or':
      case 'and':
        walk(node.l);
        walk(node.r);
        break;
      case 'not':
        walk(node.e);
        break;
      case 'cmp':
        for (const atom of [node.l, node.r]) {
          if (atom.k === 'ident') out.add(atom.name);
          if (atom.k === 'group') walk(atom.e);
        }
        break;
      case 'atom':
        if (node.a.k === 'ident') out.add(node.a.name);
        if (node.a.k === 'group') walk(node.a.e);
        break;
    }
  };
  const node = parseCondition(expr);
  if (node) walk(node);
  return [...out];
}
