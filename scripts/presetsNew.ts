/**
 * `presets:new <id>` — scaffold a preset JSON file and refresh the manifest.
 *
 * The P1.3 exit criterion is "adding a preset = dropping a JSON file + running validate". This command
 * removes the "what fields does it take" step: it writes a snippet that already validates, so the
 * first run of `presets:validate` after editing is about the content, not the shape.
 *
 * Usage:
 *   node scripts/run.mjs presets:new hero_card --name="Hero-Karte" --category=Header \
 *        [--kind=snippet|app] [--dry-run] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { abs, c } from './lib/registry.mjs';

interface Args {
  flags: Record<string, string | boolean>;
  positional: string[];
  root: string;
  jiti: any;
}

const SRC_DIR = 'src/presets';

export default async function presetsNew({ flags, positional, root, jiti }: Args): Promise<number> {
  const id = positional[0];
  if (!id) {
    console.error(
      'Usage: node scripts/run.mjs presets:new <id> [--name="…"] [--category=Header] [--kind=snippet|app]',
    );
    return 2;
  }

  if (!/^[a-z][a-z0-9_-]*$/.test(id)) {
    console.error(`Invalid id "${id}": lowercase letters, digits, dashes and underscores, starting with a letter.`);
    return 2;
  }

  const kind = String(flags.kind ?? 'snippet');
  if (kind !== 'snippet' && kind !== 'app') {
    console.error(`--kind must be "snippet" or "app", got "${kind}".`);
    return 2;
  }

  const presetsMod = await jiti.import(abs(root, 'src/core/presets.ts'));
  const dir = abs(root, SRC_DIR);
  const target = path.join(dir, `${id}.json`);
  // The file name *is* the id, so an existing file means an existing preset.
  if (fs.existsSync(target)) {
    console.error(`"${id}" already exists (${SRC_DIR}/${id}.json). Pick another id or edit the file.`);
    return 2;
  }

  const name = String(flags.name ?? id.replace(/[_-]+/g, ' '));
  const category = String(flags.category ?? 'Eigene');
  const description = String(flags.description ?? '');

  const body =
    kind === 'snippet'
      ? {
          id,
          kind,
          name,
          category,
          description,
          elements: [
            {
              type: 'card',
              id: '$uid',
              name: `${name} Karte`,
              x: 16,
              y: '$y',
              w: 328,
              h: 120,
              props: {
                bg: '$theme.surface',
                radius: '$theme.defaultRadius',
                elevation: 2,
                borderWidth: 1,
                borderColor: '$theme.outline',
              },
            },
            {
              type: 'text',
              id: '$uid:titel',
              name: `${name} Titel`,
              x: 32,
              y: '$y',
              w: 280,
              h: 28,
              props: { text: name, fg: '$theme.onSurface', fontSize: 16, bold: true },
            },
          ],
        }
      : {
          id,
          kind,
          name,
          category,
          description,
          accent: '#6750A4',
          highlights: [],
          // An app preset is a full document. Scaffolding one by hand is not the intended flow —
          // build it in the studio and export it (`--kind=app --from=<file>`), or start from a
          // copy of an existing app preset.
          document: {
            schemaVersion: 0,
            screens: [],
          },
        };

  const dryRun = Boolean(flags['dry-run']);
  const json = Boolean(flags.json);

  if (!dryRun) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(target, `${JSON.stringify(body, null, 2)}\n`);

    // Refresh the manifest from the files, so the new preset is listed before it is validated.
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json') && f !== 'manifest.json')
      .sort();
    const raws = files.map((file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')));
    const manifest = presetsMod.buildManifest(raws);
    fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  }

  if (json) {
    console.log(JSON.stringify({ ok: true, id, file: `${SRC_DIR}/${id}.json`, dryRun, body }, null, 2));
  } else {
    console.log(
      dryRun
        ? c.dim(`Would write ${SRC_DIR}/${id}.json`)
        : c.green(`Created ${SRC_DIR}/${id}.json (${kind}) and updated the manifest.`),
    );
    console.log('');
    console.log('Next:');
    console.log(c.dim(`  1. edit src/presets/${id}.json`));
    console.log(c.dim('  2. node scripts/run.mjs presets:validate'));
    console.log(c.dim('  3. node scripts/run.mjs presets:build'));
  }

  return 0;
}
