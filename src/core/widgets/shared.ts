/**
 * Emitter primitives shared by widgets, blocks and the exporter.
 *
 * Split out of the former single `registry.ts`. The public surface is unchanged: `registry.ts`
 * re-exports all of it, so importers and the golden snapshots are unaffected.
 */
import type { Block, Element, ElementProps, Project, Screen } from '../model';
import { isExternalHttpUrl } from '../mediaStore';
import { isPluginEnabled } from '../plugins';

export interface BlockFragment {
  imports: string[];
  state: string[];
  locals: string[];
  event: string[];
  ui: string[];
  prelude: string[];
  /**
   * The block may bail out of the event handler before later blocks run (`validate_input`).
   *
   * The handler body is then wrapped in `run { … }` by the exporter and the block emits
   * `return@run`. This is deliberately widget-agnostic: a `Button` gets its lambda, an
   * `OutlinedButton` gets its own, a `FloatingActionButton` has no named lambda at all, and a
   * `listitem` uses `Modifier.clickable` — hardcoding a receiver label broke every one of those.
   */
  earlyExit: boolean;
}

export function emptyFragment(partial: Partial<BlockFragment> = {}): BlockFragment {
  return {
    imports: partial.imports ?? [],
    state: partial.state ?? [],
    locals: partial.locals ?? [],
    event: partial.event ?? [],
    ui: partial.ui ?? [],
    prelude: partial.prelude ?? [],
    earlyExit: partial.earlyExit ?? false,
  };
}

export interface EmitContextLike {
  project: Project;
  screen: Screen;
  /**
   * Per-element emit context, available only while an element's bindings are resolved.
   * Binding slots need the project (to look up state variables) before the screen-level context exists.
   */
  element?: Element;
  routes: Record<string, string>;
  byId: Record<string, Element>;
  media: Record<string, string>;
  extraImports: Set<string>;
  inContainer?: boolean;
  d(n: number, el?: Element | null, axis?: 'x' | 'y'): string;
  sp(n: number, el?: Element | null): string;
  modifier(el: Element): string;
  textExpr(el: Element): string;
  /**
   * A user-visible string as a Kotlin *string* expression: `stringResource(R.string.…)` when the value
   * can live in `strings.xml`, otherwise the literal. The exporter decides once, so no widget has to
   * know about resources — and a widget added later cannot forget to.
   */
  stringExpr(value: string, el?: Element | null, field?: string): string;
  /** A string list entry (`items` on a nav bar, chips, radio group) as a Kotlin string expression. */
  itemExpr(value: string, el: Element | null, field: string, index: number): string;
  /**
   * The export's string registry, for the rare block that needs a shared key rather than a
   * per-element one (a fixed "OK" action label). Blocks should prefer `stringExpr`.
   */
  stringRegistry: { registerShared(value: string, comment: string): string };
  eventLines(el: Element): string[];
  clickLines(el: Element, indent?: string): string[];
  callback(el: Element, name: string, assign: string): string[];
}

export interface WidgetDef {
  type: string;
  label: string;
  category: string;
  w: number;
  h: number;
  props: Partial<ElementProps>;
  fields: string[];
  event: string;
  acceptsText: boolean;
  emit: (el: Element, c: EmitContextLike) => string[];
  /**
   * Local state declaration for an *unbound* widget.
   *
   * Replaced the older `state` slot, which hardcoded `remember { … }` and therefore lost typed input
   * on rotation. `varName` is resolved by `core/bindings.ts` so the naming rule lives in one place.
   */
  state?: (el: Element, c: EmitContextLike) => string[];
  /**
   * Per-field editor overrides for the inspector.
   *
   * Omitted keys fall back to the property's *kind* (`core/fieldMeta.ts`), so most widgets declare
   * nothing. A widget only appears here when the generic control is wrong for it: a slider's `value`
   * is a 0–100 range, a bottom bar's `value` is an index into its labels.
   *
   * This replaced an `element.type === …` ladder in the inspector — the kind of coupling that made
   * "add a widget" mean "edit a 500-line component and hope".
   */
  fieldEditors?: Record<string, import('../fieldMeta').FieldEditor | true>;
  /** Widget-owned bounds/options for the editors above (e.g. a range max, or select options). */
  fieldOptions?: Record<
    string,
    { min?: number; max?: number; options?: Array<{ value: string; label: string }> }
  >;
  /**
   * Declarative state slot. When present, the exporter asks `core/bindings.ts` how to store the
   * value, so a bound widget emits `appState.<name>` and an unbound one emits a saveable local.
   */
  binding?: {
    /** Local state type when the element is unbound. */
    type: 'String' | 'Boolean' | 'Int' | 'Float';
    /** Initial expression for the saveable local state (Kotlin). */
    initial: (el: Element) => string;
  };
}

export interface BlockDef {
  type: string;
  label: string;
  category: string;
  description: string;
  defaults: Record<string, string>;
  eventOnly: boolean;
  emit?: (block: Block, el: Element, ctx: EmitContextLike, payload: string | null) => BlockFragment;
}

export function kstr(s: string): string {
  const escaped = s
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/\n/g, '\\n');
  return `"${escaped}"`;
}

/**
 * Emits a Kotlin string literal while preserving `${appState.<ident>}` (or `${<knownState>}`)
 * interpolations for live shared-state text bindings.
 */
export function kTextTemplate(s: string, knownStates: string[]): string {
  if (!s.includes('${') || knownStates.length === 0) return kstr(s);
  const known = new Set(knownStates.map((n) => kIdent(n)));
  const tokenRe = /\$\{\s*(?:appState\.)?([A-Za-z_][A-Za-z0-9_]*)\s*\}/g;
  let result = '';
  let lastIndex = 0;
  let matchedAny = false;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(s)) !== null) {
    const ident = kIdent(m[1]);
    if (!known.has(ident)) continue;
    matchedAny = true;
    const before = s.slice(lastIndex, m.index);
    result += before
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\$/g, '\\$')
      .replace(/\n/g, '\\n');
    result += `\${appState.${ident}}`;
    lastIndex = m.index + m[0].length;
  }
  if (!matchedAny) return kstr(s);
  result += s
    .slice(lastIndex)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/\n/g, '\\n');
  return `"${result}"`;
}

export function kColor(c: string): string {
  const m = c.trim().match(/^#?([0-9a-fA-F]{6})$/);
  return m ? `Color(0xFF${m[1].toUpperCase()})` : 'Color.Transparent';
}

export function kNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function kIdent(s: string): string {
  const r = s.replace(/[^A-Za-z0-9_]/g, '_') || 'value';
  return /^\d/.test(r) ? `v_${r}` : r;
}

export function kConstName(s: string): string {
  const r = s
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return !r || /^\d/.test(r) ? `A_${r}` : r;
}

export function kPascal(s: string): string {
  const r = s
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.slice(0, 1).toUpperCase() + w.slice(1))
    .join('');
  return !r || /^\d/.test(r) ? `S${r}` : r;
}

export function routeOf(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'screen'
  );
}

export function safePackage(name: string): string {
  const parts: string[] = [];
  for (const raw of (name || 'com.example.composeforge').split('.')) {
    let part = raw.replace(/[^A-Za-z0-9_]/g, '_');
    if (!part) continue;
    if (/^\d/.test(part)) part = `app_${part}`;
    parts.push(part);
  }
  return parts.join('.') || 'com.example.composeforge';
}
