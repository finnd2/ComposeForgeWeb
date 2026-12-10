/**
 * `new-widget <type>` — scaffold a widget across every registration point.
 *
 * The point is not code generation. It is that **the scaffolder knows the checklist**, so a fifth
 * registration point added later forces this file to be updated (its self-test fails otherwise) and
 * nobody ships a widget that only exists in two of four places.
 *
 * What it writes:
 *   1. catalog entry        src/core/widgets/catalog.ts        (inserted into the right category block)
 *   2. emitter stub         src/core/widgets/emitters.ts       (valid, minimal Compose)
 *   3. renderer face        src/components/renderers/<type>.tsx (isolated, testable)
 *   4. renderer registry    src/components/renderers/index.ts
 *   5. inspector labels     src/components/inspector/fieldLabels.ts (FIELD_LABELS)
 *   6. model props          src/core/model.ts                  (ElementProps + BASE_PROPS)
 *   7. fixtures             nothing — catalog-driven, the golden appears automatically
 *
 * Usage:
 *   node scripts/run.mjs new-widget tag-list --label="Tag-Liste" --category=Aktionen \
 *        [--event=click] [--size=200x40] [--props=text,bg,fg] [--dry-run] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { abs, c, readSource, WIDGET_POINTS } from './lib/registry.mjs';

interface Args {
  flags: Record<string, string | boolean>;
  positional: string[];
  root: string;
}

const HEADER = 'Scaffolded by scripts/newWidget.ts —';

export default async function newWidget({ flags, positional, root }: Args): Promise<number> {
  const rawType = positional[0];
  if (!rawType) {
    console.error(
      'Usage: node scripts/run.mjs new-widget <type> [--label="…"] [--category="…"] [--event=click]\n' +
        '       [--size=200x40] [--props=text,bg,fg] [--dry-run] [--json]',
    );
    return 2;
  }

  // Widget types become JSX keys and Kotlin identifiers downstream; reject anything that would need
  // escaping at three layers.
  if (!/^[a-z][a-z0-9-]*$/.test(rawType)) {
    console.error(
      `Invalid type "${rawType}": use lowercase letters, digits and dashes, starting with a letter.`,
    );
    return 2;
  }

  const project = loadProjects(root);
  if (project.types.has(rawType)) {
    console.error(
      `Widget "${rawType}" already exists in the catalog.\n` +
        `To add a variant, pick a distinct type (e.g. "${rawType}-compact").`,
    );
    return 2;
  }

  const str = (v: unknown, fallback: string) => (typeof v === 'string' && v ? v : fallback);
  const label = str(flags.label, titleCase(rawType));
  const category = str(flags.category, 'Aktionen');
  const event = str(flags.event, 'click');
  const [w, h] = str(flags.size, '200x40')
    .split('x')
    .map((n) => Math.max(8, Number(n) || 0));
  const propKeys = str(flags.props, 'text,bg,fg,radius')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const componentName = rawType
    .split('-')
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join('');

  const knownCategories = project.categories;
  if (!knownCategories.includes(category)) {
    console.error(
      `Unknown category "${category}".\n\nKnown categories: ${knownCategories.join(', ')}\n` +
        'A new category also needs a short label in InspectorPanel/CATEGORY_SHORT_LABELS — do that by hand.',
    );
    return 2;
  }

  // ── plan: every byte to be written, computed before anything touches disk ──────────────
  const plan: Array<{ file: string; edit: string; note: string }> = [];

  plan.push({
    file: WIDGET_POINTS.catalog,
    edit: catalogEdit(project, { rawType, label, category, w, h, event, propKeys, componentName }),
    note: `catalog entry in category "${category}" (+ emitter import)`,
  });
  plan.push({
    file: WIDGET_POINTS.emitters,
    edit: emitterEdit(root, { rawType, componentName }),
    note: `emitter ${emitterName(rawType)}`,
  });
  plan.push({
    file: `src/components/renderers/${rawType}.tsx`,
    edit: rendererFile({ rawType, label, componentName }),
    note: 'renderer face (new file)',
  });
  plan.push({
    file: WIDGET_POINTS.renderers,
    edit: rendererRegistryEdit(root, { rawType, componentName }),
    note: 'renderer registry entry + import',
  });
  plan.push({
    file: WIDGET_POINTS.fieldLabels,
    edit: fieldLabelsEdit(root, propKeys),
    note: `inspector labels for ${propKeys.join(', ')}`,
  });
  plan.push({
    file: 'src/core/model.ts',
    edit: modelEdit(root, propKeys),
    note: 'ElementProps + BASE_PROPS entries',
  });

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          type: rawType,
          label,
          category,
          event,
          size: `${w}x${h}`,
          props: propKeys,
          componentName,
          files: plan.map((p) => ({ file: p.file, note: p.note })),
        },
        null,
        2,
      ),
    );
    if (flags['dry-run']) return 0;
  } else {
    console.log('');
    console.log(c.bold(`New widget: ${rawType}`) + c.dim(`  (${label}, ${category}, ${w}×${h})`));
    console.log('');
    for (const step of plan) console.log(`  ${c.green('+')} ${step.file}  ${c.dim(step.note)}`);
    console.log('');
  }

  if (flags['dry-run']) {
    for (const step of plan) {
      console.log(c.dim(`── ${step.file} ─────────────────────────────`));
      console.log(step.edit);
      console.log('');
    }
    console.log(c.yellow('Dry run: nothing was written. Re-run without --dry-run to apply.'));
    console.log('');
    return 0;
  }

  // ── apply ──────────────────────────────────────────────────────────────────────────────
  for (const step of plan) {
    const full = abs(root, step.file);
    if (step.edit.startsWith('__NEW_FILE__')) {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, step.edit.slice('__NEW_FILE__\n'.length));
      continue;
    }
    const before = readSource(root, step.file);
    if (!before) {
      console.error(`${step.file} not found — the registration points moved. Update scripts/newWidget.ts.`);
      return 2;
    }
    fs.writeFileSync(full, step.edit);
  }

  console.log(c.green('Applied. Next steps that need a human decision:'));
  console.log('');
  console.log(`  1. ${c.bold('Give the renderer a real face.')}`);
  console.log(`     src/components/renderers/${rawType}.tsx currently renders a labelled box.`);
  console.log(`     That is deliberate: the widget is *registered* and visible, not yet *designed*.`);
  console.log(`  2. ${c.bold('Write the Kotlin emitter.')}`);
  console.log(`     ${emitterName(rawType)}() in widgets/emitters.ts is a minimal valid widget.`);
  console.log(`  3. ${c.bold('Review the golden diff.')}`);
  console.log('     `npx vitest run -u src/core/emitter.golden.test.ts` — the new snapshot is the review.');
  console.log(`  4. ${c.bold('Run the rails.')}`);
  console.log('     `npx tsc --noEmit && npx vitest run` and `node scripts/run.mjs doctor`.');
  console.log('');
  return 0;
}

// ── text generation ─────────────────────────────────────────────────────────────────────

function titleCase(raw: string): string {
  return raw
    .split('-')
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join(' ');
}

function emitterName(rawType: string): string {
  return (
    'emit' +
    rawType
      .split('-')
      .map((p) => p[0].toUpperCase() + p.slice(1))
      .join('')
  );
}

function loadProjects(root: string) {
  const catalog = readSource(root, WIDGET_POINTS.catalog);
  const types = new Set(Array.from(catalog.matchAll(/^\s{4}type: '([^']+)'/gm), (m) => m[1]));
  const categories = Array.from(
    new Set(Array.from(catalog.matchAll(/^\s{4}category: '([^']+)'/gm), (m) => m[1])),
  );
  return { catalog, types, categories };
}

/** Inserts after the last entry of the same category, so the file stays grouped. */
function catalogEdit(
  project: ReturnType<typeof loadProjects>,
  spec: {
    rawType: string;
    label: string;
    category: string;
    w: number;
    h: number;
    event: string;
    propKeys: string[];
    componentName: string;
  },
): string {
  const { catalog } = project;
  const entry = `  {
    type: '${spec.rawType}',
    label: ${JSON.stringify(spec.label)},
    category: '${spec.category}',
    w: ${spec.w},
    h: ${spec.h},
    props: { ${spec.propKeys.map((p) => `${p}: ${defaultFor(p)}`).join(', ')} },
    fields: [${spec.propKeys.map((p) => `'${p}'`).join(', ')}],
    event: '${spec.event}',
    acceptsText: true,
    emit: ${emitterName(spec.rawType)},
    // ${HEADER} uncomment to give the widget local state:
    // state: (el) => [\`var value_\${el.id} by remember { mutableStateOf("") }\`],
  },
`;

  // Find the last catalog entry belonging to the requested category.
  const entryRe = /\n  \{\n    type: '[^']+',[\s\S]*?\n  \},\n/g;
  let lastEnd = -1;
  for (const m of catalog.matchAll(entryRe)) {
    const block = m[0];
    if (block.includes(`category: '${spec.category}'`)) {
      lastEnd = m.index + m[0].length;
    }
  }

  const withEntry =
    lastEnd === -1
      ? // Category exists nowhere yet: append at the end of the array.
        (() => {
          const close = catalog.lastIndexOf('\n];');
          return catalog.slice(0, close + 1) + entry + catalog.slice(close + 1);
        })()
      : catalog.slice(0, lastEnd) + entry + catalog.slice(lastEnd);

  return withEmitterImport(withEntry, spec.rawType);
}

/** The catalog references emitters by name, so the import block is a registration point too. */
function withEmitterImport(source: string, rawType: string): string {
  const name = emitterName(rawType);
  if (source.includes(`  ${name},`)) return source;
  // Insert alphabetically-ish: after the last existing `emit,` line in the import block.
  return source.replace(/(import \{\n(?:  emit[A-Za-z0-9_]+,\n)+)/, `$1  ${name},\n`);
}

function defaultFor(prop: string): string {
  const defaults: Record<string, string> = {
    text: "'Text'",
    bg: "'#6750A4'",
    fg: "'#FFFFFF'",
    radius: '12',
    fontSize: '16',
    bold: 'true',
    align: "'left'",
    placeholder: "'Eingabe…'",
    icon: "'★'",
    items: "'A,B,C'",
    spacing: '8',
    padding: '12',
    checked: 'true',
    value: '50',
    subtitle: "''",
    trailing: "''",
  };
  return defaults[prop] ?? "''";
}

function emitterEdit(root: string, spec: { rawType: string; componentName: string }): string {
  const name = emitterName(spec.rawType);
  const source = readSource(root, WIDGET_POINTS.emitters);
  const stub = `
/**
 * ${spec.rawType} — ${HEADER} minimal valid Compose.
 * Replace the body with the real widget; the golden snapshot is the review.
 */
export function ${name}(el: Element, c: EmitContextLike): string[] {
  const f = el.props;
  return [
    'Box(',
    '    modifier = ' + c.modifier(el) + '.background(' + kColor(f.bg) + ', RoundedCornerShape(' + c.d(f.radius, el, 'x') + ')),',
    '    contentAlignment = Alignment.Center,',
    ') {',
    '    Text(' + c.textExpr(el) + ', color = ' + kColor(f.fg) + ')',
    '}',
  ];
}
`;
  return source.trimEnd() + '\n' + stub;
}

function rendererFile(spec: { rawType: string; label: string; componentName: string }): string {
  return `__NEW_FILE__
/**
 * ${spec.label} (\`${spec.rawType}\`) — ${HEADER} placeholder face.
 *
 * It renders a deliberately plain box so the widget is visible on the canvas immediately and the
 * golden tests have something to snapshot. Replace the body with the real appearance; keep the face
 * free of \`doc\` and controller access so it stays testable in isolation.
 */
import React from 'react';
import type { WidgetFace } from './types';

export const ${spec.componentName}Face: WidgetFace = ({ props, text, rad, fillStyle, customShadow, customBorder, baseOpacity, baseRotation, wrapVisual }) => {
  void baseOpacity;
  void baseRotation;
  return wrapVisual(
    <div
      className="w-full h-full flex items-center justify-center select-none overflow-hidden"
      style={{
        ...fillStyle,
        color: props.fg,
        borderRadius: \`\${rad}px\`,
        border: customBorder,
        boxShadow: customShadow,
      }}
    >
      <span className="text-xs font-semibold truncate max-w-full px-1">{text || '${spec.label}'}</span>
    </div>,
  );
};
`;
}

function rendererRegistryEdit(root: string, spec: { rawType: string; componentName: string }): string {
  const source = readSource(root, WIDGET_POINTS.renderers);
  const importLine = `import { ${spec.componentName}Face } from './${spec.rawType}';`;
  const withImport = source.replace(
    /(import \{ [A-Za-z0-9]+Face \} from '\.\/[a-z0-9-]+';\n)(?![\s\S]*import \{ [A-Za-z0-9]+Face \} from '\.\/)/,
    `$1${importLine}\n`,
  );
  // Anchor on the closing brace of the RENDERERS literal itself — the file ends with a type export,
  // so anchoring on end-of-file silently produced an entry that was never registered.
  return withImport.replace(
    /(export const RENDERERS[^=]*=\s*\{[\s\S]*?)\n\};/,
    `$1\n  '${spec.rawType}': ${spec.componentName}Face,\n};`,
  );
}

function fieldLabelsEdit(root: string, propKeys: string[]): string {
  const source = readSource(root, WIDGET_POINTS.fieldLabels);
  const block = /const FIELD_LABELS[^=]*=\s*\{([\s\S]*?)\n\};/.exec(source);
  const existing = block
    ? new Set(Array.from(block[1].matchAll(/^\s{2}([a-zA-Z0-9_]+):/gm), (m) => m[1]))
    : new Set<string>();
  const missing = propKeys.filter((p) => !existing.has(p));
  if (missing.length === 0) return source;
  const additions = missing.map((p) => `  ${p}: '${humanize(p)}',`).join('\n');
  // Anchor on the closing brace of the table itself. The old anchor was the next declaration in
  // `InspectorPanel.tsx`; now the table is a module of its own, so the end of the literal is the
  // last thing in the file and an anchor on a following symbol would silently match nothing.
  const patched = source.replace(/(const FIELD_LABELS[^=]*=\s*\{[\s\S]*?)\n\};/, `$1\n${additions}\n};`);
  if (patched === source) {
    throw new Error(`could not extend FIELD_LABELS in ${WIDGET_POINTS.fieldLabels}`);
  }
  return patched;
}

function humanize(prop: string): string {
  return prop
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (ch) => ch.toUpperCase())
    .trim();
}

function modelEdit(root: string, propKeys: string[]): string {
  const source = readSource(root, 'src/core/model.ts');
  const specBlock = /export interface ElementProps \{([\s\S]*?)\n\}/.exec(source);
  const baseBlock = /export const BASE_PROPS: ElementProps = \{([\s\S]*?)\n\};/.exec(source);
  const declared = specBlock
    ? new Set(Array.from(specBlock[1].matchAll(/^\s{2}([a-zA-Z0-9_]+)\??:/gm), (m) => m[1]))
    : new Set<string>();
  const missing = propKeys.filter((p) => !declared.has(p));
  if (missing.length === 0) return source;

  let out = source.replace(
    /(export interface ElementProps \{[\s\S]*?)\n  \[key: string\]: unknown;/,
    (_m, head) => `${head}\n${missing.map((p) => `  ${p}?: string;`).join('\n')}\n  [key: string]: unknown;`,
  );
  out = out.replace(/(export const BASE_PROPS: ElementProps = \{[\s\S]*?)\n\};/, (_m, head) => `${head}\n${missing.map((p) => `  ${p}: '',`).join('\n')}\n};`);
  void baseBlock;
  return out;
}
