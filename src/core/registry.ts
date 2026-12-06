import type { Block, Element, ElementProps, Project, Screen } from './model';

export interface BlockFragment {
  imports: string[];
  state: string[];
  locals: string[];
  event: string[];
  ui: string[];
  prelude: string[];
}

export function emptyFragment(partial: Partial<BlockFragment> = {}): BlockFragment {
  return {
    imports: partial.imports ?? [],
    state: partial.state ?? [],
    locals: partial.locals ?? [],
    event: partial.event ?? [],
    ui: partial.ui ?? [],
    prelude: partial.prelude ?? [],
  };
}

export interface EmitContextLike {
  project: Project;
  screen: Screen;
  routes: Record<string, string>;
  byId: Record<string, Element>;
  media: Record<string, string>;
  extraImports: Set<string>;
  d(n: number, el?: Element | null, axis?: 'x' | 'y'): string;
  sp(n: number, el?: Element | null): string;
  modifier(el: Element): string;
  textExpr(el: Element): string;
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
  state?: (el: Element, c: EmitContextLike) => string[];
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

function weight(el: Element): string {
  return el.props.bold ? 'FontWeight.Bold' : 'FontWeight.Normal';
}

function emitText(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  const align = f.align === 'center' ? 'Center' : f.align === 'right' ? 'CenterEnd' : 'CenterStart';
  const ta = f.align === 'center' ? 'Center' : f.align === 'right' ? 'End' : 'Start';
  return [
    `Box(modifier = ${c.modifier(el)}, contentAlignment = Alignment.${align}) {`,
    '    Text(',
    `        text = ${c.textExpr(el)},`,
    `        color = ${kColor(f.fg)},`,
    `        fontSize = ${c.sp(f.fontSize, el)},`,
    `        fontWeight = ${weight(el)},`,
    `        textAlign = TextAlign.${ta},`,
    '        modifier = Modifier.fillMaxWidth()',
    '    )',
    '}',
  ];
}

function emitButton(outlined: boolean) {
  return (el: Element, c: EmitContextLike): string[] => {
    const f = el.props;
    c.extraImports.add('androidx.compose.foundation.layout.PaddingValues');
    const head = outlined ? 'OutlinedButton(' : 'Button(';
    const style = outlined
      ? [
          `    border = BorderStroke(1.dp, ${kColor(f.fg)}),`,
          `    colors = ButtonDefaults.outlinedButtonColors(contentColor = ${kColor(f.fg)})`,
        ]
      : [
          `    colors = ButtonDefaults.buttonColors(containerColor = ${kColor(f.bg)}, contentColor = ${kColor(f.fg)})`,
        ];
    return [
      head,
      ...c.clickLines(el),
      `    modifier = ${c.modifier(el)},`,
      `    shape = RoundedCornerShape(${c.d(f.radius, el, 'x')}),`,
      '    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),',
      ...style,
      ') {',
      `    Text(text = ${c.textExpr(el)}, fontSize = ${c.sp(f.fontSize, el)}, fontWeight = ${weight(el)})`,
      '}',
    ];
  };
}

function emitFab(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  return [
    'FloatingActionButton(',
    ...c.clickLines(el),
    `    modifier = ${c.modifier(el)},`,
    '    shape = RoundedCornerShape(16.dp),',
    `    containerColor = ${kColor(f.bg)},`,
    `    contentColor = ${kColor(f.fg)}`,
    ') {',
    `    Text("+", color = ${kColor(f.fg)}, fontSize = 28.sp, fontWeight = FontWeight.Bold)`,
    '}',
  ];
}

function emitTextField(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  return [
    'OutlinedTextField(',
    `    value = input_${el.id},`,
    ...c.callback(el, 'onValueChange', `input_${el.id} = it`),
    `    placeholder = { Text(${kstr(f.placeholder)}) },`,
    '    singleLine = true,',
    `    shape = RoundedCornerShape(${c.d(f.radius, el, 'x')}),`,
    `    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = ${kColor(f.fg)}, unfocusedBorderColor = ${kColor(f.fg)}.copy(alpha = 0.6f)),`,
    `    modifier = ${c.modifier(el)}`,
    ')',
  ];
}

function emitSwitch(el: Element, c: EmitContextLike): string[] {
  return [
    'Switch(',
    `    checked = checked_${el.id},`,
    ...c.callback(el, 'onCheckedChange', `checked_${el.id} = it`),
    `    colors = SwitchDefaults.colors(checkedTrackColor = ${kColor(el.props.fg)}),`,
    `    modifier = ${c.modifier(el)}`,
    ')',
  ];
}

function emitCheckbox(el: Element, c: EmitContextLike): string[] {
  return [
    'Checkbox(',
    `    checked = checked_${el.id},`,
    ...c.callback(el, 'onCheckedChange', `checked_${el.id} = it`),
    `    colors = CheckboxDefaults.colors(checkedColor = ${kColor(el.props.fg)}),`,
    `    modifier = ${c.modifier(el)}`,
    ')',
  ];
}

function emitSlider(el: Element, c: EmitContextLike): string[] {
  const fg = kColor(el.props.fg);
  return [
    'Slider(',
    `    value = value_${el.id},`,
    ...c.callback(el, 'onValueChange', `value_${el.id} = it`),
    `    colors = SliderDefaults.colors(thumbColor = ${fg}, activeTrackColor = ${fg}),`,
    `    modifier = ${c.modifier(el)}`,
    ')',
  ];
}

function emitCard(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  return [
    'Card(',
    `    modifier = ${c.modifier(el)},`,
    `    shape = RoundedCornerShape(${c.d(f.radius, el, 'x')}),`,
    `    colors = CardDefaults.cardColors(containerColor = ${kColor(f.bg)}),`,
    '    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)',
    ') { }',
  ];
}

function emitImage(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  const resource = c.media[el.id];
  if (resource) {
    c.extraImports.add('androidx.compose.foundation.Image');
    c.extraImports.add('androidx.compose.ui.layout.ContentScale');
    c.extraImports.add('androidx.compose.ui.res.painterResource');
    const mod = [
      `    modifier = ${c.modifier(el)}`,
      `        .clip(RoundedCornerShape(${c.d(f.radius, el, 'x')}))`,
    ];
    const body = c.eventLines(el);
    if (body.length > 0) {
      mod.push(`        .background(${kColor(f.bg)})`, '        .clickable {', ...body.map((l) => `            ${l}`), '        },');
    } else {
      mod.push(`        .background(${kColor(f.bg)}),`);
    }
    return [
      'Image(',
      `    painter = painterResource(R.drawable.${resource}),`,
      `    contentDescription = ${kstr(el.name)},`,
      ...mod,
      '    contentScale = ContentScale.Crop,',
      ')',
    ];
  }

  const mod = [
    `    modifier = ${c.modifier(el)}`,
    `        .clip(RoundedCornerShape(${c.d(f.radius, el, 'x')}))`,
  ];
  const body = c.eventLines(el);
  if (body.length > 0) {
    mod.push(`        .background(${kColor(f.bg)})`, '        .clickable {', ...body.map((l) => `            ${l}`), '        },');
  } else {
    mod.push(`        .background(${kColor(f.bg)}),`);
  }
  return [
    'Box(',
    ...mod,
    '    contentAlignment = Alignment.Center',
    ') {',
    '    // Platzhalter: Bilddatei im Inspector auswaehlen.',
    `    Text("Bild", color = ${kColor(f.fg)}, fontSize = 14.sp)`,
    '}',
  ];
}

function emitDivider(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  return [
    'Box(',
    `    modifier = ${c.modifier(el)}`,
    `        .clip(RoundedCornerShape(${c.d(f.radius, el, 'x')}))`,
    `        .background(${kColor(f.bg)})`,
    ')',
  ];
}

function emitProgress(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  return [
    'LinearProgressIndicator(',
    `    progress = { ${kNum(f.value / 100)}f },`,
    `    color = ${kColor(f.fg)},`,
    `    trackColor = ${kColor(f.bg)},`,
    `    modifier = ${c.modifier(el)}.clip(RoundedCornerShape(${c.d(f.radius, el, 'x')}))`,
    ')',
  ];
}

export const WIDGET_DEFS: WidgetDef[] = [
  {
    type: 'text',
    label: 'Text',
    category: 'Text & Eingabe',
    w: 160,
    h: 32,
    props: { text: 'Text', fg: '#1C1B1F' },
    fields: ['text', 'fontSize', 'bold', 'align', 'fg'],
    event: '',
    acceptsText: true,
    emit: emitText,
  },
  {
    type: 'textfield',
    label: 'Eingabefeld',
    category: 'Text & Eingabe',
    w: 280,
    h: 56,
    props: { placeholder: 'Eingabe…', fg: '#49454F', radius: 12 },
    fields: ['placeholder', 'radius', 'fg'],
    event: 'change',
    acceptsText: true,
    emit: emitTextField,
    state: (el) => [`var input_${el.id} by remember { mutableStateOf("") }`],
  },
  {
    type: 'button',
    label: 'Button',
    category: 'Aktionen',
    w: 160,
    h: 48,
    props: { text: 'Button', bg: '#6750A4', fg: '#FFFFFF', radius: 24, bold: true },
    fields: ['text', 'fontSize', 'bold', 'bg', 'fg', 'radius'],
    event: 'click',
    acceptsText: true,
    emit: emitButton(false),
  },
  {
    type: 'outlined',
    label: 'Outline-Button',
    category: 'Aktionen',
    w: 160,
    h: 48,
    props: { text: 'Outline', fg: '#6750A4', radius: 24, bold: true },
    fields: ['text', 'fontSize', 'bold', 'fg', 'radius'],
    event: 'click',
    acceptsText: true,
    emit: emitButton(true),
  },
  {
    type: 'fab',
    label: 'FAB',
    category: 'Aktionen',
    w: 56,
    h: 56,
    props: { bg: '#6750A4', fg: '#FFFFFF' },
    fields: ['bg', 'fg'],
    event: 'click',
    acceptsText: false,
    emit: emitFab,
  },
  {
    type: 'switch',
    label: 'Switch',
    category: 'Auswahl',
    w: 52,
    h: 32,
    props: { fg: '#6750A4', checked: true },
    fields: ['checked', 'fg'],
    event: 'toggle',
    acceptsText: false,
    emit: emitSwitch,
    state: (el) => [`var checked_${el.id} by remember { mutableStateOf(${el.props.checked ? 'true' : 'false'}) }`],
  },
  {
    type: 'checkbox',
    label: 'Checkbox',
    category: 'Auswahl',
    w: 28,
    h: 28,
    props: { fg: '#6750A4', checked: true },
    fields: ['checked', 'fg'],
    event: 'toggle',
    acceptsText: false,
    emit: emitCheckbox,
    state: (el) => [`var checked_${el.id} by remember { mutableStateOf(${el.props.checked ? 'true' : 'false'}) }`],
  },
  {
    type: 'slider',
    label: 'Slider',
    category: 'Auswahl',
    w: 240,
    h: 32,
    props: { fg: '#6750A4', value: 50 },
    fields: ['value', 'fg'],
    event: 'change',
    acceptsText: false,
    emit: emitSlider,
    state: (el) => [`var value_${el.id} by remember { mutableStateOf(${kNum(el.props.value / 100)}f) }`],
  },
  {
    type: 'card',
    label: 'Karte',
    category: 'Container & Medien',
    w: 320,
    h: 120,
    props: { bg: '#F3EDF7', radius: 16 },
    fields: ['bg', 'radius'],
    event: '',
    acceptsText: false,
    emit: emitCard,
  },
  {
    type: 'image',
    label: 'Bild',
    category: 'Container & Medien',
    w: 120,
    h: 120,
    props: { bg: '#E7E0EC', fg: '#79747E', radius: 12 },
    fields: ['bg', 'fg', 'radius'],
    event: 'click',
    acceptsText: false,
    emit: emitImage,
  },
  {
    type: 'divider',
    label: 'Trennlinie',
    category: 'Container & Medien',
    w: 280,
    h: 4,
    props: { bg: '#CAC4D0', radius: 2 },
    fields: ['bg', 'radius'],
    event: '',
    acceptsText: false,
    emit: emitDivider,
  },
  {
    type: 'progress',
    label: 'Fortschritt',
    category: 'Container & Medien',
    w: 280,
    h: 8,
    props: { bg: '#E7E0EC', fg: '#6750A4', value: 60, radius: 4 },
    fields: ['value', 'bg', 'fg', 'radius'],
    event: '',
    acceptsText: false,
    emit: emitProgress,
  },
];

export const WIDGET_MAP: Record<string, WidgetDef> = Object.fromEntries(
  WIDGET_DEFS.map((w) => [w.type, w]),
);

export function getWidgetDef(type: string): WidgetDef {
  return WIDGET_MAP[type] ?? WIDGET_MAP.card;
}

function resolveConnection(block: Block, ctx: EmitContextLike) {
  const cid = block.params.connectionId;
  if (!cid) return undefined;
  return ctx.project.connections.find((c) => c.id === cid);
}

export const BLOCK_DEFS: BlockDef[] = [
  {
    type: 'widget',
    label: 'Widget-Darstellung',
    category: 'Darstellung',
    description: 'Der eigentliche Compose-Baustein des Elements.',
    defaults: {},
    eventOnly: false,
  },
  {
    type: 'dispatch',
    label: 'Action dispatchen',
    category: 'Logik',
    description: 'Ruft die dynamisch registrierte App-Logik über eine Action-ID auf.',
    defaults: { actionId: '', payload: '' },
    eventOnly: true,
    emit: (block, el, _ctx, payload) => {
      const action = block.params.actionId || el.actionId;
      if (!action) return emptyFragment();
      const value = block.params.payload || payload;
      const extra = value ? `, ${value}` : '';
      return emptyFragment({ event: [`actions.dispatch(UiActions.${kConstName(action)}${extra})`] });
    },
  },
  {
    type: 'navigate',
    label: 'Navigation',
    category: 'Verbindungen',
    description: 'Navigiert zu einem anderen Screen.',
    defaults: { targetScreen: '' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const conn = resolveConnection(block, ctx);
      const target = conn ? conn.targetScreen : block.params.targetScreen;
      if (!target || !(target in ctx.routes)) return emptyFragment();
      return emptyFragment({ event: [`onNavigate(Routes.${ctx.routes[target]})`] });
    },
  },
  {
    type: 'popBackStack',
    label: 'Zurück (popBackStack)',
    category: 'Verbindungen',
    description: 'Kehrt zum vorherigen Screen im Back-Stack zurück.',
    defaults: {},
    eventOnly: true,
    emit: () => emptyFragment({ event: ['onNavigateBack()'] }),
  },
  {
    type: 'navigateAndClear',
    label: 'Navigieren & Stack leeren',
    category: 'Verbindungen',
    description: 'Navigiert zu einem Screen und leert den bisherigen Back-Stack (popUpTo).',
    defaults: { targetScreen: '' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const conn = resolveConnection(block, ctx);
      const target = conn ? conn.targetScreen : block.params.targetScreen;
      if (!target || !(target in ctx.routes)) return emptyFragment();
      return emptyFragment({ event: [`onNavigateAndClear(Routes.${ctx.routes[target]})`] });
    },
  },
  {
    type: 'toggle',
    label: 'Sichtbarkeit umschalten',
    category: 'Verbindungen',
    description: 'Schaltet die Sichtbarkeit eines Ziel-Elements um.',
    defaults: { targetEl: '' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const conn = resolveConnection(block, ctx);
      const target = conn ? conn.targetEl : block.params.targetEl;
      if (!target || !(target in ctx.byId)) return emptyFragment();
      return emptyFragment({ event: [`visible_${target} = !visible_${target}`] });
    },
  },
  {
    type: 'show',
    label: 'Einblenden',
    category: 'Verbindungen',
    description: 'Blendet ein Ziel-Element ein.',
    defaults: { targetEl: '' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const conn = resolveConnection(block, ctx);
      const target = conn ? conn.targetEl : block.params.targetEl;
      if (!target || !(target in ctx.byId)) return emptyFragment();
      return emptyFragment({ event: [`visible_${target} = true`] });
    },
  },
  {
    type: 'hide',
    label: 'Ausblenden',
    category: 'Verbindungen',
    description: 'Blendet ein Ziel-Element aus.',
    defaults: { targetEl: '' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const conn = resolveConnection(block, ctx);
      const target = conn ? conn.targetEl : block.params.targetEl;
      if (!target || !(target in ctx.byId)) return emptyFragment();
      return emptyFragment({ event: [`visible_${target} = false`] });
    },
  },
  {
    type: 'setText',
    label: 'Text setzen',
    category: 'Verbindungen',
    description: 'Setzt Text oder Eingabewert eines Ziel-Elements.',
    defaults: { targetEl: '', text: '' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const conn = resolveConnection(block, ctx);
      const target = conn ? conn.targetEl : block.params.targetEl;
      if (!target || !(target in ctx.byId)) return emptyFragment();
      const text = conn ? (conn.param ?? '') : (block.params.text ?? '');
      const varName = ctx.byId[target].type === 'textfield' ? `input_${target}` : `text_${target}`;
      return emptyFragment({ event: [`${varName} = ${kstr(text)}`] });
    },
  },
  {
    type: 'set_state',
    label: 'Gemeinsamen State setzen',
    category: 'Logik',
    description: 'Schreibt einen Wert in einen gemeinsamen Projekt-State (AppState).',
    defaults: { name: '', value: '' },
    eventOnly: true,
    emit: (block) => {
      const name = kIdent((block.params.name ?? '').trim());
      if (!name) return emptyFragment();
      const value = block.params.value ?? '';
      return emptyFragment({ event: [`appState.${name} = ${value}`] });
    },
  },
  {
    type: 'log',
    label: 'Log-Eintrag',
    category: 'Standardfunktionen',
    description: 'Schreibt eine Debug-Meldung ins Android-Log.',
    defaults: { message: 'Aktion ausgelöst' },
    eventOnly: true,
    emit: (block, el) => {
      const message = block.params.message ?? el.name;
      return emptyFragment({
        imports: ['android.util.Log'],
        event: [`Log.d("ComposeForge", ${kstr(message)})`],
      });
    },
  },
  {
    type: 'toast',
    label: 'Toast anzeigen',
    category: 'Standardfunktionen',
    description: 'Zeigt eine kurze Android-Toast-Nachricht.',
    defaults: { message: 'Hallo' },
    eventOnly: true,
    emit: (block, el) => {
      const message = block.params.message ?? el.name;
      const contextVar = `toastContext_${kIdent(el.id)}_${kIdent(block.id)}`;
      return emptyFragment({
        imports: ['android.widget.Toast', 'androidx.compose.ui.platform.LocalContext'],
        prelude: [`val ${contextVar} = LocalContext.current`],
        event: [`Toast.makeText(${contextVar}, ${kstr(message)}, Toast.LENGTH_SHORT).show()`],
      });
    },
  },
];

export const BLOCK_MAP: Record<string, BlockDef> = Object.fromEntries(
  BLOCK_DEFS.map((b) => [b.type, b]),
);
