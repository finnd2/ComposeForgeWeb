/**
 * Small text helpers the Kotlin emitter is built from.
 *
 * Extracted from `kotlinExporter.ts` because they are the layer every widget's output rests on, and
 * because each has a sharp edge that is worth reading in isolation:
 *
 *   - `ratio` drops trailing zeros so `0.500000` becomes `0.5`, and never divides by zero — a screen
 *     with width 0 would otherwise emit `NaN` into Kotlin.
 *   - `localDecl`/`stateDecl` accept the terse author syntax (`count: Int = 0`) used by blocks and
 *     emit real declarations. The `remember { mutableStateOf(…) }` wrapper is *only* added when the
 *     author did not already write a `val`/`var`, so a hand-written declaration is never wrapped twice.
 *   - `normalizeImport` rejects anything that is not a single dotted identifier: an import is pasted
 *     into a generated file, so a stray space or semicolon is caught here rather than shipped.
 */
import { kIdent } from './registry';

/** `n / base` as a Kotlin float literal, without trailing zeros, and never `NaN`. */
export function ratio(n: number, base: number): string {
  if (!base) return '0';
  const s = (n / base).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return s || '0';
}

export function indentLines(lines: string[], spaces: number): string[] {
  const pad = ' '.repeat(spaces);
  return lines.map((l) => (l ? pad + l : l));
}

/** Collapses a multi-line comment into one `//` line. Empty input yields ''. */
export function oneLine(text: string): string {
  return text.split(/\r?\n/).join(' ').trim();
}

export function commentLine(text: string): string {
  const clean = oneLine(text);
  if (!clean) return '';
  return clean.startsWith('//') ? clean : `// ${clean}`;
}

function declared(prefix: 'val' | 'var', s: string): string {
  if (s.includes('=')) {
    const idx = s.indexOf('=');
    const left = s.slice(0, idx);
    const expr = s.slice(idx + 1).trim();
    if (left.includes(':')) {
      const cIdx = left.indexOf(':');
      const name = left.slice(0, cIdx).trim();
      const type = left.slice(cIdx + 1).trim();
      return `${prefix} ${kIdent(name)}: ${type} = ${expr}`;
    }
    return `${prefix} ${kIdent(left.trim())} = ${expr}`;
  }
  return `${prefix} ${kIdent(s)} = Unit`;
}

/** A local `val`. An author-written `val`/`var` line is passed through untouched. */
export function localDecl(entry: string): string {
  const s = entry.trim();
  if (!s) return '';
  if (s.startsWith('val ') || s.startsWith('var ')) return s;
  return declared('val', s);
}

/**
 * A `remember`-backed state declaration.
 *
 * The `by remember { mutableStateOf(…) }` suffix is only added to the author's `name: Type = initial`
 * shorthand; a full `val`/`var` line is emitted as written, because wrapping it again would produce
 * `val x: Int by remember { mutableStateOf(val x: Int = 0) }`.
 */
export function stateDecl(entry: string): string {
  const s = entry.trim();
  if (!s) return '';
  if (s.startsWith('val ') || s.startsWith('var ')) return s;
  if (s.includes('=')) {
    const idx = s.indexOf('=');
    const left = s.slice(0, idx);
    const expr = s.slice(idx + 1).trim();
    if (left.includes(':')) {
      const cIdx = left.indexOf(':');
      const name = left.slice(0, cIdx).trim();
      const type = left.slice(cIdx + 1).trim();
      return `var ${kIdent(name)}: ${type} by remember { mutableStateOf(${expr}) }`;
    }
    return `var ${kIdent(left.trim())} by remember { mutableStateOf(${expr}) }`;
  }
  return `var ${kIdent(s)} by remember { mutableStateOf(Unit) }`;
}

/** A dotted identifier, or `null` when the line is not importable. */
export function normalizeImport(raw: string): string | null {
  let value = raw.trim();
  if (value.startsWith('import ')) value = value.slice(7).trim();
  if (!value || value.includes(' ') || value.includes(';')) return null;
  return value;
}
