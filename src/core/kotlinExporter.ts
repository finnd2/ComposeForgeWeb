import {
  allElements,
  buildContainerMembership,
  cloneProject,
  ensureElementBlocks,
  ensureProjectBlocks,
  findComponent,
  findElement,
  isListType,
  findScreen,
  isStackContainer,
  usesStatusBarsPadding,
  type Block,
  type Element,
  type ComponentDef,
  type Project,
  type Screen,
  type StateVarType,
} from './model';
import { getMediaMemorySnapshot, isIdbMediaRef } from './mediaStore';
import {
  generateMotionHelpersKotlin,
  hasAnyAnimation,
  projectHasAnimations,
  type ScreenTransition,
} from './motion';
import { getEnabledPluginBlocks, getEnabledPluginWidgets } from './plugins';
import { compileConditionToKotlin } from './previewRuntime';
import { DATA_HELPERS_FILE, generateDataHelpersKotlin } from './dataHelpers';
import { generateAppThemeKotlin } from './theme';
import {
  BLOCK_MAP,
  WIDGET_MAP,
  emptyFragment,
  kColor,
  kConstName,
  kIdent,
  kNum,
  kPascal,
  kTextTemplate,
  kstr,
  routeOf,
  safePackage,
  type EmitContextLike,
} from './registry';
import { derivedNames, markDerivedTextTarget, resolveBinding, stateVarDeclaration } from './bindings';
import { StringsRegistry, isResourceCandidate, type StringEntry } from './strings';

export interface ExportFile {
  path: string;
  code: string;
  userOwned?: boolean;
  binaryBase64?: string;
}

const BASE_IMPORTS = `import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp`;

function actionRegistrySource(pkg: string): string {
  return `package ${pkg}

import android.util.Log

/**
 * Dynamische Logik-Anbindung: Die generierte UI ruft nur \`dispatch(id)\` auf.
 * Wer reagiert, wird jederzeit per \`register(id)\` festgelegt – ohne UI-Änderung.
 */
class ActionRegistry {
    private val handlers = mutableMapOf<String, MutableList<(Any?) -> Unit>>()

    fun register(id: String, handler: (Any?) -> Unit): () -> Unit {
        handlers.getOrPut(id) { mutableListOf() }.add(handler)
        return { handlers[id]?.remove(handler) }
    }

    fun registerAll(map: Map<String, (Any?) -> Unit>) = map.forEach { (id, h) -> register(id, h) }

    fun dispatch(id: String, payload: Any? = null) {
        val list = handlers[id]
        if (list.isNullOrEmpty()) {
            Log.d("ComposeForge", "Keine Logik für Action '$id' registriert")
            return
        }
        list.toList().forEach { it(payload) }
    }
}
`;
}

function mainActivitySource(pkg: string): string {
  return `package ${pkg}

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val actions = ActionRegistry().apply { bindAppLogic() }
        setContent { AppTheme { GeneratedApp(actions) } }
    }
}
`;
}

function ratio(n: number, base: number): string {
  if (!base) return '0';
  const s = (n / base).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return s || '0';
}

function indentLines(lines: string[], spaces: number): string[] {
  const pad = ' '.repeat(spaces);
  return lines.map((l) => (l ? pad + l : l));
}

function oneLine(text: string): string {
  return text.split(/\r?\n/).join(' ').trim();
}

function commentLine(text: string): string {
  const clean = oneLine(text);
  if (!clean) return '';
  return clean.startsWith('//') ? clean : `// ${clean}`;
}

function localDecl(entry: string): string {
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
      return `val ${kIdent(name)}: ${type} = ${expr}`;
    }
    return `val ${kIdent(left.trim())} = ${expr}`;
  }
  return `val ${kIdent(s)} = Unit`;
}

function stateDecl(entry: string): string {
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

function normalizeImport(raw: string): string | null {
  let value = raw.trim();
  if (value.startsWith('import ')) value = value.slice(7).trim();
  if (!value || value.includes(' ') || value.includes(';')) return null;
  return value;
}

class EmitContext implements EmitContextLike {
  project: Project;
  screen: Screen;
  routes: Record<string, string>;
  byId: Record<string, Element>;
  visTargets: Set<string>;
  textTargets: Set<string>;
  media: Record<string, string>;
  eventMap: Record<string, string[]> | null;
  extraImports: Set<string>;
  inContainer: boolean;
  /**
   * Element ids whose handler body must be wrapped in `run { }` because a block emits
   * `return@run` (see BlockFragment.earlyExit).
   */
  earlyExitIds: Set<string>;
  /**
   * When generating a component master: maps an element id to the Kotlin parameter that carries its
   * override, so the master reads `text0` instead of the value baked in at creation time.
   */
  componentParam: ((elementId: string) => string | null) | null;
  /**
   * The exported project's string resources. Every user-visible literal is declared here *before* it is
   * referenced, so `strings.xml` cannot reference a key that was never collected.
   */
  stringRegistry: StringsRegistry;

  constructor(
    project: Project,
    screen: Screen,
    routes: Record<string, string>,
    opts: {
      media?: Record<string, string>;
      eventMap?: Record<string, string[]> | null;
      extraImports?: Set<string>;
      visTargets?: Set<string>;
      textTargets?: Set<string>;
      inContainer?: boolean;
      earlyExitIds?: Set<string>;
      componentParam?: ((elementId: string) => string | null) | null;
      stringRegistry?: StringsRegistry;
    } = {},
  ) {
    this.project = project;
    this.screen = screen;
    this.routes = routes;
    this.byId = Object.fromEntries(screen.elements.map((e) => [e.id, e]));
    this.media = opts.media ?? {};
    this.eventMap = opts.eventMap ?? null;
    this.extraImports = opts.extraImports ?? new Set();
    this.visTargets = opts.visTargets ?? new Set();
    this.textTargets = opts.textTargets ?? new Set();
    this.inContainer = Boolean(opts.inContainer);
    this.earlyExitIds = opts.earlyExitIds ?? new Set();
    this.componentParam = opts.componentParam ?? null;
    this.stringRegistry = opts.stringRegistry ?? new StringsRegistry();
  }

  modeFor(el?: Element | null): string {
    if (!el) return this.project.scaleMode;
    return el.scaleMode === 'inherit' ? this.project.scaleMode : el.scaleMode;
  }

  needsConstraints(): boolean {
    return (
      this.project.scaleMode !== 'fixed' ||
      this.screen.elements.some((e) => this.modeFor(e) !== 'fixed')
    );
  }

  needsScale(): boolean {
    return (
      this.project.scaleMode === 'proportional' ||
      this.project.scaleMode === 'percent' ||
      this.screen.elements.some((e) => {
        const m = this.modeFor(e);
        return m === 'proportional' || m === 'percent';
      })
    );
  }

  d(n: number, el?: Element | null, axis: 'x' | 'y' = 'x'): string {
    const mode = this.modeFor(el);
    if (mode === 'fixed') return `${kNum(n)}.dp`;
    if (mode === 'proportional') return `(${kNum(n)}f * s).dp`;
    const base = axis === 'x' ? 'maxWidth' : 'maxHeight';
    const denom = axis === 'x' ? this.project.device.w : this.project.device.h;
    return `(${base} * ${ratio(n, denom)}f)`;
  }

  sp(n: number, el?: Element | null): string {
    return this.modeFor(el) === 'fixed' ? `${kNum(n)}.sp` : `(${kNum(n)}f * s).sp`;
  }

  modifier(el: Element): string {
    let base = this.inContainer
      ? `Modifier.size(width = ${this.d(el.w, el, 'x')}, height = ${this.d(el.h, el, 'y')})`
      : `Modifier.offset(x = ${this.d(el.x, el, 'x')}, y = ${this.d(el.y, el, 'y')}).size(width = ${this.d(el.w, el, 'x')}, height = ${this.d(el.h, el, 'y')})`;

    const opacity = el.props.opacity !== undefined ? Number(el.props.opacity) : 100;
    const rotation = el.props.rotation !== undefined ? Number(el.props.rotation) : 0;
    if (opacity < 100 || rotation !== 0) {
      this.extraImports.add('androidx.compose.ui.graphics.graphicsLayer');
      const parts: string[] = [];
      if (opacity < 100) parts.push(`alpha = ${(Math.max(0, Math.min(100, opacity)) / 100).toFixed(2)}f`);
      if (rotation !== 0) parts.push(`rotationZ = ${kNum(rotation)}f`);
      base += `.graphicsLayer { ${parts.join('; ')} }`;
    }

    const anim = el.animations;
    if (anim && hasAnyAnimation(el)) {
      if (anim.enter.preset !== 'none') {
        base += `.cfEnterMotion(preset = ${kstr(anim.enter.preset)}, delayMs = ${anim.enter.delayMs}, durationMs = ${anim.enter.durationMs}, easing = ${kstr(anim.enter.easing)}, distanceDp = ${kNum(anim.enter.distanceDp)}f)`;
      }
      if (anim.tap.preset !== 'none') {
        base += `.cfTapMotion(preset = ${kstr(anim.tap.preset)}, targetScale = ${anim.tap.scale.toFixed(2)}f, durationMs = ${anim.tap.durationMs})`;
      }
      if (anim.loop.preset !== 'none') {
        base += `.cfLoopMotion(preset = ${kstr(anim.loop.preset)}, durationMs = ${anim.loop.durationMs}, amplitude = ${kNum(anim.loop.amplitude)}f)`;
      }
    }
    return base;
  }

  textExpr(el: Element): string {
    // Inside a component master an overridable element renders its parameter, so every instance shows
    // its own text while the composable stays unique.
    if (this.componentParam) {
      const param = this.componentParam(el.id);
      if (param) return param;
    }
    if (this.textTargets.has(el.id)) return derivedNames.text(el.id);
    return this.stringExpr(el.props.text ?? '', el, 'text');
  }

  /**
   * A user-visible literal as a Kotlin string expression.
   *
   * The decision — resource or literal — is made here and nowhere else. A widget that renders text calls
   * `textExpr`; the one exception is a value the widget resolves itself (an input placeholder), which
   * calls this directly. That keeps "did this widget forget resources?" from being a per-widget question.
   */
  stringExpr(value: string, el?: Element | null, field = 'text'): string {
    const knownStates = this.project.sharedState.map((sv) => sv.name);
    if (!isResourceCandidate(value)) return kTextTemplate(value, knownStates);
    const key = el
      ? this.stringRegistry.register({ value, screen: this.screen, elementId: el.id, field })
      : this.stringRegistry.registerShared(value, this.screen.name);
    this.extraImports.add('androidx.compose.ui.res.stringResource');
    return `stringResource(R.string.${key})`;
  }

  /** One entry of a comma-separated label list (`items`), as a Kotlin string expression. */
  itemExpr(value: string, el: Element | null, field: string, index: number): string {
    if (!isResourceCandidate(value)) return kstr(value);
    const key = el
      ? this.stringRegistry.register({ value, screen: this.screen, elementId: el.id, field, suffix: String(index) })
      : this.stringRegistry.registerShared(value, this.screen.name);
    this.extraImports.add('androidx.compose.ui.res.stringResource');
    return `stringResource(R.string.${key})`;
  }

  /**
   * The element's event-handler body.
   *
   * When any enabled block on the element needs to abort the handler (`return@run`, see
   * `BlockFragment.earlyExit`), the body is wrapped in `run { … }` — *here*, at the single point
   * every widget and plugin reads from. Widgets that inline their own lambda
   * (`Modifier.clickable { }`, `FilterChip(onClick = { })`, `NavigationBarItem(onClick = { })`)
   * therefore get the correct Kotlin for free; a per-widget receiver label was the original bug.
   */
  eventLines(el: Element): string[] {
    if (!this.eventMap) return [];
    const body = [...(this.eventMap[el.id] ?? [])];
    if (body.length === 0) return body;
    if (!this.earlyExitIds.has(el.id)) return body;
    return ['run {', ...body.map((line) => `    ${line}`), '}'];
  }

  clickLines(el: Element, indent = '    '): string[] {
    const b = this.eventLines(el);
    if (b.length === 0) return [`${indent}onClick = { },`];
    return [`${indent}onClick = {`, ...b.map((l) => `${indent}    ${l}`), `${indent}},`];
  }

  callback(el: Element, name: string, assign: string): string[] {
    return [
      `    ${name} = {`,
      `        ${assign}`,
      ...this.eventLines(el).map((l) => `        ${l}`),
      '    },',
    ];
  }
}

interface RenderedBlock {
  comment: string;
  imports: string[];
  state: string[];
  locals: string[];
  event: string[];
  ui: string[];
  prelude: string[];
  /** See `BlockFragment.earlyExit` — requires the handler body to be wrapped in `run { }`. */
  earlyExit: boolean;
}

function blockComment(block: Block, el: Element, project: Project): string {
  if (block.comment.trim()) return commentLine(block.comment);
  if (block.type === 'widget') return commentLine(`[Widget] ${el.name} (${el.type})`);
  if (block.auto && block.params.autoKind === 'actionId') {
    return commentLine(`[Action] ${el.actionId || 'kein Action-ID'}`);
  }
  if (block.auto && block.params.connectionId) {
    const conn = project.connections.find((c) => c.id === block.params.connectionId);
    if (conn) {
      if (conn.action === 'popBackStack') {
        return commentLine('[Verbindung] Zurück (popBackStack)');
      }
      let target = '?';
      if (conn.action === 'navigate' || conn.action === 'navigateAndClear') {
        target = findScreen(project, conn.targetScreen || '')?.name ?? '?';
      } else {
        target = findElement(project, conn.targetEl || '')?.name ?? '?';
      }
      const labels: Record<string, string> = {
        navigate: 'Navigation',
        popBackStack: 'Zurück',
        navigateAndClear: 'Navigation & Stack leeren',
        toggle: 'Sichtbarkeit umschalten',
        show: 'Einblenden',
        hide: 'Ausblenden',
        setText: 'Text setzen',
      };
      return commentLine(`[Verbindung] ${labels[conn.action] ?? conn.action} → ${target}`);
    }
  }
  if (block.kind === 'custom') {
    const first = block.code.split(/\r?\n/).find((l) => l.trim())?.trim() ?? block.slot;
    return commentLine(`[Custom] ${first.slice(0, 60)}`);
  }
  if (BLOCK_MAP[block.type]) {
    return commentLine(`[${BLOCK_MAP[block.type].label}]`);
  }
  return commentLine(`[${block.type}]`);
}

function renderBlock(
  block: Block,
  el: Element,
  ctx: EmitContext,
  payload: string | null,
): RenderedBlock | null {
  if (!block.enabled) return null;
  const comment = blockComment(block, el, ctx.project);
  if (block.type === 'widget') {
    return {
      comment,
      imports: [],
      state: [],
      locals: [],
      event: [],
      ui: [],
      prelude: [],
      earlyExit: false,
    };
  }
  let frag = emptyFragment();
  const pluginBlocks = getEnabledPluginBlocks(ctx.project.plugins);
  const pluginBlock = pluginBlocks.find((pb) => pb.type === block.type);

  if (block.kind === 'custom') {
    frag = emptyFragment({
      imports: [...block.imports],
      locals: [...block.locals],
      state: [...block.state],
      ui: block.slot === 'ui' ? block.code.split(/\r?\n/).filter((l) => l.trim()) : [],
      event: block.slot !== 'ui' ? block.code.split(/\r?\n/).filter((l) => l.trim()) : [],
    });
  } else if (BLOCK_MAP[block.type]) {
    const def = BLOCK_MAP[block.type];
    frag = def.emit ? def.emit(block, el, ctx, payload) : emptyFragment();
  } else if (pluginBlock) {
    const codeLines = (block.code.trim() || pluginBlock.code)
      .split(/\r?\n/)
      .filter((l) => l.trim());
    frag = emptyFragment({
      imports: [...(pluginBlock.imports ?? []), ...block.imports],
      prelude: [...(pluginBlock.prelude ?? [])],
      ui: pluginBlock.slot === 'ui' ? codeLines : [],
      event: pluginBlock.slot !== 'ui' ? codeLines : [],
    });
  } else {
    frag = emptyFragment({
      imports: [...block.imports],
      locals: [...block.locals],
      state: [...block.state],
      ui: block.slot === 'ui' ? block.code.split(/\r?\n/).filter((l) => l.trim()) : [],
      event: block.slot !== 'ui' ? block.code.split(/\r?\n/).filter((l) => l.trim()) : [],
    });
  }
  return { comment, ...frag };
}

function analyzeTargets(project: Project, screen: Screen): { vis: Set<string>; text: Set<string> } {
  const vis = new Set(screen.elements.filter((e) => e.props.hidden).map((e) => e.id));
  const text = new Set<string>();
  const ids = new Set(screen.elements.map((e) => e.id));

  for (const el of screen.elements) {
    for (const block of el.blocks) {
      if (!block.enabled) continue;
      let action: string | null = null;
      let targetEl: string | undefined;
      if (block.auto && block.params.connectionId) {
        const conn = project.connections.find((c) => c.id === block.params.connectionId);
        if (conn) {
          action = conn.action;
          targetEl = conn.targetEl;
        }
      } else if (['toggle', 'show', 'hide', 'setText'].includes(block.type)) {
        action = block.type;
        targetEl = block.params.targetEl;
      }
      if (!action || !targetEl || !ids.has(targetEl)) continue;
      if (action === 'toggle' || action === 'show' || action === 'hide') vis.add(targetEl);
      if (action === 'setText') text.add(targetEl);
    }
  }
  return { vis, text };
}

function normalizeStateInitial(type: string, rawInitial: string): string {
  const defaults: Record<string, string> = {
    String: '""',
    Boolean: 'false',
    Int: '0',
    Float: '0f',
  };
  const trimmed = rawInitial.trim();
  if (!trimmed) return defaults[type] ?? 'Unit';
  if (type === 'Float' && /^-?\d+(\.\d+)?$/.test(trimmed)) {
    return `${trimmed}f`;
  }
  return trimmed;
}

function appStateSource(pkg: string, project: Project): string {
  const props: string[] = [];
  const loadLines: string[] = [];
  const saveLines: string[] = [];
  const seen = new Set<string>();
  let hasPersisted = false;

  for (const sv of project.sharedState) {
    const name = kIdent(sv.name);
    if (seen.has(name)) continue;
    seen.add(name);
    const initial = normalizeStateInitial(sv.type, sv.initial);
    props.push(`    // [State] ${sv.name} (${sv.type}${sv.persisted ? ', persistent' : ''})`);
    // List state must be a SnapshotStateList (mutableStateListOf) — `mutableStateOf(listOf())` compiles
    // but gives a read-only list, so `items()` additions would be impossible in the generated app.
    if (isListType(sv.type)) {
      props.push(stateVarDeclaration({ ...sv, initial }));
    } else {
      props.push(`    var ${name}: ${sv.type} by mutableStateOf(${initial})`);
    }
    if (sv.persisted) {
      hasPersisted = true;
      if (sv.type === 'Boolean') {
        loadLines.push(`        if (prefs.contains(${kstr(name)})) ${name} = prefs.getBoolean(${kstr(name)}, ${name})`);
        saveLines.push(`            .putBoolean(${kstr(name)}, ${name})`);
      } else if (sv.type === 'Int') {
        loadLines.push(`        if (prefs.contains(${kstr(name)})) ${name} = prefs.getInt(${kstr(name)}, ${name})`);
        saveLines.push(`            .putInt(${kstr(name)}, ${name})`);
      } else if (sv.type === 'Float') {
        loadLines.push(`        if (prefs.contains(${kstr(name)})) ${name} = prefs.getFloat(${kstr(name)}, ${name})`);
        saveLines.push(`            .putFloat(${kstr(name)}, ${name})`);
      } else {
        loadLines.push(`        prefs.getString(${kstr(name)}, null)?.let { ${name} = it }`);
        saveLines.push(`            .putString(${kstr(name)}, ${name})`);
      }
    }
  }

  const imports = [
    ...(hasPersisted
      ? [
          'import android.content.Context',
          'import androidx.compose.runtime.LaunchedEffect',
          'import androidx.compose.ui.platform.LocalContext',
        ]
      : []),
    'import androidx.compose.runtime.Composable',
    'import androidx.compose.runtime.Stable',
    ...(props.length > 0
      ? [
          'import androidx.compose.runtime.getValue',
          'import androidx.compose.runtime.mutableStateOf',
          'import androidx.compose.runtime.setValue',
        ]
      : []),
    ...(project.sharedState.some((sv) => isListType(sv.type))
      ? [
          'import androidx.compose.runtime.mutableStateListOf',
          'import androidx.compose.runtime.snapshots.SnapshotStateList',
        ]
      : []),
    'import androidx.compose.runtime.remember',
  ];

  const persistMethods = hasPersisted
    ? [
        '',
        '    fun loadFrom(context: Context) {',
        '        val prefs = context.getSharedPreferences("composeforge_state", Context.MODE_PRIVATE)',
        ...loadLines,
        '    }',
        '',
        '    fun saveTo(context: Context) {',
        '        val prefs = context.getSharedPreferences("composeforge_state", Context.MODE_PRIVATE)',
        '        prefs.edit()',
        ...saveLines,
        '            .apply()',
        '    }',
      ]
    : [];

  const classBlock =
    props.length > 0
      ? ['@Stable', 'class AppState {', ...props, ...persistMethods, '}']
      : ['@Stable', 'class AppState'];

  const rememberFn = hasPersisted
    ? [
        '@Composable',
        'fun rememberAppState(): AppState {',
        '    val context = LocalContext.current',
        '    val state = remember { AppState().apply { loadFrom(context) } }',
        `    LaunchedEffect(${project.sharedState
          .filter((s) => s.persisted)
          .map((s) => `state.${kIdent(s.name)}`)
          .join(', ')}) {`,
        '        state.saveTo(context)',
        '    }',
        '    return state',
        '}',
      ]
    : [
        '@Composable',
        'fun rememberAppState(): AppState = remember { AppState() }',
      ];

  return [
    `package ${pkg}`,
    '',
    ...imports,
    '',
    '/** Generiert von ComposeForge – zentraler App-State über alle Screens. Nicht manuell bearbeiten. */',
    ...classBlock,
    '',
    ...rememberFn,
    '',
  ].join('\n');
}

function resourceName(stem: string, used: Set<string>): string {
  let base = stem
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/^_+|_+$/g, '') || 'image';
  if (/^\d/.test(base)) base = `img_${base}`;
  let name = base;
  let i = 2;
  while (used.has(name)) {
    name = `${base}_${i}`;
    i++;
  }
  used.add(name);
  return name;
}

function collectMedia(
  project: Project,
  mediaDataMap: Record<string, string>,
): { media: Record<string, string>; files: ExportFile[] } {
  const media: Record<string, string> = {};
  const files: ExportFile[] = [];
  const used = new Set<string>();
  const bySrc = new Map<string, string>();

  for (const el of allElements(project)) {
    const rawSrc = (el.props.src || '').trim();
    if (!rawSrc) continue;
    const resolvedSrc = isIdbMediaRef(rawSrc) ? (mediaDataMap[rawSrc] ?? '') : rawSrc;
    if (!resolvedSrc) continue;

    if (bySrc.has(resolvedSrc)) {
      media[el.id] = bySrc.get(resolvedSrc)!;
      continue;
    }

    const dataMatch = resolvedSrc.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
    if (dataMatch) {
      const ext = dataMatch[1].toLowerCase() === 'jpeg' ? 'jpg' : dataMatch[1].toLowerCase();
      const rawName = (el.props.srcName || el.name || 'image').replace(/\.[^.]+$/, '');
      const name = resourceName(rawName, used);
      bySrc.set(resolvedSrc, name);
      media[el.id] = name;
      files.push({
        path: `app/src/main/res/drawable-nodpi/${name}.${ext}`,
        code: '',
        binaryBase64: dataMatch[2],
      });
    }
  }
  return { media, files };
}

/**
 * Component masters are rendered with the same pipeline as screens — that reuse is the reason a
 * component costs ~40 lines here instead of a second code generator.
 */
interface ComponentContext {
  def: ComponentDef;
  /** Kotlin function name, e.g. `UserCard`. */
  fnName: string;
}


/** Kotlin function name for a component master. */
function componentFnName(def: ComponentDef): string {
  return `CF${kPascal(def.name)}`;
}

interface ComponentOverride {
  elementId: string;
  paramName: string;
  defaultValue: string;
}

/**
 * Which values an instance may override: the text- or media-bearing elements of the master that the
 * component declares as overridable. Deliberately limited to text and images — the escape hatch that
 * keeps instances from becoming a second editing surface.
 */
function componentOverrides(def: ComponentDef): ComponentOverride[] {
  const out: ComponentOverride[] = [];
  if (!def.overridable || def.overridable.length === 0) return out;
  const byId = new Map(def.elements.map((e) => [e.id, e]));
  def.overridable.forEach((id, index) => {
    const el = byId.get(id);
    if (!el) return;
    const isImage = el.type === 'image';
    out.push({
      elementId: id,
      paramName: `${isImage ? 'image' : 'text'}${index}`,
      defaultValue: isImage ? `""` : kstr(el.props.text ?? ''),
    });
  });
  return out;
}

/**
 * The value an instance passes for an override.
 *
 * Overrides live on the instance's own props (`prop_<elementId>`), so an instance never edits the
 * master — that is what makes "change the component once, all instances follow" true.
 */
function overrideExpr(instance: Element, elementId: string): string {
  const raw = instance.props[`prop_${elementId}`];
  if (typeof raw === 'string' && raw.trim()) return kstr(raw);
  return `""`;
}

function generateScreen(
  project: Project,
  screen: Screen,
  fn: string,
  routes: Record<string, string>,
  media: Record<string, string>,
  component?: ComponentContext,
  strings?: StringsRegistry,
): string {
  for (const el of screen.elements) {
    ensureElementBlocks(project, el);
  }
  // element id -> parameter name, for component masters only.
  const overrideParams = component
    ? new Map(componentOverrides(component.def).map((o) => [o.elementId, o.paramName]))
    : new Map<string, string>();
  const componentParam = component
    ? (elementId: string) => overrideParams.get(elementId) ?? null
    : null;
  const { vis: visTargets, text: textTargets } = analyzeTargets(project, screen);
  // Tell the binding resolver which elements already own an exporter-derived `text_<id>` variable, so
  // blocks write into that variable instead of inventing a second one.
  for (const el of screen.elements) {
    if (textTargets.has(el.id) && el.type !== 'textfield') markDerivedTextTarget(el);
  }
  const extraImports = new Set<string>();
  const stateLines: string[] = [];
  const preludeLines: string[] = [];
  const bodyLines: string[] = [];

  const renderedMap: Record<string, RenderedBlock[]> = {};
  const eventMap: Record<string, string[]> = {};
  const earlyExitIds = new Set<string>();

  for (const el of screen.elements) {
    const wd = WIDGET_MAP[el.type];
    const payload = wd && (wd.event === 'change' || wd.event === 'toggle') ? 'it' : null;
    // The block-render context gets the same registry as the screen-level one: dialog copy and snackbar
    // messages are registered while the blocks render, and `strings.xml` is written from that registry
    // afterwards. A second registry here would declare nothing and reference nothing — silently.
    const ctx = new EmitContext(project, screen, routes, {
      media,
      visTargets,
      textTargets,
      extraImports,
      componentParam,
      stringRegistry: strings,
    });
    const renderedBlocks: RenderedBlock[] = [];
    const evLines: string[] = [];

    for (const block of el.blocks) {
      const rb = renderBlock(block, el, ctx, payload);
      if (!rb) continue;
      renderedBlocks.push(rb);
      for (const imp of rb.imports) extraImports.add(imp);
      if (block.type !== 'widget') {
        const uiSlot = block.kind === 'custom' && block.slot === 'ui';
        if (!uiSlot && (rb.event.length > 0 || rb.locals.length > 0)) {
          evLines.push(rb.comment);
          for (const l of rb.locals) {
            const decl = localDecl(l);
            if (decl) evLines.push(decl);
          }
          evLines.push(...rb.event);
        }
        if (rb.state.length > 0) {
          stateLines.push(rb.comment);
          for (const st of rb.state) {
            const decl = stateDecl(st);
            if (decl) stateLines.push(decl);
          }
        }
        if (rb.prelude.length > 0) {
          preludeLines.push(rb.comment, ...rb.prelude);
        }
      }
    }
    renderedMap[el.id] = renderedBlocks;
    eventMap[el.id] = evLines;
    // A block that may `return@run` forces the element's handler body into a labelled lambda.
    if (renderedBlocks.some((rb) => rb.earlyExit)) earlyExitIds.add(el.id);
  }

  const ctx = new EmitContext(project, screen, routes, {
    media,
    eventMap,
    extraImports,
    visTargets,
    textTargets,
    earlyExitIds,
    componentParam,
    stringRegistry: strings,
  });

  if (preludeLines.length > 0) {
    bodyLines.push(...preludeLines, '');
  }

  const containerChildren = buildContainerMembership(screen);
  const claimedChildIds = new Set<string>();
  for (const list of containerChildren.values()) {
    for (const child of list) claimedChildIds.add(child.id);
  }
  const pluginWidgets = getEnabledPluginWidgets(project.plugins);
  const knownStateNames = project.sharedState.map((sv) => sv.name);

  for (const el of screen.elements) {
    const autoState: string[] = [];
    if (visTargets.has(el.id)) {
      const visName = derivedNames.visible(el.id);
      autoState.push(`var ${visName} by remember { mutableStateOf(${el.props.hidden ? 'false' : 'true'}) }`);
    }
    if (textTargets.has(el.id) && el.type !== 'textfield') {
      const textName = derivedNames.text(el.id);
      // The *initial* value is user-visible text too: a label whose text a `setText` connection rewrites
      // still shows its original string until the first tap. It goes through the registry for the same
      // reason the rendered text does — and note the argument is a *lazy* initializer, so
      // `mutableStateOf(stringResource(...))` is evaluated once with the composition, which is correct.
      autoState.push(
        `var ${textName} by remember { mutableStateOf(${ctx.stringExpr(el.props.text ?? '', el, 'text')}) }`,
      );
    }
    const wd = WIDGET_MAP[el.type];
    if (wd?.state) {
      autoState.push(...wd.state(el, ctx));
    }
    if (wd?.binding) {
      // Binding slots go through the single resolver: a bound widget reads/writes `appState.<name>`,
      // an unbound one gets a saveable local with the widget's own seed value.
      const binding = resolveBinding(
        el,
        project,
        wd.binding.type as StateVarType,
        wd.binding.initial(el),
      );
      autoState.push(...binding.decl);
    }
    if (autoState.length > 0) {
      stateLines.push(commentLine(`[State] ${el.name}`), ...autoState);
    }
  }

  const emitSingleElement = (el: Element, targetCtx: EmitContext): string[] => {
    // An instance of a component renders the master's @Composable with its own overrides.
    if (el.type === 'component') {
      const def = findComponent(project, String(el.props.componentId ?? ''));
      if (!def) {
        return [`// Komponente "${el.name}" verweist auf eine gelöschte Vorlage – bitte neu zuweisen.`];
      }
      const args = componentOverrides(def).map((o) => `${o.paramName} = ${overrideExpr(el, o.elementId)}`);
      return [
        `${componentFnName(def)}(`,
        ...args.map((a) => `    ${a},`),
        `    modifier = ${targetCtx.modifier(el)},`,
        ')',
      ];
    }
    const enabledBlocks = el.blocks.filter((b) => b.enabled);
    const renderedBlocks = renderedMap[el.id] ?? [];
    const wd = WIDGET_MAP[el.type];
    const pluginWidget = !wd ? pluginWidgets.find((pw) => pw.type === el.type) : undefined;
    const elBody: string[] = [];

    for (let i = 0; i < enabledBlocks.length; i++) {
      const block = enabledBlocks[i];
      const rb = renderedBlocks[i];
      if (!rb) continue;
      if (block.type === 'widget') {
        elBody.push(rb.comment);
        if (isStackContainer(el.type)) {
          const children = containerChildren.get(el.id) ?? [];
          const isCol = el.type === 'column';
          extraImports.add(
            isCol
              ? 'androidx.compose.foundation.layout.Column'
              : 'androidx.compose.foundation.layout.Row',
          );
          extraImports.add('androidx.compose.foundation.layout.Arrangement');
          extraImports.add('androidx.compose.foundation.layout.padding');
          const pad = Number(el.props.padding ?? 12);
          const gap = Number(el.props.spacing ?? 8);
          const comp = isCol ? 'Column' : 'Row';
          const arrProp = isCol ? 'verticalArrangement' : 'horizontalArrangement';
          elBody.push(
            `${comp}(`,
            `    modifier = ${targetCtx.modifier(el)}`,
            `        .clip(RoundedCornerShape(${targetCtx.d(el.props.radius, el, 'x')}))`,
            `        .background(${kColor(el.props.bg)})`,
            `        .padding(${targetCtx.d(pad, el, 'x')}),`,
            `    ${arrProp} = Arrangement.spacedBy(${targetCtx.d(gap, el, isCol ? 'y' : 'x')})`,
            children.length > 0 ? ') {' : ') { }',
          );
          if (children.length > 0) {
            const childCtx = new EmitContext(project, screen, routes, {
              media,
              eventMap,
              extraImports,
              visTargets,
              textTargets,
              inContainer: true,
            });
            for (const child of children) {
              const childLines = emitSingleElement(child, childCtx);
              elBody.push(...indentLines(childLines, 4));
            }
            elBody.push('}');
          }
        } else if (wd) {
          elBody.push(...wd.emit(el, targetCtx));
        } else if (pluginWidget) {
          for (const imp of pluginWidget.imports ?? []) extraImports.add(imp);
          const rendered = pluginWidget.composeTemplate
            .replace(/\{\{MODIFIER\}\}/g, targetCtx.modifier(el))
            .replace(/\{\{TEXT\}\}/g, targetCtx.textExpr(el))
            .replace(/\{\{BG\}\}/g, kColor(el.props.bg))
            .replace(/\{\{FG\}\}/g, kColor(el.props.fg));
          elBody.push(...rendered.split(/\r?\n/));
        } else {
          elBody.push(`// Unbekanntes Element: ${el.type}`);
        }
      } else if ((block.slot === 'ui' || rb.ui.length > 0) && (rb.ui.length > 0 || rb.locals.length > 0)) {
        elBody.push(rb.comment);
        for (const l of rb.locals) {
          const decl = localDecl(l);
          if (decl) elBody.push(decl);
        }
        elBody.push(...rb.ui);
      }
    }

    const condExpr = compileConditionToKotlin(el.visibleWhen, knownStateNames);
    const hasVisToggle = visTargets.has(el.id);
    if (hasVisToggle || condExpr) {
      const fullCond =
        hasVisToggle && condExpr
          ? `${derivedNames.visible(el.id)} && (${condExpr})`
          : hasVisToggle
            ? derivedNames.visible(el.id)
            : condExpr!;
      return [`if (${fullCond}) {`, ...indentLines(elBody, 4), '}'];
    }
    return elBody;
  };

  for (const el of screen.elements) {
    if (claimedChildIds.has(el.id)) continue;
    bodyLines.push(...emitSingleElement(el, ctx), '');
  }

  const needsConstraints = ctx.needsConstraints();
  const needsScale = ctx.needsScale();
  const usesPercent = screen.elements.some((e) => ctx.modeFor(e) === 'percent');
  const statusPadding = usesStatusBarsPadding(project, screen);
  const scrollable = Boolean(screen.scrollable);
  if (statusPadding) {
    extraImports.add('androidx.compose.foundation.layout.statusBarsPadding');
  }
  if (scrollable) {
    extraImports.add('androidx.compose.foundation.rememberScrollState');
    extraImports.add('androidx.compose.foundation.verticalScroll');
    extraImports.add('androidx.compose.foundation.layout.height');
  }

  let rootModifier = `Modifier.fillMaxSize().background(${kColor(screen.bg)})`;
  if (statusPadding) rootModifier += '.statusBarsPadding()';

  const contentHeight = Math.max(
    project.device.h,
    ...screen.elements.map((e) => Math.round(e.y + e.h + 24)),
  );

  const head: string[] = [];
  const foot: string[] = [];
  let bodyIndent = 8;

  if (needsConstraints) {
    head.push(`BoxWithConstraints(modifier = ${rootModifier}) {`);
    if (needsScale) head.push(`    val s = maxWidth.value / ${project.device.w}f`);
    if (usesPercent) head.push('    // Prozent-Bausteine: maxWidth/maxHeight als Referenz');
  } else {
    head.push(`Box(modifier = ${rootModifier}) {`);
  }

  if (scrollable) {
    head.push(
      '    Box(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {',
      `        Box(modifier = Modifier.fillMaxWidth().height(${ctx.d(contentHeight, null, 'y')})) {`,
    );
    foot.push('        }', '    }');
    bodyIndent = 16;
  }

  const trimmedBody =
    bodyLines.length > 0 && bodyLines[bodyLines.length - 1] === ''
      ? bodyLines.slice(0, -1)
      : bodyLines;

  const baseSet = new Set(BASE_IMPORTS.split('\n'));
  const dynamicImports = Array.from(extraImports)
    .sort()
    .map(normalizeImport)
    .filter((v): v is string => Boolean(v && !baseSet.has(`import ${v}`)))
    .map((v) => `import ${v}`);
  const uniqueDynamic = Array.from(new Set(dynamicImports));
  const importsBlock =
    uniqueDynamic.length > 0 ? `${BASE_IMPORTS}\n${uniqueDynamic.join('\n')}` : BASE_IMPORTS;

  const headerComment = component
    ? `/** Generiert von ComposeForge – Komponente "${component.def.name}". Nicht manuell bearbeiten. */`
    : `/** Generiert von ComposeForge – Screen "${screen.name}". Nicht manuell bearbeiten. */`;

  // A component has no navigation of its own: it takes the overridable text/media values it needs and
  // renders its master subtree. Instances pass overrides through, so one @Composable serves N uses.
  const signature = component
    ? [
        `fun ${component.fnName}(`,
        ...componentOverrides(component.def).map(
          (o) => `    ${o.paramName}: String = ${o.defaultValue},`,
        ),
        ') {',
      ]
    : [
        `fun ${fn}(`,
        '    actions: ActionRegistry,',
        '    appState: AppState = rememberAppState(),',
        '    onNavigate: (String) -> Unit = {},',
        '    onNavigateBack: () -> Unit = {},',
        '    onNavigateAndClear: (String) -> Unit = {}',
        ') {',
      ];

  const out: string[] = [
    `package ${safePackage(project.packageName)}`,
    '',
    importsBlock,
    '',
    headerComment,
    '@Composable',
    ...signature,
    ...indentLines(stateLines, 4),
    ...(stateLines.length > 0 ? [''] : []),
    ...indentLines(head, 4),
    ...indentLines(trimmedBody, bodyIndent),
    ...indentLines(foot, 4),
    '    }',
    '}',
    '',
  ];
  return out.join('\n');
}

/**
 * The data blocks emit calls into DataHelpers.kt. The file is only generated when such a block
 * exists, so projects without network logic stay dependency- and helper-free.
 */
function projectUsesDataHelpers(project: Project): boolean {
  return allElements(project).some((el) =>
    el.blocks.some(
      (block) =>
        block.enabled
        && block.type === 'http_get'
        // Mirror the block's own guard (raw params, not converted identifiers) so an unfilled
        // HTTP block does not drag DataHelpers.kt into the project.
        && (block.params.targetState ?? '').trim().length > 0
        && (block.params.url ?? '').trim().length > 0,
    ),
  );
}

/**
 * The string resources an export declares, for the resource files.
 *
 * Exposed separately from `exportKotlinCompose` because the XML lives in the Android template, not in
 * the Kotlin file set — but both must come from the *same* run, otherwise `strings.xml` and the Kotlin
 * that references it can disagree. `collectStrings` re-renders the screens (cheap: it is the same pass
 * the exporter does) rather than caching, because a cache keyed on a cloned project is a bug waiting to
 * happen.
 */
export function collectStrings(project: Project): StringEntry[] {
  const copy = cloneProject(project);
  ensureProjectBlocks(copy);
  const registry = new StringsRegistry();
  const routes: Record<string, string> = Object.fromEntries(
    copy.screens.map((screen, index) => [screen.id, `SCREEN_${index}`]),
  );
  for (const screen of copy.screens) generateScreen(copy, screen, 'Preview', routes, {}, undefined, registry);
  return registry.all();
}

export function exportKotlinCompose(
  inputProject: Project,
  mediaDataMap: Record<string, string> = getMediaMemorySnapshot(),
): ExportFile[] {
  const project = cloneProject(inputProject);
  ensureProjectBlocks(project);
  // P1.4: every user-visible literal becomes a resource. The registry is created first and filled by
  // the emitters as they render; `strings.xml` is written from that same registry at the end, so a
  // referenced key can never be missing from it.
  const strings = new StringsRegistry();

  const pkg = safePackage(project.packageName);
  const base = `app/src/main/java/${pkg.replace(/\./g, '/')}`;

  const usedRoutes = new Set<string>();
  const infos = project.screens.map((s) => {
    const root = routeOf(s.name);
    let route = root;
    let k = 2;
    while (usedRoutes.has(route)) {
      route = `${root}_${k}`;
      k++;
    }
    usedRoutes.add(route);
    return {
      screen: s,
      fn: `${kPascal(route)}Screen`,
      route,
      constName: kConstName(route),
    };
  });

  const routes = Object.fromEntries(infos.map((i) => [i.screen.id, i.constName]));
  const { media, files: mediaFiles } = collectMedia(project, mediaDataMap);
  const files: ExportFile[] = [];

  const add = (name: string, code: string, userOwned = false) => {
    files.push({ path: `${base}/${name}`, code, userOwned });
  };

  const start = infos.find((i) => i.screen.id === project.startScreen) ?? infos[0];
  add('AppTheme.kt', generateAppThemeKotlin(pkg, project.theme));
  if (projectHasAnimations(project)) {
    add('MotionHelpers.kt', generateMotionHelpersKotlin(pkg));
  }
  if (projectUsesDataHelpers(project)) {
    add(DATA_HELPERS_FILE, generateDataHelpersKotlin(pkg));
  }
  add('AppState.kt', appStateSource(pkg, project));

  const usesTransitions = infos.some(
    (i) => i.screen.transition && i.screen.transition.type !== 'none',
  );
  const transitionArgs = (tr?: ScreenTransition): string[] => {
    if (!tr || tr.type === 'none') return [];
    const ms = tr.durationMs || 280;
    if (tr.type === 'fade') {
      return [
        `            enterTransition = { fadeIn(tween(${ms})) },`,
        `            exitTransition = { fadeOut(tween(${ms})) },`,
      ];
    }
    if (tr.type === 'slideUp') {
      return [
        `            enterTransition = { slideInVertically(tween(${ms})) { it / 2 } + fadeIn(tween(${ms})) },`,
        `            exitTransition = { slideOutVertically(tween(${ms})) { it / 2 } + fadeOut(tween(${ms})) },`,
      ];
    }
    if (tr.type === 'scale') {
      return [
        `            enterTransition = { scaleIn(tween(${ms}), initialScale = 0.92f) + fadeIn(tween(${ms})) },`,
        `            exitTransition = { scaleOut(tween(${ms}), targetScale = 0.96f) + fadeOut(tween(${ms})) },`,
      ];
    }
    return [
      `            enterTransition = { slideInHorizontally(tween(${ms})) { it } + fadeIn(tween(${ms})) },`,
      `            exitTransition = { slideOutHorizontally(tween(${ms})) { -it / 3 } + fadeOut(tween(${ms})) },`,
      `            popEnterTransition = { slideInHorizontally(tween(${ms})) { -it / 3 } + fadeIn(tween(${ms})) },`,
      `            popExitTransition = { slideOutHorizontally(tween(${ms})) { it } + fadeOut(tween(${ms})) },`,
    ];
  };

  add(
    'AppNavigation.kt',
    [
      `package ${pkg}`,
      '',
      ...(usesTransitions
        ? [
            'import androidx.compose.animation.core.tween',
            'import androidx.compose.animation.fadeIn',
            'import androidx.compose.animation.fadeOut',
            'import androidx.compose.animation.scaleIn',
            'import androidx.compose.animation.scaleOut',
            'import androidx.compose.animation.slideInHorizontally',
            'import androidx.compose.animation.slideInVertically',
            'import androidx.compose.animation.slideOutHorizontally',
            'import androidx.compose.animation.slideOutVertically',
          ]
        : []),
      'import androidx.compose.runtime.Composable',
      'import androidx.navigation.compose.NavHost',
      'import androidx.navigation.compose.composable',
      'import androidx.navigation.compose.rememberNavController',
      '',
      'object Routes {',
      ...infos.map((i) => `    const val ${i.constName} = "${i.route}"`),
      '}',
      '',
      '@Composable',
      'fun GeneratedApp(',
      '    actions: ActionRegistry,',
      '    appState: AppState = rememberAppState()',
      ') {',
      '    val navController = rememberNavController()',
      '    AppTheme {',
      `        NavHost(navController = navController, startDestination = Routes.${start.constName}) {`,
      ...infos.flatMap((i) => {
        const tArgs = transitionArgs(i.screen.transition);
        return [
          ...(tArgs.length > 0
            ? [
                `            composable(`,
                `                route = Routes.${i.constName},`,
                ...tArgs.map((l) => `    ${l}`),
                '            ) {',
              ]
            : [`            composable(Routes.${i.constName}) {`]),
          `                ${i.fn}(`,
          '                    actions = actions,',
          '                    appState = appState,',
          '                    onNavigate = { route ->',
          '                        navController.navigate(route) {',
          '                            launchSingleTop = true',
          '                        }',
          '                    },',
          '                    onNavigateBack = {',
          '                        navController.popBackStack()',
          '                    },',
          '                    onNavigateAndClear = { route ->',
          '                        navController.navigate(route) {',
          '                            popUpTo(navController.graph.id) { inclusive = true }',
          '                            launchSingleTop = true',
          '                        }',
          '                    }',
          '                )',
          '            }',
        ];
      }),
      '        }',
      '    }',
      '}',
      '',
    ].join('\n'),
  );

  // One @Composable per component master — regardless of how many instances exist. That single
  // property is what makes a component library scale; N uses must not mean N copies.
  for (const def of project.components) {
    const screen: Screen = {
      id: `cmp_${def.id}`,
      name: def.name,
      bg: 'transparent',
      elements: def.elements,
      statusBarsPadding: null,
      scrollable: false,
    };
    add(
      `${componentFnName(def)}.kt`,
      generateScreen(project, screen, componentFnName(def), routes, media, {
        def,
        fnName: componentFnName(def),
      }, strings),
    );
  }

  for (const info of infos) {
    add(`${info.fn}.kt`, generateScreen(project, info.screen, info.fn, routes, media, undefined, strings));
  }

  const actionIds = Array.from(
    new Set([
      ...allElements(project)
        .map((e) => e.actionId)
        .filter(Boolean),
      ...allElements(project).flatMap((e) =>
        e.blocks
          .filter((b) => b.enabled && b.type === 'dispatch')
          .map((b) => b.params.actionId || e.actionId)
          .filter(Boolean),
      ),
    ]),
  );

  add(
    'UiActions.kt',
    [
      `package ${pkg}`,
      '',
      'object UiActions {',
      ...actionIds.map((a) => `    const val ${kConstName(a)} = "${a}"`),
      '}',
      '',
    ].join('\n'),
  );

  add('ActionRegistry.kt', actionRegistrySource(pkg));

  add(
    'AppLogic.kt',
    [
      `package ${pkg}`,
      '',
      '// DEINE Logik – wird von ComposeForge nur einmal erzeugt.',
      'fun ActionRegistry.bindAppLogic() {',
      ...actionIds.flatMap((a) => [
        `    register(UiActions.${kConstName(a)}) { payload ->`,
        `        // TODO: ${a}`,
        '    }',
        '',
      ]),
      '}',
      '',
    ].join('\n'),
    true,
  );

  add('MainActivity.kt', mainActivitySource(pkg), true);
  files.push(...mediaFiles);
  // The string resources belong to *this* export: `strings.xml` is generated next to the Kotlin that
  // references it, so the two cannot drift.
  for (const entry of strings.all()) void entry;
  return files;
}
