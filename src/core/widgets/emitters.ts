/**
 * Kotlin emitters for each Material 3 widget.
 *
 * Kept apart from the catalog definitions so that adding widgets (or a second target's renderers)
 * does not mean editing a thousand-line module. Nothing here is exported individually — the
 * catalog references these functions directly.
 */
import { findComponent, type Element, type ElementProps } from '../model';
import { isExternalHttpUrl } from '../mediaStore';
import { isPluginEnabled } from '../plugins';
import { boundStateName, resolveBinding } from '../bindings';
import {
  emptyFragment,
  kColor,
  kConstName,
  kIdent,
  kNum,
  kPascal,
  kstr,
  kTextTemplate,
  routeOf,
  safePackage,
  type EmitContextLike,
} from './shared';

function weight(el: Element): string {
  return el.props.bold ? 'FontWeight.Bold' : 'FontWeight.Normal';
}


/**
 * The only way an emitter may name a state variable.
 *
 * `fallback` is the local type used when the element has no binding, so an unbound widget keeps
 * exactly the behaviour it had before bindings existed.
 */
function bind(el: Element, c: EmitContextLike, fallback: 'String' | 'Boolean' | 'Int' | 'Float', seed: string) {
  return resolveBinding(el, c.project, fallback, seed);
}

export function emitText(el: Element, c: EmitContextLike): string[] {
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

export function emitButton(outlined: boolean) {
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

export function emitFab(el: Element, c: EmitContextLike): string[] {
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

export function emitTextField(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  const b = bind(el, c, 'String', '""');
  return [
    'OutlinedTextField(',
    `    value = ${b.read},`,
    ...c.callback(el, 'onValueChange', b.writeExpr('it')),
    `    placeholder = { Text(${c.stringExpr(String(f.placeholder ?? ''), el, 'placeholder')}) },`,
    '    singleLine = true,',
    `    shape = RoundedCornerShape(${c.d(f.radius, el, 'x')}),`,
    `    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = ${kColor(f.fg)}, unfocusedBorderColor = ${kColor(f.fg)}.copy(alpha = 0.6f)),`,
    `    modifier = ${c.modifier(el)}`,
    ')',
  ];
}

export function emitSwitch(el: Element, c: EmitContextLike): string[] {
  const b = bind(el, c, 'Boolean', el.props.checked ? 'true' : 'false');
  return [
    'Switch(',
    `    checked = ${b.read},`,
    ...c.callback(el, 'onCheckedChange', b.writeExpr('it')),
    `    colors = SwitchDefaults.colors(checkedTrackColor = ${kColor(el.props.fg)}),`,
    `    modifier = ${c.modifier(el)}`,
    ')',
  ];
}

export function emitCheckbox(el: Element, c: EmitContextLike): string[] {
  const b = bind(el, c, 'Boolean', el.props.checked ? 'true' : 'false');
  return [
    'Checkbox(',
    `    checked = ${b.read},`,
    ...c.callback(el, 'onCheckedChange', b.writeExpr('it')),
    `    colors = CheckboxDefaults.colors(checkedColor = ${kColor(el.props.fg)}),`,
    `    modifier = ${c.modifier(el)}`,
    ')',
  ];
}

export function emitSlider(el: Element, c: EmitContextLike): string[] {
  const fg = kColor(el.props.fg);
  const b = bind(el, c, 'Float', `${kNum(el.props.value / 100)}f`);
  const boundVar = b.stateName
    ? c.project.sharedState.find((sv) => sv.name === b.stateName)
    : undefined;
  const isInt = boundVar?.type === 'Int';
  if (isInt) {
    c.extraImports.add('kotlin.math.roundToInt');
  }
  return [
    'Slider(',
    `    value = ${isInt ? `${b.read}.toFloat()` : b.read},`,
    ...c.callback(el, 'onValueChange', b.writeExpr(isInt ? 'it.roundToInt()' : 'it')),
    `    colors = SliderDefaults.colors(thumbColor = ${fg}, activeTrackColor = ${fg}),`,
    `    modifier = ${c.modifier(el)}`,
    ')',
  ];
}

export function emitCard(el: Element, c: EmitContextLike): string[] {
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

export function emitImage(el: Element, c: EmitContextLike): string[] {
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
    // Placeholder copy is what the user sees until an image is chosen — translatable like any label.
    `    Text(${c.stringExpr('Bild', el, 'placeholder')}, color = ${kColor(f.fg)}, fontSize = 14.sp)`,
    '}',
  ];
}


/**
 * A real `LazyColumn` bound to a list state variable.
 *
 * Before this, a "list screen" meant N duplicated rows in the document. Now the document stores one
 * item template and the state holds the collection, so the generated app scrolls and recycles.
 *
 * The item template is the widget's own text field (`props.text`), rendered once inside `items()`.
 * When the element is not bound to a `List<…>` state variable the emitter falls back to a static
 * column so the export never breaks — validation reports the missing binding as an error.
 */
/**
 * The record fields a list widget may place, and the Kotlin expression for each.
 *
 * A `List<Record>` row is rendered from the *element's props* rather than from a nested element
 * tree: the design surface stays a single widget (so it can be picked up, aligned and animated like
 * any other), while the emitter still produces a real row layout. The field names are Contract
 * between the row data and the design — `recordFields` on the catalog entry documents them.
 */
const RECORD_FIELDS: Array<{ prop: string; expr: (item: string) => string; kind: 'text' | 'number' }> = [
  { prop: 'text', expr: (item) => `${item}.title`, kind: 'text' },
  { prop: 'subtitle', expr: (item) => `${item}.subtitle`, kind: 'text' },
  { prop: 'trailing', expr: (item) => `${item}.value`, kind: 'text' },
];

/**
 * `LazyList` — the one widget where binding changes the emitted *shape*, not just a variable.
 *
 * Three states, all legitimate:
 *   1. bound to `List<String>`         → `LazyColumn { items(...) { Text(item) } }`
 *   2. bound to `List<Record>`         → keyed `items()`, one row per record, fields from props
 *   3. bound to `List<Record>` + a component row (`props.itemComponentId`) → keyed `items()` where
 *      each row is the component composable. This is the Repeater: one master, N rows, no copy.
 *   4. unbound                         → a static `Column` with the row template, so the designer
 *      still designs the row. Deliberately *not* a validation error: an empty list is a state the
 *      app can legitimately start in.
 */
export function emitLazyList(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  const stateName = boundStateName(f.bind);
  const stateVar = stateName ? c.project.sharedState.find((sv) => sv.name === stateName) : undefined;
  const isStringList = stateVar?.type === 'List<String>';
  const isRecordList = stateVar?.type === 'List<Record>';
  const componentId = typeof f.itemComponentId === 'string' ? f.itemComponentId : '';
  const rowComponent = componentId ? findComponent(c.project, componentId) : undefined;

  if (!isStringList && !isRecordList) {
    // Unbound: render the template once.
    return [
      `Column(modifier = ${c.modifier(el)}, verticalArrangement = Arrangement.spacedBy(${c.d(Number(f.spacing ?? 8), el, 'y')})) {`,
      `    Text(${c.textExpr(el)}, color = ${kColor(f.fg)}, fontSize = ${c.sp(f.fontSize, el)})`,
      '}',
    ];
  }

  c.extraImports.add('androidx.compose.foundation.lazy.LazyColumn');
  c.extraImports.add('androidx.compose.foundation.lazy.items');

  const spacing = c.d(Number(f.spacing ?? 8), el, 'y');
  const row = (indent: string): string[] => {
    if (isStringList) {
      return [`${indent}Text(item, color = ${kColor(f.fg)}, fontSize = ${c.sp(f.fontSize, el)})`];
    }
    if (rowComponent) {
      // The row component is instantiated once per record. Its first override parameter receives the
      // record's title — the same contract the inspector shows, so preview and export cannot disagree.
      const overrides = rowComponent.overridable ?? [];
      if (overrides.length === 0) {
        return [`${indent}CF${kPascal(rowComponent.name)}(modifier = Modifier.fillMaxWidth())`];
      }
      return [
        `${indent}CF${kPascal(rowComponent.name)}(`,
        `${indent}    ${'text0'} = item.title,`,
        `${indent}    modifier = Modifier.fillMaxWidth(),`,
        `${indent})`,
      ];
    }
    return RECORD_FIELDS.filter((field) => String(f[field.prop] ?? '').trim()).flatMap((field) => [
      `${indent}Text(${field.expr('item')}, color = ${kColor(field.prop === 'text' ? String(f.fg ?? '') : String(f.subtitleFg ?? f.fg ?? ''))}, fontSize = ${c.sp(f.fontSize, el)}, fontWeight = ${field.prop === 'text' ? 'FontWeight.Bold' : 'FontWeight.Normal'})`,
    ]);
  };

  return [
    `LazyColumn(`,
    `    modifier = ${c.modifier(el)},`,
    `    verticalArrangement = Arrangement.spacedBy(${spacing})`,
    ') {',
    isRecordList
      ? `    items(appState.${stateName}, key = { it.id }) { item ->`
      : `    items(appState.${stateName}) { item ->`,
    ...row('        '),
    '    }',
    '}',
  ];
}

export function emitDivider(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  return [
    'Box(',
    `    modifier = ${c.modifier(el)}`,
    `        .clip(RoundedCornerShape(${c.d(f.radius, el, 'x')}))`,
    `        .background(${kColor(f.bg)})`,
    ')',
  ];
}

export function emitProgress(el: Element, c: EmitContextLike): string[] {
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

export function emitTopBar(el: Element, c: EmitContextLike): string[] {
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

export function emitBottomBar(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  const items = parseItemList(f.items, ['Home', 'Suche', 'Profil']);
  const ev = c.eventLines(el);
  const b = bind(el, c, 'Int', String(Math.max(0, Math.round(Number(f.value ?? 0)))));
  return [
    'NavigationBar(',
    `    modifier = ${c.modifier(el)},`,
    `    containerColor = ${kColor(f.bg)}`,
    ') {',
    ...items.flatMap((label, idx) => [
      '    NavigationBarItem(',
      `        selected = ${b.read} == ${idx},`,
      '        onClick = {',
      `            ${b.writeExpr(String(idx))}`,
      ...ev.map((l) => `            ${l.replace(/\bit\b/g, String(idx))}`),
      '        },',
      // The icon is the label's initial — a glyph, not language. Registering it produced a resource
      // per letter and then a second one for the label, because the keys collided.
      `        icon = { Text(${kstr(label.slice(0, 1).toUpperCase())}, fontWeight = FontWeight.Bold) },`,
      `        label = { Text(${c.itemExpr(label, el, 'items', idx)}, fontSize = 11.sp) },`,
      `        colors = NavigationBarItemDefaults.colors(selectedIconColor = ${kColor(f.fg)}, selectedTextColor = ${kColor(f.fg)})`,
      '    )',
    ]),
    '}',
  ];
}

export function emitChip(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  const ev = c.eventLines(el);
  const b = bind(el, c, 'Boolean', el.props.checked ? 'true' : 'false');
  const boundVar = b.stateName
    ? c.project.sharedState.find((sv) => sv.name === b.stateName)
    : undefined;
  const isString = boundVar?.type === 'String';
  const chipLabelLiteral = kstr(f.text ?? '');
  return [
    'FilterChip(',
    `    selected = ${isString ? `${b.read} == ${chipLabelLiteral}` : b.read},`,
    '    onClick = {',
    ...(isString
      ? [
          `        val it = if (${b.read} == ${chipLabelLiteral}) "" else ${chipLabelLiteral}`,
          `        ${b.writeExpr('it')}`,
        ]
      : [
          `        val it = !${b.read}`,
          `        ${b.writeExpr('it')}`,
        ]),
    ...ev.map((l) => `        ${l}`),
    '    },',
    `    label = { Text(text = ${c.textExpr(el)}, fontSize = ${c.sp(f.fontSize, el)}) },`,
    `    shape = RoundedCornerShape(${c.d(f.radius, el, 'x')}),`,
    `    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = ${kColor(f.bg)}, selectedLabelColor = ${kColor(f.fg)}),`,
    `    modifier = ${c.modifier(el)}`,
    ')',
  ];
}

export function emitRadioGroup(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  c.extraImports.add('androidx.compose.foundation.layout.Column');
  c.extraImports.add('androidx.compose.foundation.layout.Row');
  c.extraImports.add('androidx.compose.foundation.layout.Arrangement');
  const items = parseItemList(f.items, ['Option A', 'Option B', 'Option C']);
  const ev = c.eventLines(el);
  const b = bind(el, c, 'Int', String(Math.max(0, Math.round(Number(f.value ?? 0)))));
  const boundVar = b.stateName
    ? c.project.sharedState.find((sv) => sv.name === b.stateName)
    : undefined;
  const isString = boundVar?.type === 'String';
  return [
    `Column(modifier = ${c.modifier(el)}, verticalArrangement = Arrangement.spacedBy(4.dp)) {`,
    ...items.flatMap((label, idx) => {
      const choiceVal = isString ? kstr(label) : String(idx);
      return [
        '    Row(',
        '        verticalAlignment = Alignment.CenterVertically,',
        '        modifier = Modifier.fillMaxWidth().clickable {',
        `            ${b.writeExpr(choiceVal)}`,
        ...ev.map((l) => `            ${l.replace(/\bit\b/g, choiceVal)}`),
        '        }',
        '    ) {',
        '        RadioButton(',
        `            selected = ${b.read} == ${choiceVal},`,
        '            onClick = {',
        `                ${b.writeExpr(choiceVal)}`,
        ...ev.map((l) => `                ${l.replace(/\bit\b/g, choiceVal)}`),
        '            },',
        `            colors = RadioButtonDefaults.colors(selectedColor = ${kColor(f.fg)})`,
        '        )',
        `        Text(text = ${kstr(label)}, fontSize = ${c.sp(f.fontSize, el)}, color = Color(0xFF1C1B1F))`,
        '    }',
      ];
    }),
    '}',
  ];
}

export function emitBadge(el: Element, c: EmitContextLike): string[] {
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

export function emitIconButton(el: Element, c: EmitContextLike): string[] {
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

export function emitListItem(el: Element, c: EmitContextLike): string[] {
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

export function emitStackContainer(axis: 'column' | 'row') {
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
