import {
  createEmptyPluginConfig,
  normalizeProjectPlugins,
  type ProjectPluginConfig,
} from './plugins';
import {
  createDefaultMotion,
  createDefaultScreenTransition,
  normalizeElementMotion,
  normalizeScreenTransition,
  type ElementMotion,
  type ScreenTransition,
} from './motion';
import {
  createDefaultTheme,
  normalizeProjectTheme,
  type AppTheme,
} from './theme';
import { CURRENT_SCHEMA_VERSION, migrateProject, type MigrationResult } from './migrations';

export type ScaleMode = 'inherit' | 'fixed' | 'proportional' | 'percent';
export type ProjectScaleMode = 'fixed' | 'proportional' | 'percent';
export type ConnAction =
  | 'navigate'
  | 'popBackStack'
  | 'navigateAndClear'
  | 'toggle'
  | 'show'
  | 'hide'
  | 'setText';
export type TextAlignMode = 'left' | 'center' | 'right';
/**
 * Persisted state types.
 *
 * Scalar types were the whole language until P1.1; `List<String>`/`List<Record>` are what make a real
 * list widget possible without hand-written Kotlin (P1.2 consumes them). Kept as a closed union
 * because every consumer — emitter, inspector, validator, preview — must handle each case explicitly.
 */
export type StateVarType = 'String' | 'Boolean' | 'Int' | 'Float' | 'List<String>' | 'List<Record>';

export const STATE_VAR_TYPES: StateVarType[] = [
  'String',
  'Boolean',
  'Int',
  'Float',
  'List<String>',
  'List<Record>',
];

export function isListType(type: StateVarType): boolean {
  return type === 'List<String>' || type === 'List<Record>';
}

/** Kotlin default expression for a state type when no initial value is provided. */
export function stateDefaultLiteral(type: StateVarType): string {
  switch (type) {
    case 'Boolean':
      return 'false';
    case 'Int':
      return '0';
    case 'Float':
      return '0f';
    case 'List<String>':
      return 'listOf()';
    case 'List<Record>':
      return 'listOf()';
    default:
      return '""';
  }
}

export interface ElementProps {
  text: string;
  bg: string;
  bgEnd?: string;
  gradientAngle?: number;
  fg: string;
  radius: number;
  elevation?: number;
  borderWidth?: number;
  borderColor?: string;
  opacity?: number;
  rotation?: number;
  fontSize: number;
  bold: boolean;
  align: TextAlignMode;
  placeholder: string;
  checked: boolean;
  value: number;
  hidden: boolean;
  src: string;
  srcName?: string;
  subtitle?: string;
  trailing?: string;
  icon?: string;
  items?: string;
  spacing?: number;
  padding?: number;
  /**
   * Two-way binding target for stateful widgets.
   *
   * `''` means local (unbound) state. `appState.<name>` binds to a project state variable. Storing the
   * *name* rather than a generated identifier is the whole point: renaming an element used to break
   * the emitted Kotlin because the codegen invented `input_<elementId>`.
   */
  bind?: string;
  /** Local-only state survives config changes via `rememberSaveable` when this is true. */
  bindSaveable?: boolean;
  [key: string]: unknown;
}

export const BASE_PROPS: ElementProps = {
  text: '',
  bg: '#6750A4',
  bgEnd: '',
  gradientAngle: 135,
  fg: '#FFFFFF',
  radius: 12,
  elevation: 0,
  borderWidth: 0,
  borderColor: '',
  opacity: 100,
  rotation: 0,
  fontSize: 16,
  bold: false,
  align: 'left',
  placeholder: '',
  checked: true,
  value: 50,
  hidden: false,
  src: '',
  subtitle: '',
  trailing: '',
  icon: '★',
  items: 'Option A,Option B,Option C',
  spacing: 8,
  padding: 12,
  bind: '',
  bindSaveable: true,
};

export const NAV_CONN_ACTIONS: ConnAction[] = ['navigate', 'popBackStack', 'navigateAndClear'];
export const CONN_ACTIONS: ConnAction[] = [
  'navigate',
  'popBackStack',
  'navigateAndClear',
  'toggle',
  'show',
  'hide',
  'setText',
];
export const SCALE_MODES: ScaleMode[] = ['inherit', 'fixed', 'proportional', 'percent'];

export function isNavAction(action: string): boolean {
  return action === 'navigate' || action === 'popBackStack' || action === 'navigateAndClear';
}

export interface Block {
  id: string;
  kind: 'prefab' | 'custom';
  type: string;
  comment: string;
  enabled: boolean;
  auto: boolean;
  params: Record<string, string>;
  code: string;
  imports: string[];
  locals: string[];
  state: string[];
  slot: 'event' | 'ui';
}

export interface StateVar {
  id: string;
  name: string;
  type: StateVarType;
  initial: string;
  persisted?: boolean;
}

export interface Element {
  id: string;
  type: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  actionId: string;
  props: ElementProps;
  scaleMode: ScaleMode;
  blocks: Block[];
  visibleWhen?: string;
  animations?: ElementMotion;
}

export interface Connection {
  id: string;
  from: string;
  action: ConnAction;
  targetScreen?: string;
  targetEl?: string;
  param?: string;
}

/**
 * A reusable component: a named subtree of elements with declared props.
 *
 * Instances reference the master by id (`type: 'component'`, `props.componentId`) and may override
 * text/media only. The emitter renders the master **once** as a `@Composable` and every instance calls
 * it — which is the difference between "the library scales" and "copy-paste by screen 8".
 *
 * Kept deliberately minimal: props are text/media overrides, not typed slots. That is enough to ship
 * components that behave identically in every target, and it is extensible without a model rewrite.
 */
export interface ComponentDef {
  id: string;
  name: string;
  /** Master subtree. Positions are relative to the component's own origin. */
  elements: Element[];
  w: number;
  h: number;
  /** Element ids inside the master that an instance may override. */
  overridable: string[];
}

export interface Screen {
  id: string;
  name: string;
  bg: string;
  elements: Element[];
  statusBarsPadding: boolean | null;
  scrollable?: boolean;
  transition?: ScreenTransition;
}

export interface Project {
  /**
   * Persisted document schema. Bumped by `core/migrations.ts`; a project without it is treated as
   * legacy v0 and migrated on load.
   */
  schemaVersion: number;
  name: string;
  packageName: string;
  scaleMode: ProjectScaleMode;
  device: { w: number; h: number };
  grid: number;
  startScreen: string;
  screens: Screen[];
  connections: Connection[];
  statusBarsPadding: boolean;
  sharedState: StateVar[];
  components: ComponentDef[];
  plugins: ProjectPluginConfig;
  theme: AppTheme;
  extensions: Record<string, unknown>;
}

export function uid(prefix: string): string {
  const bytes = new Uint8Array(2);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

export function cloneProject(p: Project): Project {
  return JSON.parse(JSON.stringify(p)) as Project;
}

export function createBlock(
  type: string,
  opts: Partial<Block> = {},
): Block {
  return {
    id: opts.id ?? uid('blk'),
    kind: opts.kind ?? 'prefab',
    type,
    comment: opts.comment ?? '',
    enabled: opts.enabled ?? true,
    auto: opts.auto ?? false,
    params: opts.params ? { ...opts.params } : {},
    code: opts.code ?? '',
    imports: opts.imports ? [...opts.imports] : [],
    locals: opts.locals ? [...opts.locals] : [],
    state: opts.state ? [...opts.state] : [],
    slot: opts.slot ?? 'event',
  };
}

function normalizeLines(value: unknown): string[] {
  if (typeof value === 'string') return value.split(/\r?\n/);
  if (Array.isArray(value)) return value.map((v) => String(v));
  return [];
}


/**
 * Tolerant component normaliser.
 *
 * Two invariants that matter more than shape tolerance:
 *   • component ids are unique (instances resolve by id, so a duplicate silently binds the wrong master),
 *   • `overridable` only names elements that actually exist inside the master.
 */
export function normalizeComponents(input: unknown): ComponentDef[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: ComponentDef[] = [];
  for (const raw of input) {
    const rc = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const id = String(rc.id || uid('cmp'));
    if (seen.has(id)) continue;
    seen.add(id);
    const elements = Array.isArray(rc.elements)
      ? (rc.elements as Record<string, unknown>[]).map((re) => normalizeElement(re))
      : [];
    const ids = new Set(elements.map((e) => e.id));
    const overridable = Array.isArray(rc.overridable)
      ? rc.overridable.map((v) => String(v)).filter((v) => ids.has(v))
      : [];
    out.push({
      id,
      name: String(rc.name || 'Komponente'),
      elements,
      w: Math.max(1, Number(rc.w ?? 200)),
      h: Math.max(1, Number(rc.h ?? 120)),
      overridable,
    });
  }
  return out;
}

/** Instances of a component anywhere in the project (for "in use" guards and validation). */
export function componentInstances(project: Project, componentId: string): Element[] {
  const out: Element[] = [];
  for (const screen of project.screens) {
    for (const el of screen.elements) {
      if (el.type === 'component' && el.props.componentId === componentId) out.push(el);
    }
  }
  return out;
}

export function findComponent(project: Project, componentId: string | undefined): ComponentDef | undefined {
  if (!componentId) return undefined;
  return project.components.find((c) => c.id === componentId);
}


/** Normalises one element. Shared by screens and component masters so they cannot drift. */
export function normalizeElement(re: Record<string, unknown>): Element {
  const rawBlocks = Array.isArray(re.blocks) ? re.blocks : [];
  const blocks: Block[] = rawBlocks.map((rb: Record<string, unknown>) => ({
    id: String(rb.id || uid('blk')),
    kind: rb.kind === 'custom' ? 'custom' : 'prefab',
    type: String(rb.type || 'custom'),
    comment: String(rb.comment || ''),
    enabled: rb.enabled !== undefined ? Boolean(rb.enabled) : true,
    auto: Boolean(rb.auto),
    params:
      rb.params && typeof rb.params === 'object'
        ? Object.fromEntries(
            Object.entries(rb.params as Record<string, unknown>).map(([k, v]) => [k, String(v ?? '')]),
          )
        : {},
    code: String(rb.code || ''),
    imports: normalizeLines(rb.imports),
    locals: normalizeLines(rb.locals),
    state: normalizeLines(rb.state),
    slot: rb.slot === 'ui' ? 'ui' : 'event',
  }));
  const propsObj = (re.props && typeof re.props === 'object' ? re.props : {}) as Partial<ElementProps>;
  return {
    id: String(re.id || uid('el')),
    type: String(re.type || 'card'),
    name: String(re.name || re.type || 'Element'),
    x: Number(re.x ?? 0),
    y: Number(re.y ?? 0),
    w: Number(re.w ?? 100),
    h: Number(re.h ?? 40),
    actionId: String(re.actionId || ''),
    props: { ...BASE_PROPS, ...propsObj },
    scaleMode: (SCALE_MODES.includes(re.scaleMode as ScaleMode) ? re.scaleMode : 'inherit') as ScaleMode,
    blocks,
    ...(typeof re.visibleWhen === 'string' && re.visibleWhen.trim()
      ? { visibleWhen: re.visibleWhen }
      : {}),
    animations: re.animations ? normalizeElementMotion(re.animations) : createDefaultMotion(),
  };
}

export interface NormalizeOptions {
  /** Collects migration facts for the caller (status bar, diagnostics). */
  onMigration?: (result: MigrationResult) => void;
}

/**
 * The tolerant normaliser: it accepts *any* object and produces a valid `Project`.
 *
 * It runs **after** `migrateProject`, and after every load it re-stamps `schemaVersion` so a file
 * can never be persisted claiming a version its contents do not match.
 */
export function normalizeProject(
  input: Record<string, unknown>,
  options: NormalizeOptions = {},
): Project {
  const migration = migrateProject(input);
  if (options.onMigration) options.onMigration(migration);
  const raw: Record<string, unknown> = migration.project;
  const rawScreens = Array.isArray(raw.screens) ? raw.screens : [];
  const screens: Screen[] = rawScreens.map((rs: Record<string, unknown>) => {
    const rawEls = Array.isArray(rs.elements) ? rs.elements : [];
    const elements: Element[] = rawEls.map((re: Record<string, unknown>) => normalizeElement(re));
    return {
      id: String(rs.id || uid('screen')),
      name: String(rs.name || 'Screen'),
      bg: String(rs.bg || '#FFFBFE'),
      elements,
      statusBarsPadding:
        rs.statusBarsPadding === undefined || rs.statusBarsPadding === null
          ? null
          : Boolean(rs.statusBarsPadding),
      scrollable: Boolean(rs.scrollable ?? false),
      transition: rs.transition
        ? normalizeScreenTransition(rs.transition)
        : createDefaultScreenTransition(),
    };
  });

  if (screens.length === 0) {
    screens.push({
      id: 'screen_main',
      name: 'Main',
      bg: '#F8FAFC',
      elements: [],
      statusBarsPadding: null,
      scrollable: false,
      transition: createDefaultScreenTransition(),
    });
  }

  const rawConns = Array.isArray(raw.connections) ? raw.connections : [];
  const connections: Connection[] = rawConns.map((rc: Record<string, unknown>) => ({
    id: String(rc.id || uid('c')),
    from: String(rc.from ?? rc.source ?? ''),
    action: (CONN_ACTIONS.includes(rc.action as ConnAction) ? rc.action : 'toggle') as ConnAction,
    ...(rc.targetScreen ? { targetScreen: String(rc.targetScreen) } : {}),
    ...(rc.targetEl ? { targetEl: String(rc.targetEl) } : {}),
    ...(rc.param !== undefined && rc.param !== null ? { param: String(rc.param) } : {}),
  }));

  const rawState = Array.isArray(raw.sharedState) ? raw.sharedState : [];
  const sharedState: StateVar[] = rawState.map((sv: Record<string, unknown>) => ({
    id: String(sv.id || uid('state')),
    name: String(sv.name || 'state'),
    type: (STATE_VAR_TYPES.includes(String(sv.type) as StateVarType)
      ? String(sv.type)
      : 'String') as StateVarType,
    initial: String(sv.initial ?? '""'),
    persisted: Boolean(sv.persisted ?? false),
  }));

  const rawDevice = (raw.device && typeof raw.device === 'object' ? raw.device : {}) as Record<string, unknown>;
  const scaleRaw = String(raw.scaleMode || 'proportional');
  const scaleMode: ProjectScaleMode =
    scaleRaw === 'fixed' || scaleRaw === 'percent' || scaleRaw === 'proportional'
      ? scaleRaw
      : 'proportional';

  const project: Project = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    name: String(raw.name || 'Neues Projekt'),
    packageName: String(raw.packageName || 'com.example.composeforge'),
    scaleMode,
    device: {
      w: Math.max(200, Number(rawDevice.w ?? 360)),
      h: Math.max(200, Number(rawDevice.h ?? 720)),
    },
    grid: Math.max(2, Number(raw.grid ?? 8)),
    startScreen: String(raw.startScreen || screens[0].id),
    screens,
    connections,
    statusBarsPadding: Boolean(raw.statusBarsPadding ?? false),
    sharedState,
    components: normalizeComponents(raw.components),
    plugins: normalizeProjectPlugins(raw.plugins),
    theme: normalizeProjectTheme(raw.theme),
    extensions: (raw.extensions && typeof raw.extensions === 'object' ? raw.extensions : {}) as Record<string, unknown>,
  };

  if (!project.screens.some((s) => s.id === project.startScreen)) {
    project.startScreen = project.screens[0].id;
  }

  ensureProjectBlocks(project);
  return project;
}

export function createEmptyProject(): Project {
  const theme = createDefaultTheme();
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    name: 'Neues Projekt',
    packageName: 'com.example.composeforge',
    scaleMode: 'proportional',
    device: { w: 360, h: 720 },
    grid: 8,
    startScreen: 'screen_main',
    screens: [
      {
        id: 'screen_main',
        name: 'Main',
        bg: theme.background,
        elements: [],
        statusBarsPadding: null,
        scrollable: false,
        transition: createDefaultScreenTransition(),
      },
    ],
    connections: [],
    statusBarsPadding: true,
    sharedState: [],
    components: [],
    plugins: createEmptyPluginConfig(),
    theme,
    extensions: {},
  };
}

export function findScreen(project: Project, screenId: string): Screen | undefined {
  return project.screens.find((s) => s.id === screenId);
}

export function allElements(project: Project): Element[] {
  return project.screens.flatMap((s) => s.elements);
}

export function findElement(project: Project, elementId: string): Element | undefined {
  for (const s of project.screens) {
    const found = s.elements.find((e) => e.id === elementId);
    if (found) return found;
  }
  return undefined;
}

export function usesStatusBarsPadding(project: Project, screen: Screen): boolean {
  return screen.statusBarsPadding === null ? project.statusBarsPadding : screen.statusBarsPadding;
}

export function isStackContainer(type: string): boolean {
  return type === 'column' || type === 'row';
}

/**
 * Assigns each non-container element whose center falls within a `column` or `row`
 * to its smallest enclosing stack container, sorted along the container's main axis.
 */
export function buildContainerMembership(screen: Screen): Map<string, Element[]> {
  const containers = screen.elements.filter((e) => isStackContainer(e.type));
  const map = new Map<string, Element[]>();
  for (const c of containers) map.set(c.id, []);
  if (containers.length === 0) return map;

  for (const el of screen.elements) {
    if (isStackContainer(el.type)) continue;
    const cx = el.x + el.w / 2;
    const cy = el.y + el.h / 2;
    let best: Element | null = null;
    let bestArea = Infinity;
    for (const c of containers) {
      if (cx >= c.x && cx <= c.x + c.w && cy >= c.y && cy <= c.y + c.h) {
        const area = c.w * c.h;
        if (area < bestArea) {
          best = c;
          bestArea = area;
        }
      }
    }
    if (best) {
      map.get(best.id)!.push(el);
    }
  }

  for (const c of containers) {
    const list = map.get(c.id)!;
    if (c.type === 'column') {
      list.sort((a, b) => a.y - b.y || a.x - b.x);
    } else {
      list.sort((a, b) => a.x - b.x || a.y - b.y);
    }
  }
  return map;
}

export function cleanConnections(project: Project): void {
  const elIds = new Set(allElements(project).map((e) => e.id));
  const screenIds = new Set(project.screens.map((s) => s.id));
  project.connections = project.connections.filter((c) => {
    if (!elIds.has(c.from)) return false;
    if (c.action === 'popBackStack') return true;
    if (c.action === 'navigate' || c.action === 'navigateAndClear') {
      return Boolean(c.targetScreen && screenIds.has(c.targetScreen));
    }
    return Boolean(c.targetEl && elIds.has(c.targetEl));
  });
}

export function ensureElementBlocks(project: Project, el: Element): void {
  if (!el.blocks.some((b) => b.type === 'widget')) {
    el.blocks.unshift(createBlock('widget', { id: 'auto_widget', kind: 'prefab', auto: true }));
  }

  const dispatchIdx = el.blocks.findIndex(
    (b) => b.auto && b.type === 'dispatch' && b.params.autoKind === 'actionId',
  );
  if (el.actionId) {
    if (dispatchIdx === -1) {
      el.blocks.push(
        createBlock('dispatch', {
          auto: true,
          params: { autoKind: 'actionId' },
        }),
      );
    }
  } else if (dispatchIdx !== -1) {
    el.blocks.splice(dispatchIdx, 1);
  }

  const conns = new Map(
    project.connections.filter((c) => c.from === el.id).map((c) => [c.id, c]),
  );

  el.blocks = el.blocks.filter((b) => {
    const cid = b.params.connectionId;
    if (b.auto && cid) {
      const conn = conns.get(cid);
      if (!conn) return false;
      b.type = conn.action;
    }
    return true;
  });

  for (const [cid, c] of conns.entries()) {
    const exists = el.blocks.some((b) => b.auto && b.params.connectionId === cid);
    if (!exists) {
      el.blocks.push(
        createBlock(c.action, {
          auto: true,
          params: { connectionId: cid },
        }),
      );
    }
  }
}

export function ensureProjectBlocks(project: Project): void {
  for (const el of allElements(project)) {
    ensureElementBlocks(project, el);
  }
}

export function cloneBlocksForCopy(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (const b of blocks) {
    if (b.auto && b.params.connectionId) continue;
    const copy: Block = JSON.parse(JSON.stringify(b));
    copy.id = b.type === 'widget' ? 'auto_widget' : uid('blk');
    out.push(copy);
  }
  return out;
}
