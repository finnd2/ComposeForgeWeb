/**
 * Pure runtime helpers for PreviewModal and conditional visibility evaluation.
 * Kept DOM-free so every parser, evaluator, and interpolator can be unit-tested.
 */

import type { StateVar, StateVarType } from './model';
import { kIdent } from './registry';
import {
  compileConditionToKotlin as compileExpr,
  isConditionVisible,
  isValidCondition,
} from './visibility';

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
 * Visibility expressions now live in `core/visibility.ts` — one grammar, one evaluator, one Kotlin
 * transpiler, with a parity test that compares the two.
 *
 * These wrappers remain because the preview and the validator have called these names since P0, and
 * renaming them would churn every call site for no behavioural gain. They are **delegates**, not
 * re-exports: the deprecation is visible here, and the old implementations are deleted rather than
 * left as a tempting alternative.
 */

/** @deprecated Use `evaluateCondition` from `core/visibility`. Kept as a delegating alias. */
export function evaluateVisibilityCondition(
  expr: string | undefined | null,
  state: Record<string, RuntimePrimitive>,
): boolean {
  return isConditionVisible(expr, state);
}

/** @deprecated Use `isValidCondition` from `core/visibility`. */
export function isValidVisibleWhen(expr: string | undefined | null): boolean {
  return isValidCondition(expr);
}

/** @deprecated Use `compileConditionToKotlin` from `core/visibility` (no state list needed). */
export function compileConditionToKotlin(
  expr: string | undefined | null,
  _knownStateNames?: string[],
): string | null {
  return compileExpr(expr);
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
