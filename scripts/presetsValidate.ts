/**
 * `presets:validate` — is the preset library well-formed?
 *
 * This is the guardrail for P1.3, and it is deliberately a *command* rather than a test: a new preset
 * is a JSON file, and the person adding it should not have to run vitest to learn that their widget
 * name has a typo. `doctor` calls the same module, so CI and the contributor get identical verdicts.
 *
 * Checks (all from `src/core/presets.ts` + the real widget catalog):
 *   - every file decodes and matches the format (`kind`, required fields, no unknown fields)
 *   - id == file name, ids unique
 *   - every referenced widget type exists in the catalog (`lazy-list`, not `lazy_list`)
 *   - every snippet id reference (`$uid:<name>`) resolves to an element in the same preset
 *   - every `$theme.<token>` is a real theme token
 *   - no target-specific code (Compose/Kotlin strings) in the payload
 *   - manifest ↔ library agreement
 *
 * Usage:
 *   node scripts/run.mjs presets:validate [--json] [--write-manifest] [--fail-on-warn]
 */
import fs from 'node:fs';
import path from 'node:path';
import { abs, c, table } from './lib/registry.mjs';

interface Args {
  flags: Record<string, string | boolean>;
  root: string;
  jiti: any;
}

const SRC_DIR = 'src/presets';

export default async function presetsValidate({ flags, root, jiti }: Args): Promise<number> {
  const json = Boolean(flags.json);
  const failOnWarn = Boolean(flags['fail-on-warn']);
  const writeManifest = Boolean(flags['write-manifest']);

  const presetsMod = await jiti.import(abs(root, 'src/core/presets.ts'));
  const catalog = await jiti.import(abs(root, 'src/core/widgets/catalog.ts'));
  const widgetTypes = new Set<string>(catalog.WIDGET_DEFS.map((w: { type: string }) => w.type));

  const dir = abs(root, SRC_DIR);
  const files = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'manifest.json').sort()
    : [];

  const payloads = files.map((file) => {
    const full = path.join(dir, file);
    let raw: unknown = null;
    let parseError: string | null = null;
    try {
      raw = JSON.parse(fs.readFileSync(full, 'utf8'));
    } catch (error) {
      parseError = error instanceof Error ? error.message : String(error);
    }
    return { file: `${SRC_DIR}/${file}`, raw, parseError };
  });

  // A JSON syntax error is not a validation issue — it has no id yet. Report it separately so the
  // message can name the line, which is the only thing that helps.
  const broken = payloads.filter((p) => p.parseError);
  if (broken.length > 0) {
    if (json) {
      console.log(JSON.stringify({ ok: false, parseErrors: broken }, null, 2));
    } else {
      console.error(c.red(`${broken.length} preset file(s) are not valid JSON:`));
      for (const b of broken) console.error(`  ${b.file}\n    ${b.parseError}`);
    }
    return 2;
  }

  const manifestPath = path.join(dir, 'manifest.json');
  let manifest: { version: number; categories: any[] };
  if (writeManifest) {
    const built = presetsMod.buildManifest(
      payloads.map((p) => p.raw as { category: string }).filter((raw) => Boolean(raw?.category)),
    );
    fs.writeFileSync(manifestPath, `${JSON.stringify(built, null, 2)}\n`);
    manifest = built;
    if (!json) console.log(c.dim(`Wrote ${SRC_DIR}/manifest.json (${files.length} presets).`));
  } else if (fs.existsSync(manifestPath)) {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } else {
    console.error(c.red(`${SRC_DIR}/manifest.json is missing — run with --write-manifest.`));
    return 2;
  }

  const { issues, presets } = presetsMod.validatePresets(payloads, manifest);

  // ── Checks the format module cannot do alone: they need the catalog and the token table. ──────
  for (const preset of presets) {
    if (preset.kind === 'snippet') {
      const names = new Set<string>();
      for (const [index, element] of preset.elements.entries()) {
        if (!widgetTypes.has(element.type)) {
          issues.push({
            presetId: preset.id,
            level: 'error',
            message: `elements[${index}] (${element.name}): unknown widget type "${element.type}" — run 'node scripts/run.mjs catalog' for the list`,
          });
        }
        const ref = /^\$uid:(.+)$/.exec(String(element.id ?? ''));
        if (ref) names.add(ref[1]);
        for (const block of element.blocks ?? []) {
          for (const value of Object.values((block as { params?: Record<string, unknown> }).params ?? {})) {
            const target = /^\$uid:(.+)$/.exec(String(value));
            if (target && !names.has(target[1])) {
              issues.push({
                presetId: preset.id,
                level: 'error',
                message: `elements[${index}].blocks: "${value}" refers to an element that does not exist (or comes later)`,
              });
            }
          }
        }
        for (const ref2 of presetsMod.themeRefs(element)) {
          // `token` arrives without the `$theme.` prefix, possibly with `+4`/`-4` appended.
          const [, base, op] = /^([a-zA-Z]+)([+-]\d+(?:\.\d+)?)?$/.exec(ref2.token) ?? [];
          if (!base) {
            issues.push({
              presetId: preset.id,
              level: 'error',
              message: `elements[${index}].${ref2.path}: "${ref2.token}" is not a theme reference`,
            });
            continue;
          }
          if (!presetsMod.THEME_TOKENS.includes(base)) {
            issues.push({
              presetId: preset.id,
              level: 'error',
              message: `elements[${index}].${ref2.path}: unknown theme token "$theme.${base}"`,
            });
          } else if (op && base !== 'defaultRadius') {
            // Arithmetic is for "one step rounder than the theme"; a colour with +4 means the author
            // misunderstood the token, and the emitter would produce a broken colour string.
            issues.push({
              presetId: preset.id,
              level: 'error',
              message: `elements[${index}].${ref2.path}: arithmetic is only allowed on numeric tokens, not "${base}"`,
            });
          }
        }
      }
      // A snippet is inserted into a document; it may not carry screens or state.
      if ('document' in preset) {
        issues.push({ presetId: preset.id, level: 'error', message: 'a snippet must not have a "document"' });
      }
    } else {
      for (const widgetType of collectElementTypes(preset.document)) {
        if (!widgetTypes.has(widgetType)) {
          issues.push({
            presetId: preset.id,
            level: 'error',
            message: `document uses unknown widget type "${widgetType}"`,
          });
        }
      }
    }
  }

  const errors = issues.filter((i: { level: string }) => i.level === 'error');
  const warnings = issues.filter((i: { level: string }) => i.level === 'warn');

  if (json) {
    console.log(
      JSON.stringify(
        { ok: errors.length === 0, presets: presets.length, errors, warnings },
        null,
        2,
      ),
    );
  } else {
    const kindCount = { app: 0, snippet: 0 };
    for (const preset of presets) kindCount[preset.kind as 'app' | 'snippet'] += 1;
    console.log('');
    console.log(
      c.bold('Preset library') +
        c.dim(`  ${presets.length} presets (${kindCount.app} apps, ${kindCount.snippet} snippets)`),
    );
    console.log(
      table(
        ['id', 'kind', 'category', ''],
        presets.map((preset: any) => [
          preset.id,
          preset.kind,
          preset.category,
          preset.kind === 'snippet' ? `${preset.elements.length} el` : `${(preset.document as { screens?: unknown[] }).screens?.length ?? 0} scr`,
        ]),
      ),
    );
    if (issues.length > 0) {
      console.log('');
      for (const issue of issues) {
        const icon = issue.level === 'error' ? c.red('✘') : c.yellow('!');
        console.log(`${icon} ${issue.presetId}: ${issue.message}`);
      }
    }
    console.log('');
    console.log(
      errors.length === 0
        ? c.green(
            `Preset library valid${warnings.length ? ` (${warnings.length} warning${warnings.length === 1 ? '' : 's'})` : ''}.`,
          )
        : c.red(`${errors.length} error(s) — see above.`),
    );
    console.log('');
  }

  if (errors.length > 0) return 2;
  if (failOnWarn && warnings.length > 0) return 1;
  return 0;
}

/** Every element type in an app document, including components and nested screens. */
function collectElementTypes(document: unknown): string[] {
  const types = new Set<string>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value && typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      if (typeof obj.type === 'string' && typeof obj.x === 'number') types.add(obj.type);
      for (const v of Object.values(obj)) visit(v);
    }
  };
  visit(document);
  return [...types];
}
