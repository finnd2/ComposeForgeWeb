/**
 * Two-way state binding — the single resolver.
 *
 * Before this module, codegen invented identifiers: `input_<elementId>` for text fields,
 * `text_<elementId>` for mutable labels, `visible_<elementId>` for visibility. The UI had to know
 * those names to wire logic to them, which meant **renaming an element silently broke the generated
 * Kotlin** — the emit side and the block side disagreed about what the variable was called.
 *
 * Now there is exactly one function that answers "how does this element read and write its state",
 * and nothing else may invent a name. That rule is what makes the binding model hold at 300 blocks.
 *
 * Two kinds of binding:
 *
 * | kind  | who owns the value | Kotlin |
 * | ----- | ------------------ | ------ |
 * | local | the composable     | `var input_x by rememberSaveable { mutableStateOf("") }` |
 * | state | `AppState`         | `appState.email` (read), `appState.email = it` (write) |
 *
 * `local` used to be `remember { mutableStateOf(…) }`, so typed input died on rotation and on
 * navigation. `rememberSaveable` fixes that for the unbound case; the bound case no longer needs it
 * because the value lives in `AppState` and survives everything.
 */
import {
  isListType,
  type Element,
  type Project,
  type StateVar,
  type StateVarType,
} from './model';

/** Which widgets can carry a binding at all, and to which state types. */
export const BINDABLE_TYPES = [
  'textfield',
  'switch',
  'checkbox',
  'slider',
  'chip',
  'radiogroup',
] as const;

export type BindableType = (typeof BINDABLE_TYPES)[number];

/** State types a widget accepts. A text field cannot write into a `Boolean`, and pretending it can
 *  produces Kotlin that compiles and misbehaves — so the mismatch is a validation error instead. */
const COMPATIBLE: Record<BindableType, StateVarType[]> = {
  textfield: ['String'],
  switch: ['Boolean'],
  checkbox: ['Boolean'],
  slider: ['Int', 'Float'],
  chip: ['String', 'Boolean'],
  radiogroup: ['String', 'Int'],
};

export function isBindable(type: string): boolean {
  return (BINDABLE_TYPES as readonly string[]).includes(type);
}

export function compatibleStateTypes(elementType: string): StateVarType[] {
  return isBindable(elementType) ? COMPATIBLE[elementType as BindableType] : [];
}

/**
 * Derived variable names the exporter creates for its own bookkeeping.
 *
 * These are **not** widget bindings: `visible_<id>` exists because a logic block toggles visibility,
 * and `text_<id>` because a `setText` block writes into a text element. They have to stay in sync
 * between the declaration site in `kotlinExporter` and every read/write site, which is exactly the
 * bug class this module exists to remove — so both names come from here.
 */
export const derivedNames = {
  /** Set by toggle/show/hide blocks; declared by the exporter's state pass. */
  visible: (elId: string) => `visible_${sanitizeKotlinIdentifier(elId)}`,
  /** Set by setText blocks on non-input widgets; declared by the exporter's state pass. */
  text: (elId: string) => `text_${sanitizeKotlinIdentifier(elId)}`,
};

/**
 * Marks an element whose text is written by a `setText` block.
 *
 * Set by the exporter (which owns target analysis) so the resolver can return the exporter's own
 * `text_<id>` variable instead of inventing a second one.
 */
const derivedTextTargets = new WeakSet<Element>();

export function markDerivedTextTarget(el: Element): void {
  derivedTextTargets.add(el);
}

function isDerivedTextTarget(el: Element): boolean {
  return derivedTextTargets.has(el);
}

export interface Binding {
  kind: 'local' | 'state';
  /** Kotlin expression that reads the current value. */
  read: string;
  /** Kotlin expression that writes a value — use `writeExpr('it')` in callbacks. */
  writeExpr: (next: string) => string;
  /** Kotlin declaration lines to place in the composable's state block (empty for `state`). */
  decl: string[];
  /** The state variable name for `kind: 'state'`. */
  stateName?: string;
  /** Validation problems with this binding (missing variable, type mismatch). */
  problems: string[];
}

/**
 * The local variable name for an element.
 *
 * Deliberately *not* exported for general use: emitters go through `resolveBinding`, and blocks go
 * through `resolveBinding` too. Keeping the naming rule private is what prevents the old class of
 * "UI knows the generated name" bugs from coming back.
 */
function localVarName(el: Element): string {
  // Element ids are document identifiers and may contain dashes (widget types like `lazy-list` produce
  // ids like `w_lazy-list`); a dash is not legal in a Kotlin identifier. The lint caught this as
  // "referenced but never declared" — which is exactly what it looks like to the compiler too.
  return `input_${sanitizeKotlinIdentifier(el.id)}`;
}

/** Mirrors `kIdent` in the emitter: strip to `[A-Za-z0-9_]`, never start with a digit. */
export function sanitizeKotlinIdentifier(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_]/g, '_');
  if (!cleaned) return 'value';
  return /^\d/.test(cleaned) ? `_${cleaned}` : cleaned;
}

/** Strips the `appState.` prefix; returns `''` when the binding is malformed. */
export function boundStateName(bind: string | undefined): string {
  const raw = (bind ?? '').trim();
  if (!raw) return '';
  if (!raw.startsWith('appState.')) return '';
  return raw.slice('appState.'.length).trim();
}

/** Kotlin declaration for local widget state, honouring the saveable flag and the seed value. */
function localDeclaration(
  name: string,
  rememberFn: 'remember' | 'rememberSaveable',
  type: StateVarType,
  initialExpr: string | undefined,
): string {
  const seed = initialExpr ?? initialStateExpr(undefined, type);
  // Int needs `mutableIntStateOf` only when the initialiser is an Int literal; keep `mutableStateOf`
  // for everything else so the emitted line stays type-safe without inference surprises.
  return `var ${name} by ${rememberFn} { mutableStateOf(${seed}) }`;
}

function findStateVar(project: Project, name: string): StateVar | undefined {
  return project.sharedState.find((sv) => sv.name === name);
}

/** Initial Kotlin expression for a state variable, used when a local binding needs a seed value. */
function initialStateExpr(sv: StateVar | undefined, type: StateVarType): string {
  if (sv) {
    const raw = (sv.initial ?? '').trim();
    if (raw) return raw;
  }
  switch (type) {
    case 'Boolean':
      return 'false';
    case 'Int':
      return '0';
    case 'Float':
      return '0f';
    case 'List<String>':
    case 'List<Record>':
      return 'mutableStateListOf()';
    default:
      return '""';
  }
}

/**
 * Resolves how an element stores its value.
 *
 * `fallbackType` is the local type to use when the element is unbound (e.g. `String` for a text
 * field). Unbound widgets keep their previous behaviour, which is why the golden diff for P1.1 is
 * limited to `remember` → `rememberSaveable`.
 */
export function resolveBinding(
  el: Element,
  project: Project,
  fallbackType: StateVarType = 'String',
  /**
   * Overrides the seed value of an unbound widget. Needed because a slider starts at `0.5f` and a
   * checked switch at `true`; without it every unbound widget would start at the type default and
   * the studio preview and the generated app would disagree on first frame.
   */
  initialLocalExpr?: string,
): Binding {
  const bind = (el.props.bind ?? '').trim();

  if (!bind) {
    // A text element targeted by a `setText` block already has a `text_<id>` variable owned by the
    // exporter. Writing to a *different* local here would emit code that references an undeclared
    // name — the exact failure that renaming an element used to cause, reintroduced from the other
    // side. So the derived variable is the binding for that element.
    if (fallbackType === 'String' && el.type !== 'textfield' && isDerivedTextTarget(el)) {
      const derived = derivedNames.text(el.id);
      return {
        kind: 'local',
        read: derived,
        writeExpr: (next) => `${derived} = ${next}`,
        decl: [],
        problems: [],
      };
    }
    const name = localVarName(el);
    const saveable = el.props.bindSaveable !== false;
    const rememberFn = saveable ? 'rememberSaveable' : 'remember';
    return {
      kind: 'local',
      read: name,
      writeExpr: (next) => `${name} = ${next}`,
      decl: [localDeclaration(name, rememberFn, fallbackType, initialLocalExpr)],
      problems: [],
    };
  }

  const stateName = boundStateName(bind);
  if (!stateName) {
    // Malformed: `bind` must be `appState.<name>`. Fall back to local so the output stays valid, and
    // report it — a silent fallback would hide a broken binding forever.
    const name = localVarName(el);
    return {
      kind: 'local',
      read: name,
      writeExpr: (next) => `${name} = ${next}`,
      decl: [localDeclaration(name, 'rememberSaveable', fallbackType, initialLocalExpr)],
      problems: [
        `Element "${el.name}": binding "${bind}" is not of the form "appState.<name>" — falling back to local state.`,
      ],
    };
  }

  const sv = findStateVar(project, stateName);
  const problems: string[] = [];

  if (!sv) {
    problems.push(
      `Element "${el.name}" is bound to "${bind}", but the project has no state variable named "${stateName}".`,
    );
  } else {
    const allowed = compatibleStateTypes(el.type);
    if (allowed.length > 0 && !allowed.includes(sv.type)) {
      problems.push(
        `Element "${el.name}" (${el.type}) cannot bind to "${stateName}" of type ${sv.type}; ` +
          `compatible types: ${allowed.join(', ')}.`,
      );
    }
  }

  const read = `appState.${stateName}`;
  return {
    kind: 'state',
    read,
    writeExpr: (next) => `${read} = ${next}`,
    decl: [],
    stateName,
    problems,
  };
}

/**
 * Kotlin line declaring a project state variable inside `AppState`.
 *
 * Lives here (next to the binding resolver) so the declaration and the read/write expressions are
 * written from one place; list types need `mutableStateListOf`, not `mutableStateOf`.
 */
export function stateVarDeclaration(sv: StateVar): string {
  const name = sv.name.replace(/[^A-Za-z0-9_]/g, '_');
  if (isListType(sv.type)) {
    if (sv.type === 'List<String>') {
      return `    val ${name}: SnapshotStateList<String> = mutableStateListOf()`;
    }
    return `    val ${name}: SnapshotStateList<Record> = mutableStateListOf()`;
  }
  const initial = (sv.initial ?? '').trim() || defaultForType(sv.type);
  return `    var ${name}: ${sv.type} by mutableStateOf(${initial})`;
}

function defaultForType(type: StateVarType): string {
  switch (type) {
    case 'Boolean':
      return 'false';
    case 'Int':
      return '0';
    case 'Float':
      return '0f';
    default:
      return '""';
  }
}

/**
 * Validation helper: every problem across the project, for `validate.ts`.
 * Returns human-readable messages so the export gate can show them directly.
 */
export function bindingProblems(project: Project): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const screen of project.screens) {
    for (const el of screen.elements) {
      if (!isBindable(el.type)) {
        if ((el.props.bind ?? '').trim()) {
          problems.push(
            `Element "${el.name}" (${el.type}) has a binding but this widget type cannot hold state; remove the binding.`,
          );
        }
        continue;
      }
      for (const problem of resolveBinding(el, project).problems) {
        if (seen.has(problem)) continue;
        seen.add(problem);
        problems.push(problem);
      }
    }
  }
  return problems;
}
