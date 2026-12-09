import type { Block, Element, ElementProps, Project, Screen } from './model';
import { isExternalHttpUrl } from './mediaStore';
import { isPluginEnabled } from './plugins';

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
  routes: Record<string, string>;
  byId: Record<string, Element>;
  media: Record<string, string>;
  extraImports: Set<string>;
  inContainer?: boolean;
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

function hasGradient(bgEnd: unknown): bgEnd is string {
  return typeof bgEnd === 'string' && /^#[0-9a-fA-F]{6}$/.test(bgEnd.trim());
}

function emitButton(outlined: boolean) {
  return (el: Element, c: EmitContextLike): string[] => {
    const f = el.props;
    c.extraImports.add('androidx.compose.foundation.layout.PaddingValues');
    const useGrad = !outlined && hasGradient(f.bgEnd);
    const elev = Math.max(0, Number(f.elevation ?? 0));
    if (useGrad) {
      c.extraImports.add('androidx.compose.ui.graphics.Brush');
    }
    const head = outlined ? 'OutlinedButton(' : 'Button(';
    const style = outlined
      ? [
          `    border = BorderStroke(1.dp, ${kColor(f.fg)}),`,
          `    colors = ButtonDefaults.outlinedButtonColors(contentColor = ${kColor(f.fg)})`,
        ]
      : [
          `    colors = ButtonDefaults.buttonColors(containerColor = ${useGrad ? 'Color.Transparent' : kColor(f.bg)}, contentColor = ${kColor(f.fg)}),`,
          ...(elev > 0 ? [`    elevation = ButtonDefaults.buttonElevation(defaultElevation = ${kNum(elev)}.dp)`] : []),
        ];
    const modExpr = useGrad
      ? `${c.modifier(el)}.clip(RoundedCornerShape(${c.d(f.radius, el, 'x')})).background(Brush.linearGradient(listOf(${kColor(f.bg)}, ${kColor(f.bgEnd!)})))`
      : c.modifier(el);
    return [
      head,
      ...c.clickLines(el),
      `    modifier = ${modExpr},`,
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
  const useGrad = hasGradient(f.bgEnd);
  const elev = Math.max(0, Number(f.elevation ?? 2));
  const bw = Math.max(0, Number(f.borderWidth ?? 0));
  const bColor = typeof f.borderColor === 'string' && f.borderColor.trim() ? f.borderColor : '#CBD5E1';
  if (useGrad) {
    c.extraImports.add('androidx.compose.ui.graphics.Brush');
    return [
      'Card(',
      `    modifier = ${c.modifier(el)},`,
      `    shape = RoundedCornerShape(${c.d(f.radius, el, 'x')}),`,
      ...(bw > 0 ? [`    border = BorderStroke(${kNum(bw)}.dp, ${kColor(bColor)}),`] : []),
      '    colors = CardDefaults.cardColors(containerColor = Color.Transparent),',
      `    elevation = CardDefaults.cardElevation(defaultElevation = ${kNum(elev)}.dp)`,
      ') {',
      `    Box(modifier = Modifier.fillMaxSize().background(Brush.linearGradient(listOf(${kColor(f.bg)}, ${kColor(f.bgEnd!)}))))`,
      '}',
    ];
  }
  return [
    'Card(',
    `    modifier = ${c.modifier(el)},`,
    `    shape = RoundedCornerShape(${c.d(f.radius, el, 'x')}),`,
    ...(bw > 0 ? [`    border = BorderStroke(${kNum(bw)}.dp, ${kColor(bColor)}),`] : []),
    `    colors = CardDefaults.cardColors(containerColor = ${kColor(f.bg)}),`,
    `    elevation = CardDefaults.cardElevation(defaultElevation = ${kNum(elev)}.dp)`,
    ') { }',
  ];
}

function emitImage(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  const resource = c.media[el.id];
  const src = (f.src || '').trim();
  const buildMod = () => {
    const mod = [
      `    modifier = ${c.modifier(el)}`,
      `        .clip(RoundedCornerShape(${c.d(f.radius, el, 'x')}))`,
    ];
    const body = c.eventLines(el);
    if (body.length > 0) {
      mod.push(
        `        .background(${kColor(f.bg)})`,
        '        .clickable {',
        ...body.map((l) => `            ${l}`),
        '        },',
      );
    } else {
      mod.push(`        .background(${kColor(f.bg)}),`);
    }
    return mod;
  };

  if (resource) {
    c.extraImports.add('androidx.compose.foundation.Image');
    c.extraImports.add('androidx.compose.ui.layout.ContentScale');
    c.extraImports.add('androidx.compose.ui.res.painterResource');
    return [
      'Image(',
      `    painter = painterResource(R.drawable.${resource}),`,
      `    contentDescription = ${kstr(el.name)},`,
      ...buildMod(),
      '    contentScale = ContentScale.Crop,',
      ')',
    ];
  }

  if (isExternalHttpUrl(src) && isPluginEnabled(c.project.plugins, 'coil')) {
    c.extraImports.add('coil.compose.AsyncImage');
    c.extraImports.add('androidx.compose.ui.layout.ContentScale');
    return [
      'AsyncImage(',
      `    model = ${kstr(src)},`,
      `    contentDescription = ${kstr(el.name)},`,
      ...buildMod(),
      '    contentScale = ContentScale.Crop,',
      ')',
    ];
  }

  return [
    'Box(',
    ...buildMod(),
    '    contentAlignment = Alignment.Center',
    ') {',
    isExternalHttpUrl(src)
      ? `    // Externe Bild-URL: ${src} – Aktiviere das Plugin "Coil Compose" fuer AsyncImage.`
      : '    // Platzhalter: Bilddatei oder URL im Inspector auswaehlen.',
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

function parseItemList(raw: unknown, fallback: string[]): string[] {
  const list = String(raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list : fallback;
}

function emitTopBar(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  c.extraImports.add('androidx.compose.foundation.layout.Row');
  c.extraImports.add('androidx.compose.foundation.layout.Spacer');
  c.extraImports.add('androidx.compose.foundation.layout.padding');
  c.extraImports.add('androidx.compose.foundation.layout.width');
  const icon = String(f.icon ?? '').trim();
  const trailing = String(f.trailing ?? '').trim();
  const body = c.eventLines(el);
  const iconClick =
    body.length > 0
      ? [
          '            IconButton(onClick = {',
          ...body.map((l) => `                ${l}`),
          '            }) {',
          `                Text(${kstr(icon)}, color = ${kColor(f.fg)}, fontSize = 20.sp)`,
          '            }',
        ]
      : icon
        ? [
            '            IconButton(onClick = { }) {',
            `                Text(${kstr(icon)}, color = ${kColor(f.fg)}, fontSize = 20.sp)`,
            '            }',
          ]
        : [];
  return [
    'Surface(',
    `    modifier = ${c.modifier(el)},`,
    `    color = ${kColor(f.bg)},`,
    '    shadowElevation = 2.dp',
    ') {',
    '    Row(',
    '        modifier = Modifier.fillMaxSize().padding(horizontal = 12.dp),',
    '        verticalAlignment = Alignment.CenterVertically',
    '    ) {',
    ...iconClick,
    ...(icon ? ['            Spacer(modifier = Modifier.width(8.dp))'] : []),
    '        Text(',
    `            text = ${c.textExpr(el)},`,
    `            color = ${kColor(f.fg)},`,
    `            fontSize = ${c.sp(f.fontSize, el)},`,
    `            fontWeight = ${weight(el)},`,
    '            modifier = Modifier.weight(1f)',
    '        )',
    ...(trailing
      ? [`        Text(${kstr(trailing)}, color = ${kColor(f.fg)}, fontSize = 18.sp)`]
      : []),
    '    }',
    '}',
  ];
}

function emitBottomBar(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  const items = parseItemList(f.items, ['Home', 'Suche', 'Profil']);
  const ev = c.eventLines(el);
  return [
    'NavigationBar(',
    `    modifier = ${c.modifier(el)},`,
    `    containerColor = ${kColor(f.bg)}`,
    ') {',
    ...items.flatMap((label, idx) => [
      '    NavigationBarItem(',
      `        selected = selected_${el.id} == ${idx},`,
      '        onClick = {',
      `            selected_${el.id} = ${idx}`,
      ...ev.map((l) => `            ${l.replace(/\bit\b/g, String(idx))}`),
      '        },',
      `        icon = { Text(${kstr(label.slice(0, 1).toUpperCase())}, fontWeight = FontWeight.Bold) },`,
      `        label = { Text(${kstr(label)}, fontSize = 11.sp) },`,
      `        colors = NavigationBarItemDefaults.colors(selectedIconColor = ${kColor(f.fg)}, selectedTextColor = ${kColor(f.fg)})`,
      '    )',
    ]),
    '}',
  ];
}

function emitChip(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  const ev = c.eventLines(el);
  return [
    'FilterChip(',
    `    selected = checked_${el.id},`,
    '    onClick = {',
    `        val it = !checked_${el.id}`,
    `        checked_${el.id} = it`,
    ...ev.map((l) => `        ${l}`),
    '    },',
    `    label = { Text(text = ${c.textExpr(el)}, fontSize = ${c.sp(f.fontSize, el)}) },`,
    `    shape = RoundedCornerShape(${c.d(f.radius, el, 'x')}),`,
    `    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = ${kColor(f.bg)}, selectedLabelColor = ${kColor(f.fg)}),`,
    `    modifier = ${c.modifier(el)}`,
    ')',
  ];
}

function emitRadioGroup(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  c.extraImports.add('androidx.compose.foundation.layout.Column');
  c.extraImports.add('androidx.compose.foundation.layout.Row');
  c.extraImports.add('androidx.compose.foundation.layout.Arrangement');
  const items = parseItemList(f.items, ['Option A', 'Option B', 'Option C']);
  const ev = c.eventLines(el);
  return [
    `Column(modifier = ${c.modifier(el)}, verticalArrangement = Arrangement.spacedBy(4.dp)) {`,
    ...items.flatMap((label, idx) => [
      '    Row(',
      '        verticalAlignment = Alignment.CenterVertically,',
      '        modifier = Modifier.fillMaxWidth().clickable {',
      `            selected_${el.id} = ${idx}`,
      ...ev.map((l) => `            ${l.replace(/\bit\b/g, String(idx))}`),
      '        }',
      '    ) {',
      '        RadioButton(',
      `            selected = selected_${el.id} == ${idx},`,
      '            onClick = {',
      `                selected_${el.id} = ${idx}`,
      ...ev.map((l) => `                ${l.replace(/\bit\b/g, String(idx))}`),
      '            },',
      `            colors = RadioButtonDefaults.colors(selectedColor = ${kColor(f.fg)})`,
      '        )',
      `        Text(text = ${kstr(label)}, fontSize = ${c.sp(f.fontSize, el)}, color = Color(0xFF1C1B1F))`,
      '    }',
    ]),
    '}',
  ];
}

function emitBadge(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  return [
    'Surface(',
    `    modifier = ${c.modifier(el)},`,
    `    shape = RoundedCornerShape(${c.d(f.radius, el, 'x')}),`,
    `    color = ${kColor(f.bg)}`,
    ') {',
    '    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {',
    '        Text(',
    `            text = ${c.textExpr(el)},`,
    `            color = ${kColor(f.fg)},`,
    `            fontSize = ${c.sp(f.fontSize, el)},`,
    `            fontWeight = ${weight(el)}`,
    '        )',
    '    }',
    '}',
  ];
}

function emitIconButton(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  return [
    'FilledTonalIconButton(',
    ...c.clickLines(el),
    `    modifier = ${c.modifier(el)},`,
    `    shape = RoundedCornerShape(${c.d(f.radius, el, 'x')}),`,
    `    colors = IconButtonDefaults.filledTonalIconButtonColors(containerColor = ${kColor(f.bg)}, contentColor = ${kColor(f.fg)})`,
    ') {',
    `    Text(text = ${kstr(String(f.icon ?? '★'))}, fontSize = ${c.sp(f.fontSize, el)}, fontWeight = FontWeight.Bold)`,
    '}',
  ];
}

function emitListItem(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  const subtitle = String(f.subtitle ?? '').trim();
  const trailing = String(f.trailing ?? '').trim();
  const body = c.eventLines(el);
  const clickMod =
    body.length > 0
      ? [
          `    modifier = ${c.modifier(el)}`,
          `        .clip(RoundedCornerShape(${c.d(f.radius, el, 'x')}))`,
          '        .clickable {',
          ...body.map((l) => `            ${l}`),
          '        },',
        ]
      : [`    modifier = ${c.modifier(el)},`];
  return [
    'Surface(',
    ...clickMod,
    `    shape = RoundedCornerShape(${c.d(f.radius, el, 'x')}),`,
    `    color = ${kColor(f.bg)},`,
    '    shadowElevation = 1.dp',
    ') {',
    '    ListItem(',
    `        headlineContent = { Text(text = ${c.textExpr(el)}, fontSize = ${c.sp(f.fontSize, el)}, color = ${kColor(f.fg)}) },`,
    ...(subtitle
      ? [`        supportingContent = { Text(text = ${kstr(subtitle)}, fontSize = 13.sp) },`]
      : []),
    ...(trailing
      ? [`        trailingContent = { Text(text = ${kstr(trailing)}, fontSize = 14.sp, color = ${kColor(f.fg)}) },`]
      : []),
    `        colors = ListItemDefaults.colors(containerColor = ${kColor(f.bg)})`,
    '    )',
    '}',
  ];
}

function emitStackContainer(axis: 'column' | 'row') {
  return (el: Element, c: EmitContextLike): string[] => {
    const f = el.props;
    const isCol = axis === 'column';
    c.extraImports.add(
      isCol
        ? 'androidx.compose.foundation.layout.Column'
        : 'androidx.compose.foundation.layout.Row',
    );
    c.extraImports.add('androidx.compose.foundation.layout.Arrangement');
    c.extraImports.add('androidx.compose.foundation.layout.padding');
    const pad = Number(f.padding ?? 12);
    const gap = Number(f.spacing ?? 8);
    const arrProp = isCol ? 'verticalArrangement' : 'horizontalArrangement';
    const comp = isCol ? 'Column' : 'Row';
    return [
      `${comp}(`,
      `    modifier = ${c.modifier(el)}`,
      `        .clip(RoundedCornerShape(${c.d(f.radius, el, 'x')}))`,
      `        .background(${kColor(f.bg)})`,
      `        .padding(${c.d(pad, el, 'x')}),`,
      `    ${arrProp} = Arrangement.spacedBy(${c.d(gap, el, isCol ? 'y' : 'x')})`,
      ') { }',
    ];
  };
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
  {
    type: 'column',
    label: 'Spalte (Column)',
    category: 'Layout-Container',
    w: 312,
    h: 200,
    props: { bg: '#F3EDF7', radius: 16, padding: 12, spacing: 8 },
    fields: ['padding', 'spacing', 'bg', 'radius'],
    event: '',
    acceptsText: false,
    emit: emitStackContainer('column'),
  },
  {
    type: 'row',
    label: 'Zeile (Row)',
    category: 'Layout-Container',
    w: 312,
    h: 88,
    props: { bg: '#F3EDF7', radius: 16, padding: 12, spacing: 8 },
    fields: ['padding', 'spacing', 'bg', 'radius'],
    event: '',
    acceptsText: false,
    emit: emitStackContainer('row'),
  },
  {
    type: 'topbar',
    label: 'TopAppBar',
    category: 'Navigation & Struktur',
    w: 360,
    h: 64,
    props: { text: 'Übersicht', bg: '#6750A4', fg: '#FFFFFF', fontSize: 20, bold: true, icon: '←', trailing: '⋮' },
    fields: ['text', 'icon', 'trailing', 'fontSize', 'bold', 'bg', 'fg'],
    event: 'click',
    acceptsText: true,
    emit: emitTopBar,
  },
  {
    type: 'bottombar',
    label: 'BottomBar',
    category: 'Navigation & Struktur',
    w: 360,
    h: 68,
    props: { items: 'Home,Suche,Profil', value: 0, bg: '#F3EDF7', fg: '#6750A4' },
    fields: ['items', 'value', 'bg', 'fg'],
    event: 'change',
    acceptsText: false,
    emit: emitBottomBar,
    state: (el) => [
      `var selected_${el.id} by remember { mutableIntStateOf(${Math.max(0, Math.round(Number(el.props.value ?? 0)))}) }`,
    ],
  },
  {
    type: 'chip',
    label: 'Filter-Chip',
    category: 'Auswahl',
    w: 128,
    h: 36,
    props: { text: 'Filter', checked: true, bg: '#E8DEF8', fg: '#1D192B', radius: 8, fontSize: 13 },
    fields: ['text', 'checked', 'fontSize', 'bg', 'fg', 'radius'],
    event: 'toggle',
    acceptsText: true,
    emit: emitChip,
    state: (el) => [`var checked_${el.id} by remember { mutableStateOf(${el.props.checked ? 'true' : 'false'}) }`],
  },
  {
    type: 'radiogroup',
    label: 'Radio-Gruppe',
    category: 'Auswahl',
    w: 240,
    h: 120,
    props: { items: 'Option A,Option B,Option C', value: 0, fg: '#6750A4', fontSize: 14 },
    fields: ['items', 'value', 'fontSize', 'fg'],
    event: 'change',
    acceptsText: false,
    emit: emitRadioGroup,
    state: (el) => [
      `var selected_${el.id} by remember { mutableIntStateOf(${Math.max(0, Math.round(Number(el.props.value ?? 0)))}) }`,
    ],
  },
  {
    type: 'badge',
    label: 'Badge / Tag',
    category: 'Text & Eingabe',
    w: 96,
    h: 28,
    props: { text: 'NEU', bg: '#EADDFF', fg: '#21005D', radius: 14, fontSize: 12, bold: true },
    fields: ['text', 'fontSize', 'bold', 'bg', 'fg', 'radius'],
    event: '',
    acceptsText: true,
    emit: emitBadge,
  },
  {
    type: 'iconbutton',
    label: 'Icon-Button',
    category: 'Aktionen',
    w: 44,
    h: 44,
    props: { icon: '★', bg: '#E8DEF8', fg: '#6750A4', radius: 22, fontSize: 20 },
    fields: ['icon', 'fontSize', 'bg', 'fg', 'radius'],
    event: 'click',
    acceptsText: false,
    emit: emitIconButton,
  },
  {
    type: 'listitem',
    label: 'Listen-Zeile',
    category: 'Container & Medien',
    w: 312,
    h: 68,
    props: {
      text: 'Eintrag',
      subtitle: 'Beschreibungstext',
      trailing: '›',
      bg: '#FFFFFF',
      fg: '#1C1B1F',
      radius: 12,
      fontSize: 15,
    },
    fields: ['text', 'subtitle', 'trailing', 'fontSize', 'bg', 'fg', 'radius'],
    event: 'click',
    acceptsText: true,
    emit: emitListItem,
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
      // Check the raw param: kIdent('') returns a placeholder, so testing the converted name
      // would let an unset block emit `appState.value = …` — a write into nothing.
      const rawName = (block.params.name ?? '').trim();
      if (!rawName) return emptyFragment();
      const name = kIdent(rawName);
      const value = (block.params.value ?? '').trim();
      if (!value) return emptyFragment();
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
  {
    type: 'mutate_state',
    label: 'State ändern (+1 / Toggle)',
    category: 'Logik',
    description: 'Erhöht, verringert, invertiert oder leert eine AppState-Variable ohne Kotlin-Syntax.',
    defaults: { name: '', op: 'increment', amount: '1' },
    eventOnly: true,
    emit: (block, _el, ctx) => {
      const rawName = (block.params.name ?? '').trim();
      if (!rawName) return emptyFragment();
      const name = kIdent(rawName);
      const op = block.params.op || 'increment';
      const sv = ctx.project.sharedState.find((s) => kIdent(s.name) === name);
      const isFloat = sv?.type === 'Float';
      const rawAmt = Number.parseFloat(block.params.amount || '1') || 1;
      const amt = isFloat ? `${rawAmt}f` : String(Math.round(rawAmt));
      if (op === 'toggle') {
        return emptyFragment({ event: [`appState.${name} = !appState.${name}`] });
      }
      if (op === 'clear') {
        const emptyVal = sv?.type === 'Boolean' ? 'false' : sv?.type === 'Int' ? '0' : isFloat ? '0f' : '""';
        return emptyFragment({ event: [`appState.${name} = ${emptyVal}`] });
      }
      if (op === 'decrement') {
        return emptyFragment({ event: [`appState.${name} -= ${amt}`] });
      }
      return emptyFragment({ event: [`appState.${name} += ${amt}`] });
    },
  },
  {
    type: 'show_dialog',
    label: 'Dialog anzeigen',
    category: 'UI & Feedback',
    description: 'Öffnet einen Material-3-Bestätigungsdialog (AlertDialog).',
    defaults: {
      title: 'Bestätigen',
      message: 'Möchtest du fortfahren?',
      confirmLabel: 'OK',
      cancelLabel: 'Abbrechen',
    },
    eventOnly: false,
    emit: (block, el) => {
      const flag = `showDialog_${kIdent(el.id)}_${kIdent(block.id)}`;
      const title = block.params.title || 'Hinweis';
      const message = block.params.message || '';
      const confirmLabel = block.params.confirmLabel || 'OK';
      const cancelLabel = block.params.cancelLabel || 'Abbrechen';
      return emptyFragment({
        state: [`var ${flag} by remember { mutableStateOf(false) }`],
        event: [`${flag} = true`],
        ui: [
          `if (${flag}) {`,
          '    AlertDialog(',
          `        onDismissRequest = { ${flag} = false },`,
          `        title = { Text(${kstr(title)}) },`,
          `        text = { Text(${kstr(message)}) },`,
          `        confirmButton = { TextButton(onClick = { ${flag} = false }) { Text(${kstr(confirmLabel)}) } },`,
          `        dismissButton = { TextButton(onClick = { ${flag} = false }) { Text(${kstr(cancelLabel)}) } }`,
          '    )',
          '}',
        ],
      });
    },
  },
  {
    type: 'show_snackbar',
    label: 'Snackbar anzeigen',
    category: 'UI & Feedback',
    description: 'Zeigt eine moderne Material-3-Hinweiszeile (Snackbar).',
    defaults: { message: 'Gespeichert' },
    eventOnly: false,
    emit: (block, el) => {
      const msgState = `snackbar_${kIdent(el.id)}_${kIdent(block.id)}`;
      const message = block.params.message || 'Aktion ausgeführt';
      return emptyFragment({
        imports: ['androidx.compose.foundation.layout.padding'],
        state: [`var ${msgState} by remember { mutableStateOf<String?>(null) }`],
        event: [`${msgState} = ${kstr(message)}`],
        ui: [
          `${msgState}?.let { msg ->`,
          '    Snackbar(',
          '        modifier = Modifier.align(Alignment.BottomCenter).padding(16.dp),',
          `        action = { TextButton(onClick = { ${msgState} = null }) { Text("OK") } }`,
          '    ) { Text(msg) }',
          '}',
        ],
      });
    },
  },
  {
    type: 'validate_input',
    label: 'Eingabe prüfen',
    category: 'Formulare',
    description: 'Prüft ein Eingabefeld (Pflichtfeld, E-Mail, min. 6 Zeichen, Zahl) vor weiteren Aktionen.',
    defaults: { targetEl: '', rule: 'required', errorMessage: 'Bitte Eingabe prüfen.' },
    eventOnly: true,
    emit: (block, el, ctx) => {
      const targetId = block.params.targetEl || '';
      if (!targetId || !(targetId in ctx.byId)) return emptyFragment();
      const rule = block.params.rule || 'required';
      const errMsg = block.params.errorMessage || 'Bitte Eingabe prüfen.';
      const ctxVar = `valCtx_${kIdent(el.id)}_${kIdent(block.id)}`;
      const inputVar = `input_${targetId}`;
      const cond =
        rule === 'email'
          ? `!${inputVar}.contains("@") || !${inputVar}.contains(".")`
          : rule === 'min6'
            ? `${inputVar}.trim().length < 6`
            : rule === 'number'
              ? `${inputVar}.toDoubleOrNull() == null`
              : `${inputVar}.isBlank()`;
      return emptyFragment({
        imports: ['android.widget.Toast', 'androidx.compose.ui.platform.LocalContext'],
        prelude: [`val ${ctxVar} = LocalContext.current`],
        // `return@run` is provided by the exporter's handler wrapper; see BlockFragment.earlyExit.
        event: [
          `if (${cond}) {`,
          `    Toast.makeText(${ctxVar}, ${kstr(errMsg)}, Toast.LENGTH_SHORT).show()`,
          '    return@run',
          '}',
        ],
        earlyExit: true,
      });
    },
  },
  {
    type: 'http_get',
    label: 'HTTP-Daten laden (GET)',
    category: 'Daten & API',
    description:
      'Lädt Text oder JSON per Coroutine von einer URL in eine AppState-Variable. Optional wird ein '
      + 'JSON-Feld (auch verschachtelt: a.b oder a[0].b) extrahiert und ein Fehler-Flag gesetzt.',
    defaults: {
      url: 'https://api.example.com/status',
      targetState: '',
      jsonField: '',
      fallback: 'Offline-Wert',
      errorState: '',
      timeoutSeconds: '8',
    },
    eventOnly: true,
    emit: (block, el, ctx) => {
      const rawTarget = (block.params.targetState ?? '').trim();
      const url = (block.params.url ?? '').trim();
      const jsonField = (block.params.jsonField ?? '').trim();
      const fallback = block.params.fallback ?? 'Offline-Wert';
      const rawErrorTarget = (block.params.errorState ?? '').trim();
      const errorState = rawErrorTarget ? kIdent(rawErrorTarget) : '';
      const timeoutParsed = Number.parseInt(block.params.timeoutSeconds ?? '8', 10);
      const timeoutSeconds = Number.isFinite(timeoutParsed)
        ? Math.min(60, Math.max(1, timeoutParsed))
        : 8;
      // Verify the raw params, not the converted identifiers (kIdent('') is truthy).
      if (!rawTarget || !url) return emptyFragment();
      const targetState = kIdent(rawTarget);

      // The target state's Kotlin type decides how the loaded value is coerced, so the emitted code
      // type-checks even when the user picks an Int or Boolean state.
      const targetVar = ctx.project.sharedState.find((sv) => kIdent(sv.name) === targetState);
      const targetType = targetVar?.type ?? 'String';

      const scopeVar = `httpScope_${kIdent(el.id)}_${kIdent(block.id)}`;
      const resultVar = `httpResult_${kIdent(el.id)}_${kIdent(block.id)}`;
      const valueLiteral = kstr(fallback);

      const convert = (expr: string): string => {
        switch (targetType) {
          case 'Int':
            return `${expr}.trim().toIntOrNull() ?: (${valueLiteral}).trim().toIntOrNull() ?: 0`;
          case 'Float':
            return `${expr}.trim().toFloatOrNull() ?: (${valueLiteral}).trim().toFloatOrNull() ?: 0f`;
          case 'Boolean':
            return `${expr}.trim().equals("true", ignoreCase = true)`;
          default:
            return expr;
        }
      };

      const extract = jsonField
        ? `cfJsonField(cfHttpText(body), ${kstr(jsonField)}) ?: ${valueLiteral}`
        : `cfHttpText(body)`;

      return emptyFragment({
        imports: ['kotlinx.coroutines.Dispatchers', 'kotlinx.coroutines.launch', 'kotlinx.coroutines.withContext'],
        prelude: [`val ${scopeVar} = rememberCoroutineScope()`],
        event: [
          `${scopeVar}.launch {`,
          `    val ${resultVar} = withContext(Dispatchers.IO) {`,
          `        runCatching { cfHttpGet(${kstr(url)}, ${timeoutSeconds}) }`,
          '    }',
          `    ${resultVar}.fold(`,
          '        onSuccess = { body ->',
          `            appState.${targetState} = ${convert(extract)}`,
          ...(errorState ? [`            appState.${errorState} = false`] : []),
          '        },',
          '        onFailure = {',
          `            appState.${targetState} = ${convert(valueLiteral)}`,
          ...(errorState ? [`            appState.${errorState} = true`] : []),
          '        },',
          '    )',
          '}',
        ],
      });
    },
  },
];

export const BLOCK_MAP: Record<string, BlockDef> = Object.fromEntries(
  BLOCK_DEFS.map((b) => [b.type, b]),
);
