/**
 * Structural lint for generated Kotlin.
 *
 * This is not a compiler. It is a fast, dependency-free sanity net that runs in unit tests and
 * before every export, catching the class of bugs a code generator actually produces:
 * unbalanced delimiters, bogus return labels, references to symbols that were never declared,
 * and duplicate declarations in the same scope.
 *
 * A real `kotlinc` pass belongs in CI (it needs a JDK); this catches the known failure modes in
 * milliseconds and with zero toolchain.
 */

export interface EmittedFileLike {
  path: string;
  code: string;
  binaryBase64?: string;
}

export type LintSeverity = 'error' | 'warning';

export interface LintIssue {
  file: string;
  line: number;
  rule: LintRule;
  severity: LintSeverity;
  message: string;
}

export type LintRule =
  | 'unbalanced-delimiter'
  | 'return-label'
  | 'unknown-symbol'
  | 'duplicate-declaration'
  | 'empty-handler'
  | 'undeclared-string'
  | 'invalid-string-name';

/**
 * Replaces string literals and comments with spaces (newlines preserved), so that braces and
 * keyword-like text inside literals never affect structural analysis.
 *
 * This deliberately over-approximates: an unbalanced brace inside a string is hidden rather than
 * reported. The emitter writes all strings through `kstr()`, so this only matters for hand-written
 * custom blocks — where a false positive would make the check useless for the people who need it.
 */
function stripStringsAndComments(code: string): string {
  let out = '';
  let i = 0;
  const n = code.length;
  let state: 'code' | 'line' | 'block' | 'string' | 'rawstring' = 'code';

  while (i < n) {
    const ch = code[i];
    const next = code[i + 1];

    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line';
        i += 2;
        continue;
      }
      if (ch === '/' && next === '*') {
        state = 'block';
        i += 2;
        continue;
      }
      if (code.slice(i, i + 3) === '"""') {
        state = 'rawstring';
        i += 3;
        continue;
      }
      if (ch === '"') {
        state = 'string';
        i += 1;
        continue;
      }
      out += ch;
      i += 1;
      continue;
    }

    if (state === 'line') {
      if (ch === '\n') {
        state = 'code';
        out += '\n';
      } else {
        out += ' ';
      }
      i += 1;
      continue;
    }

    if (state === 'block') {
      if (ch === '*' && next === '/') {
        state = 'code';
        out += '  ';
        i += 2;
        continue;
      }
      out += ch === '\n' ? '\n' : ' ';
      i += 1;
      continue;
    }

    if (state === 'string') {
      if (ch === '\\') {
        out += '  ';
        i += 2;
        continue;
      }
      if (ch === '"') state = 'code';
      out += ch === '\n' ? '\n' : ' ';
      i += 1;
      continue;
    }

    // raw string
    if (code.slice(i, i + 3) === '"""') {
      state = 'code';
      out += '   ';
      i += 3;
      continue;
    }
    out += ch === '\n' ? '\n' : ' ';
    i += 1;
  }
  return out;
}

function lineOf(text: string, index: number): number {
  let line = 1;
  const end = Math.min(index, text.length);
  for (let i = 0; i < end; i += 1) {
    if (text[i] === '\n') line += 1;
  }
  return line;
}

const IDENT_CHAR = /[A-Za-z0-9_]/;

interface BraceScope {
  start: number;
  end: number;
  labels: Set<string>;
  decls: Set<string>;
}

/** Finds matching brace/bracket/paren pairs; returns open→close map plus mismatches. */
function matchDelimiters(stripped: string): {
  pairs: Map<number, number>;
  issues: Array<{ index: number; message: string }>;
} {
  const pairs = new Map<number, number>();
  const stack: Array<{ ch: string; index: number }> = [];
  const issues: Array<{ index: number; message: string }> = [];
  const closers: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  for (let i = 0; i < stripped.length; i += 1) {
    const ch = stripped[i];
    if (ch === '(' || ch === '[' || ch === '{') {
      stack.push({ ch, index: i });
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      const top = stack.pop();
      if (!top || top.ch !== closers[ch]) {
        issues.push({ index: i, message: `Unexpected '${ch}'` });
        if (!top) continue;
        // recover: put back if it does not match at all
        stack.push(top);
        continue;
      }
      pairs.set(top.index, i);
    }
  }
  for (const open of stack) {
    issues.push({ index: open.index, message: `Unclosed '${open.ch}'` });
  }
  return { pairs, issues };
}

/** Delimiters must balance, in the right order, inside a single file. */
export function checkDelimiters(path: string, code: string): LintIssue[] {
  const stripped = stripStringsAndComments(code);
  const { issues } = matchDelimiters(stripped);
  return issues.map((issue) => ({
    file: path,
    line: lineOf(stripped, issue.index),
    rule: 'unbalanced-delimiter' as const,
    severity: 'error' as const,
    message: issue.message,
  }));
}

/** Reads the identifier ending at `index` (inclusive), walking backwards. */
function identifierBefore(text: string, index: number): string | null {
  let i = index;
  while (i >= 0 && /\s/.test(text[i])) i -= 1;
  if (i < 0 || !IDENT_CHAR.test(text[i])) return null;
  let end = i;
  while (i >= 0 && IDENT_CHAR.test(text[i])) i -= 1;
  return text.slice(i + 1, end + 1);
}

/**
 * Determines which `return@label` targets a lambda opened at `braceIndex` legitimately offers.
 *
 * Kotlin's rule: the implicit label of a lambda is the name of the function it is passed to,
 * whether it is a trailing lambda (`composed { }`) or a named/positional argument
 * (`OutlinedButton(onClick = { return@OutlinedButton })`). Explicit `name@ { }` labels also apply.
 */
function resolveLambdaLabels(stripped: string, braceIndex: number, pairs: Map<number, number>): Set<string> {
  const labels = new Set<string>();
  let i = braceIndex - 1;
  while (i >= 0 && /\s/.test(stripped[i])) i -= 1;
  if (i < 0) return labels;

  // `name@ { … }`
  if (stripped[i] === '@') {
    const explicit = identifierBefore(stripped, i - 1);
    if (explicit) labels.add(explicit);
    return labels;
  }

  // `foo { }` — trailing lambda: the identifier directly before the brace is the call name.
  if (IDENT_CHAR.test(stripped[i])) {
    const immediate = identifierBefore(stripped, i);
    if (immediate) labels.add(immediate);
  }

  // `Call(named = { … })` — the implicit label is the enclosing call's name.
  // Find the nearest unmatched '(' before this brace.
  let depth = 0;
  for (let j = i; j >= 0; j -= 1) {
    const ch = stripped[j];
    if (ch === ')' || ch === ']' || ch === '}') depth += 1;
    else if (ch === '(' || ch === '[' || ch === '{') {
      if (depth === 0 && ch === '(') {
        const callName = identifierBefore(stripped, j - 1);
        if (callName) labels.add(callName);
        break;
      }
      depth -= 1;
    }
  }
  return labels;
}

interface ScopeAnalysis {
  scopes: BraceScope[];
  pairs: Map<number, number>;
  stripped: string;
  delimiterIssues: Array<{ index: number; message: string }>;
}

function analyzeScopes(stripped: string): ScopeAnalysis {
  const { pairs, issues } = matchDelimiters(stripped);
  const scopes: BraceScope[] = [];

  for (const [start, end] of pairs.entries()) {
    if (stripped[start] !== '{') continue;
    scopes.push({
      start,
      end,
      labels: resolveLambdaLabels(stripped, start, pairs),
      decls: new Set<string>(),
    });
  }
  // innermost-first lookup later; sort by span size ascending
  scopes.sort((a, b) => a.end - a.start - (b.end - b.start));
  return { scopes, pairs, stripped, delimiterIssues: issues };
}

function enclosingScopes(analysis: ScopeAnalysis, index: number): BraceScope[] {
  return analysis.scopes.filter((s) => index > s.start && index < s.end);
}

/**
 * `return@label` must name a lambda that actually encloses the statement.
 * Kotlin rejects `return@Button` inside `Modifier.clickable { }` — a bug this generator has
 * shipped before, because the label was hardcoded per widget type instead of derived.
 */
export function checkReturnLabels(path: string, code: string): LintIssue[] {
  const analysis = analyzeScopes(stripStringsAndComments(code));
  const { stripped } = analysis;
  const issues: LintIssue[] = [];
  const returnRe = /return@([A-Za-z_][A-Za-z0-9_]*)/g;
  let m: RegExpExecArray | null;

  while ((m = returnRe.exec(stripped)) !== null) {
    const label = m[1];
    // `fun foo() = Unit` style returns from named functions are handled by the labelled check
    // below; a `return@` can only target a lambda.
    const frames = enclosingScopes(analysis, m.index);
    const ok = frames.some((f) => f.labels.has(label));
    if (ok) continue;

    const nearest = frames.length > 0 ? [...frames[0].labels].join(' / ') : 'none';
    issues.push({
      file: path,
      line: lineOf(stripped, m.index),
      rule: 'return-label',
      severity: 'error',
      message: `return@${label} has no enclosing lambda labelled '${label}' (available: ${nearest}) — Kotlin will not compile this`,
    });
  }
  return issues;
}

/**
 * Generated *state* declarations — `var x by remember { … }` — are the ones that must be unique.
 * Ordinary locals (`val prefs = …` in two sibling functions) are perfectly legal and are not our
 * business here; tracking them needs a real parser, and pretending otherwise produces noise that
 * makes the gate worthless.
 *
 * Uniqueness is checked per brace depth, which is enough to tell "same composable body" from
 * "two sibling functions".
 */
const STATE_DECL_RE = /(?:^|[\s;{])(?:var|val)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?::[^=\n]+?)?\s*by\s+remember/g;

interface StateDecl {
  name: string;
  index: number;
  depth: number;
}

function braceDepthAt(stripped: string, index: number): number {
  let depth = 0;
  for (let i = 0; i < index && i < stripped.length; i += 1) {
    const ch = stripped[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') depth = Math.max(0, depth - 1);
  }
  return depth;
}

function collectStateDeclarations(stripped: string): StateDecl[] {
  const out: StateDecl[] = [];
  let m: RegExpExecArray | null;
  STATE_DECL_RE.lastIndex = 0;
  while ((m = STATE_DECL_RE.exec(stripped)) !== null) {
    out.push({ name: m[1], index: m.index, depth: braceDepthAt(stripped, m.index) });
  }
  return out;
}

/** Every identifier ever bound by `val`/`var`/`fun` — used only as a "was it declared" set. */
function collectDeclaredNames(stripped: string): Set<string> {
  const names = new Set<string>();
  const re = /(?:^|[\s;{(=])(?:val|var|fun)\s+(?:<[^>]*>\s*)?([A-Za-z_][A-Za-z0-9_]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(stripped)) !== null) names.add(m[1]);
  const paramRe = /\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*->/g;
  while ((m = paramRe.exec(stripped)) !== null) names.add(m[1]);
  return names;
}

/**
 * The generator names its own state by convention (`visible_<id>`, `text_<id>`, `input_<id>`).
 * If a block references one of those for an element that never declared it, the export is broken.
 */
export function checkGeneratedSymbols(
  path: string,
  code: string,
  elementIds: string[],
): LintIssue[] {
  const stripped = stripStringsAndComments(code);
  const declared = collectDeclaredNames(stripped);
  const issues: LintIssue[] = [];
  // `checked_`/`selected_`/`value_` were the pre-binding names. Kept in the list so a project
  // exported before P1.1 still lints, and so a hand-written block that still guesses an old
  // identifier is caught instead of silently producing Kotlin that does not compile.
  const prefixes = ['visible_', 'text_', 'input_', 'checked_', 'selected_', 'value_'] as const;

  for (const prefix of prefixes) {
    const checkedSymbols = new Set<string>();
    for (const id of elementIds) {
      const sanitized = id.replace(/[^A-Za-z0-9_]/g, '_');
      const candidates = sanitized && sanitized !== id ? [id, sanitized] : [id];
      for (const candidate of candidates) {
        const symbol = `${prefix}${candidate}`;
        if (checkedSymbols.has(symbol)) continue;
        checkedSymbols.add(symbol);
        const re = new RegExp(`(^|[^A-Za-z0-9_])${escapeRe(symbol)}([^A-Za-z0-9_]|$)`, 'm');
        const hit = re.exec(stripped);
        if (!hit) continue;
        if (declared.has(symbol)) continue;
        const offset = hit.index + hit[1].length;
        issues.push({
          file: path,
          line: lineOf(stripped, offset),
          rule: 'unknown-symbol',
          severity: 'error',
          message: `${symbol} is referenced but never declared — a block targets an element whose state is not emitted`,
        });
      }
    }
  }
  return issues;
}

/**
 * The real defect this catches: the same generated `var … by remember` emitted twice, which makes
 * the file fail to compile ("Conflicting declarations"). It is exactly what happens when two blocks
 * both request state for the same element.
 */
export function checkDuplicateDeclarations(path: string, code: string): LintIssue[] {
  const stripped = stripStringsAndComments(code);
  const decls = collectStateDeclarations(stripped);
  const issues: LintIssue[] = [];
  const seen = new Map<string, StateDecl>();

  for (const decl of decls) {
    const key = `${decl.depth}::${decl.name}`;
    const previous = seen.get(key);
    if (previous) {
      issues.push({
        file: path,
        line: lineOf(stripped, decl.index),
        rule: 'duplicate-declaration',
        severity: 'error',
        message: `'${decl.name}' is declared twice at the same nesting level (first on line ${lineOf(stripped, previous.index)}) — conflicting declarations`,
      });
      continue;
    }
    seen.set(key, decl);
  }
  return issues;
}

/**
 * An event handler with a configured block must not compile down to `{ }`.
 *
 * Reported as a *warning* on purpose: decorative elements legitimately emit
 * `onClick = { }`, and the file text alone cannot tell the two cases apart. Warnings are surfaced
 * in the export dock (where the author sees them in context), not used as a CI gate.
 */
export function checkEmptyHandlers(path: string, code: string): LintIssue[] {
  const stripped = stripStringsAndComments(code);
  const issues: LintIssue[] = [];
  const re = /on[A-Z][A-Za-z]*\s*=\s*\{\s*\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(stripped)) !== null) {
    issues.push({
      file: path,
      line: lineOf(stripped, m.index),
      rule: 'empty-handler',
      severity: 'warning',
      message: 'Event handler is empty; a block was likely dropped because its parameters are unset',
    });
  }
  return issues;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface LintOptions {
  /** Element ids that exist in the project, used to validate generated symbol names. */
  elementIds?: string[];
  /**
   * Resource names the export declares in `strings.xml`. When given, every `R.string.<name>` reference
   * is checked against it and every name against Android's rules — the P1.4 equivalent of
   * `elementIds` for identifiers.
   */
  declaredStrings?: string[];
  /** Also return warnings (default: errors only). */
  includeWarnings?: boolean;
  /**
   * Run the project-aware rules. `symbols` validates generated state names, which is the strongest
   * signal that a block was dropped or silently mis-emitted.
   */
  rules?: {
    delimiters?: boolean;
    returnLabels?: boolean;
    duplicates?: boolean;
    emptyHandlers?: boolean;
    symbols?: boolean;
    strings?: boolean;
  };
}

/** Runs every structural rule over a set of emitted files. */
/**
 * String-resource rules (P1.4).
 *
 * Two failure modes, both silent until the app crashes or shows a raw key:
 *   - a `R.string.<name>` the export never declares (typo, or a widget that registered into a different
 *     registry) — `aapt` fails the build, and the message names the file;
 *   - a declared resource whose name is not Android-legal — `aapt` rejects it at build time with a much
 *     worse message, and a name starting with a digit is a classic.
 */
export function checkStringResources(
  path: string,
  code: string,
  declared: Set<string>,
): LintIssue[] {
  const issues: LintIssue[] = [];
  const referenced = [...code.matchAll(/R\.string\.([A-Za-z0-9_]+)/g)];
  const seen = new Set<string>();
  for (const match of referenced) {
    const name = match[1];
    if (declared.has(name) || seen.has(name)) continue;
    seen.add(name);
    issues.push({
      file: path,
      line: lineOf(code, match.index ?? 0),
      rule: 'undeclared-string',
      severity: 'error',
      message: `R.string.${name} is referenced but missing from strings.xml`,
    });
  }
  return issues;
}

/** Android resource-name rules, checked once per declared string. */
export function checkStringNames(declared: string[]): LintIssue[] {
  const issues: LintIssue[] = [];
  for (const name of declared) {
    if (!/^[a-z][a-z0-9_]*$/.test(name)) {
      issues.push({
        file: 'app/src/main/res/values/strings.xml',
        line: 1,
        rule: 'invalid-string-name',
        severity: 'error',
        message: `"${name}" is not a valid Android resource name (use [a-z0-9_], starting with a letter)`,
      });
    }
  }
  return issues;
}

export function lintEmittedFiles(
  files: EmittedFileLike[],
  options: LintOptions = {},
): LintIssue[] {
  const rules = {
    delimiters: true,
    returnLabels: true,
    duplicates: true,
    emptyHandlers: true,
    symbols: true,
    strings: true,
    ...options.rules,
  };
  const issues: LintIssue[] = [];
  // The declared set comes from the same export, so "referenced but not declared" is decidable here
  // without a second run — which is the whole reason `strings.xml` is generated from the registry.
  const declaredStrings = options.declaredStrings ? new Set(options.declaredStrings) : null;
  if (declaredStrings) issues.push(...checkStringNames(options.declaredStrings ?? []));

  for (const file of files) {
    if (file.binaryBase64) continue;
    if (!file.path.endsWith('.kt') && !file.path.endsWith('.kts')) continue;

    if (rules.delimiters) issues.push(...checkDelimiters(file.path, file.code));
    if (rules.returnLabels) issues.push(...checkReturnLabels(file.path, file.code));
    if (rules.duplicates) issues.push(...checkDuplicateDeclarations(file.path, file.code));
    if (rules.emptyHandlers) issues.push(...checkEmptyHandlers(file.path, file.code));
    if (rules.symbols && options.elementIds && options.elementIds.length > 0) {
      issues.push(...checkGeneratedSymbols(file.path, file.code, options.elementIds));
    }
    if (rules.strings && declaredStrings) {
      issues.push(...checkStringResources(file.path, file.code, declaredStrings));
    }
  }

  return options.includeWarnings ? issues : issues.filter((i) => i.severity === 'error');
}

/** Compact, human-readable report for the export gate and console output. */
export function formatLintIssues(issues: LintIssue[], limit = 20): string {
  if (issues.length === 0) return '';
  const shown = issues.slice(0, limit);
  const lines = shown.map(
    (i) => `  ${i.severity === 'error' ? '✗' : '!'} ${i.file}:${i.line} [${i.rule}] ${i.message}`,
  );
  if (issues.length > shown.length) {
    lines.push(`  … and ${issues.length - shown.length} more`);
  }
  return lines.join('\n');
}
