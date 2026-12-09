/**
 * Pure runtime helpers for PreviewModal and conditional visibility evaluation.
 * Kept DOM-free so every parser, evaluator, and interpolator can be unit-tested.
 */

import type { StateVar, StateVarType } from './model';
import { kIdent } from './registry';

export type RuntimePrimitive = string | boolean | number;

export function parseStateLiteral(type: StateVarType, raw: string): RuntimePrimitive {
  const t = raw.trim();
  if (type === 'Boolean') {
    return t.toLowerCase() === 'true';
  }
  if (type === 'Int') {
    const n = Number.parseInt(t, 10);
    return Number.isFinite(n) ? n : 0;
  }
  if (type === 'Float') {
    const cleaned = t.replace(/[fFdD]$/, '');
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  // String literal: strip matching surrounding quotes if present
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n');
  }
  return t;
}

export function createInitialSharedStateMap(vars: StateVar[]): Record<string, RuntimePrimitive> {
  const map: Record<string, RuntimePrimitive> = {};
  for (const sv of vars) {
    const key = kIdent(sv.name);
    map[key] = parseStateLiteral(sv.type, sv.initial);
  }
  return map;
}

export function formatRuntimeValueForDisplay(val: RuntimePrimitive): string {
  if (typeof val === 'string') return `"${val}"`;
  return String(val);
}

function parseTokenValue(raw: string, state: Record<string, RuntimePrimitive>): RuntimePrimitive {
  const t = raw.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (/^-?\d+(\.\d+)?[fF]?$/.test(t)) {
    return Number.parseFloat(t.replace(/[fF]$/, ''));
  }
  const cleanIdent = t.startsWith('appState.') ? t.slice('appState.'.length) : t;
  if (cleanIdent in state) return state[cleanIdent];
  return t;
}

/**
 * Evaluates a lightweight conditional expression against shared AppState values.
 * Supports:
 * - bare boolean: `isLoggedIn` or `appState.isLoggedIn`
 * - negation: `!isLoading` or `!appState.isLoading`
 * - comparisons: `==`, `!=`, `>=`, `<=`, `>`, `<`
 * - simple conjunction / disjunction: `&&`, `||`
 */
export function evaluateVisibilityCondition(
  expr: string | undefined | null,
  state: Record<string, RuntimePrimitive>,
): boolean {
  const trimmed = (expr ?? '').trim();
  if (!trimmed) return true;

  // Handle OR (||) lowest precedence
  if (trimmed.includes('||')) {
    return trimmed
      .split('||')
      .some((part) => evaluateVisibilityCondition(part, state));
  }
  // Handle AND (&&)
  if (trimmed.includes('&&')) {
    return trimmed
      .split('&&')
      .every((part) => evaluateVisibilityCondition(part, state));
  }

  const cmpMatch = trimmed.match(/^(.+?)\s*(==|!=|>=|<=|>|<)\s*(.+)$/);
  if (cmpMatch) {
    const left = parseTokenValue(cmpMatch[1], state);
    const op = cmpMatch[2];
    const right = parseTokenValue(cmpMatch[3], state);
    switch (op) {
      case '==':
        return left === right || String(left) === String(right);
      case '!=':
        return left !== right && String(left) !== String(right);
      case '>':
        return Number(left) > Number(right);
      case '<':
        return Number(left) < Number(right);
      case '>=':
        return Number(left) >= Number(right);
      case '<=':
        return Number(left) <= Number(right);
      default:
        return true;
    }
  }

  if (trimmed.startsWith('!')) {
    return !evaluateVisibilityCondition(trimmed.slice(1), state);
  }

  const val = parseTokenValue(trimmed, state);
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  return val.length > 0 && val !== 'false' && val !== '0';
}

/**
 * Structural check for a user-entered visibility expression.
 *
 * The evaluator is deliberately forgiving (it falls back to truthiness), which is right for the
 * preview but useless as a gate: `status ==` would silently evaluate. This checks the *grammar* so
 * validation can refuse an expression the exporter cannot translate to Kotlin.
 */
export function isValidVisibleWhen(expr: string | undefined | null): boolean {
  const trimmed = (expr ?? '').trim();
  if (!trimmed) return true;
  // Empty or doubled operands anywhere mean the author stopped typing or mis-typed.
  if (/(\|\||&&|==|!=|>=|<=|>|<)\s*$/.test(trimmed)) return false;
  if (/^\s*(\|\||&&|==|!=|>=|<=|>|<)/.test(trimmed)) return false;
  // Two operators in a row, ignoring a leading negation: `a && &&b`, `count > > 3`.
  if (/(\|\||&&|==|!=|>=|<=|>|<)\s*(\|\||&&|==|!=|>=|<=|>|<)/.test(trimmed)) return false;
  // A quoted string must be closed.
  const quotes = (trimmed.match(/"/g) ?? []).length;
  if (quotes % 2 !== 0) return false;
  // Parens must balance.
  let depth = 0;
  for (const ch of trimmed) {
    if (ch === '(') depth += 1;
    if (ch === ')') { depth -= 1; if (depth < 0) return false; }
  }
  if (depth !== 0) return false;
  // Any identifier-like token must be a plain identifier (optionally negated).
  const tokens = trimmed.replace(/"[^"]*"/g, '""').match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [];
  return tokens.every((token) => IDENT_TOKEN_RE.test(token) && !RESERVED.has(token));
}

const IDENT_TOKEN_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = new Set(['true', 'false', 'null', 'let', 'fun']);

/**
 * Rewrites a user-entered visibility expression into valid Kotlin referencing `appState.<ident>`.
 * Example: `status == "aktiv" && !isHidden` -> `appState.status == "aktiv" && !appState.isHidden`
 */
export function compileConditionToKotlin(
  expr: string | undefined | null,
  knownStateNames: string[],
): string | null {
  const trimmed = (expr ?? '').trim();
  if (!trimmed) return null;
  const known = new Set(knownStateNames.map((n) => kIdent(n)));
  if (known.size === 0) return trimmed;

  // Replace identifiers outside of double-quoted strings with appState.<ident> when not already prefixed
  const parts = trimmed.split(/("(?:\\.|[^"\\])*")/g);
  return parts
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment; // string literal
      return segment.replace(/(?<!appState\.)\b([A-Za-z_][A-Za-z0-9_]*)\b/g, (match) =>
        known.has(match) ? `appState.${match}` : match,
      );
    })
    .join('');
}

/**
 * Interpolates `${appState.<name>}` placeholders inside text strings for Live Preview.
 */
export function interpolateAppStateText(
  text: string,
  state: Record<string, RuntimePrimitive>,
): string {
  if (!text.includes('${')) return text;
  return text.replace(/\$\{\s*(?:appState\.)?([A-Za-z_][A-Za-z0-9_]*)\s*\}/g, (full, name) => {
    const key = kIdent(name);
    if (key in state) return String(state[key]);
    return full;
  });
}

/**
 * Evaluates a `set_state` value expression (supporting simple literals, toggle `!flag`, or `+ 1` / `- 1`).
 */
export function evaluateStateAssignment(
  targetType: StateVarType,
  rawExpr: string,
  state: Record<string, RuntimePrimitive>,
): RuntimePrimitive {
  const expr = rawExpr.trim();
  if (expr.startsWith('!')) {
    return !evaluateVisibilityCondition(expr.slice(1), state);
  }
  const arith = expr.match(/^([A-Za-z0-9_.]+)\s*([+-])\s*(-?\d+(?:\.\d+)?)[fF]?$/);
  if (arith) {
    const lhs = Number(parseTokenValue(arith[1], state));
    const rhs = Number.parseFloat(arith[3]);
    const res = arith[2] === '+' ? lhs + rhs : lhs - rhs;
    return targetType === 'Int' ? Math.round(res) : res;
  }
  // Check if referencing another state var directly
  const cleanIdent = expr.startsWith('appState.') ? expr.slice('appState.'.length) : expr;
  if (cleanIdent in state) return state[cleanIdent];
  return parseStateLiteral(targetType, expr);
}

export type StateMutationOp = 'increment' | 'decrement' | 'toggle' | 'clear';

export function applyStateMutation(
  current: RuntimePrimitive | undefined,
  targetType: StateVarType,
  op: StateMutationOp,
  rawAmount = '1',
): RuntimePrimitive {
  if (op === 'toggle') {
    return !Boolean(current);
  }
  if (op === 'clear') {
    if (targetType === 'Boolean') return false;
    if (targetType === 'Int' || targetType === 'Float') return 0;
    return '';
  }
  const step = Number.parseFloat(rawAmount) || 1;
  const base = Number(current ?? 0) || 0;
  const next = op === 'decrement' ? base - step : base + step;
  return targetType === 'Int' ? Math.round(next) : Number(next.toFixed(2));
}

export type ValidationRule = 'required' | 'email' | 'min6' | 'number';

export function evaluateInputValidation(
  value: string,
  rule: ValidationRule,
): { valid: boolean; defaultMessage: string } {
  const trimmed = value.trim();
  switch (rule) {
    case 'email':
      return {
        valid: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed),
        defaultMessage: 'Bitte eine gültige E-Mail-Adresse eingeben.',
      };
    case 'min6':
      return {
        valid: trimmed.length >= 6,
        defaultMessage: 'Mindestens 6 Zeichen erforderlich.',
      };
    case 'number':
      return {
        valid: trimmed.length > 0 && !Number.isNaN(Number(trimmed)),
        defaultMessage: 'Bitte eine gültige Zahl eingeben.',
      };
    case 'required':
    default:
      return {
        valid: trimmed.length > 0,
        defaultMessage: 'Dieses Feld darf nicht leer sein.',
      };
  }
}
