/**
 * `presets:bench` — the P1.3 exit criterion, measured.
 *
 * The claim to prove is narrow: **startup cost grows with the manifest, not with the library.** If
 * that is false, the preset format is just a slower `templates.ts`.
 *
 * What is measured (not estimated):
 *   - the per-preset cost of the *index* (one JSON entry: id, kind, name, description)
 *   - the per-preset cost of a *payload* (a real snippet, parsed from disk)
 *   - how long it takes to parse a 200-preset index in this process
 *
 * Not measured: frame timing in the browser (no headless browser here), so no fps number is claimed.
 *
 * Usage: node scripts/run.mjs presets:bench [--count=200] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { abs, c, table } from './lib/registry.mjs';

interface Args {
  flags: Record<string, string | boolean>;
  root: string;
}

export default async function presetsBench({ flags, root }: Args): Promise<number> {
  const count = Number(flags.count ?? 200);
  const json = Boolean(flags.json);
  const dir = abs(root, 'src/presets');
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json') && f !== 'manifest.json')
    .sort();

  const payloads = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  const payloadBytes = payloads.reduce((sum, p) => sum + Buffer.byteLength(p), 0);
  const perPayload = payloadBytes / payloads.length;

  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const entries = manifest.categories.flatMap((cat: { presets: unknown[] }) => cat.presets);
  const entryBytes = Buffer.byteLength(JSON.stringify(entries)) / Math.max(1, entries.length);

  // A synthetic 200-preset index: same shape, real ids, no payloads. That is what the app parses at
  // startup once the library grows — the payloads stay unparsed until a category is opened.
  const synthetic = {
    version: manifest.version,
    categories: Array.from({ length: 20 }, (_, cat) => ({
      id: `kategorie-${cat}`,
      name: `Kategorie ${cat}`,
      chunk: `kategorie-${cat}`,
      presets: Array.from({ length: Math.ceil(count / 20) }, (_, i) => ({
        id: `preset_${cat}_${i}`,
        kind: 'snippet',
        name: `Preset ${cat}/${i}`,
        description: 'Synthetischer Eintrag für die Messung — kein Inhalt.',
      })),
    })),
  };
  const syntheticJson = JSON.stringify(synthetic);
  const runs = 200;
  const started = performance.now();
  for (let i = 0; i < runs; i++) JSON.parse(syntheticJson);
  const parseMs = (performance.now() - started) / runs;

  // The real cost the app pays before the first paint: index + one category's module *reference*.
  const indexFile = abs(root, 'src/presets/generated/manifest.ts');
  const indexBytes = fs.statSync(indexFile).size;

  const rows = [
    ['presets in the library', String(entries.length)],
    ['index bytes per preset', `${entryBytes.toFixed(0)} B`],
    ['payload bytes per preset (real)', `${(perPayload / 1024).toFixed(1)} kB`],
    [`payload bytes for ${count} presets`, `${((perPayload * count) / 1024 / 1024).toFixed(2)} MB (never parsed at startup)`],
    [`index parse time at ${count} presets`, `${parseMs.toFixed(3)} ms`],
    ['generated manifest.ts on disk', `${(indexBytes / 1024).toFixed(1)} kB`],
  ];

  if (json) {
    console.log(
      JSON.stringify(
        {
          presets: entries.length,
          indexBytesPerPreset: Math.round(entryBytes),
          payloadBytesPerPreset: Math.round(perPayload),
          syntheticCount: count,
          indexParseMs: Number(parseMs.toFixed(3)),
          generatedManifestBytes: indexBytes,
        },
        null,
        2,
      ),
    );
  } else {
    console.log('');
    console.log(c.bold('Preset startup cost') + c.dim('  (index vs payload, measured in node)'));
    console.log(table(['metric', 'value'], rows));
    console.log(
      c.dim(
        `\nThe app imports the index (${(indexBytes / 1024).toFixed(1)} kB now) and one chunk per opened ` +
          `category. A ${count}-preset library therefore costs ${parseMs.toFixed(3)} ms of JSON parsing ` +
          `at startup and ${((perPayload * count) / 1024 / 1024).toFixed(1)} MB that is never fetched.`,
      ),
    );
    console.log('');
  }

  return 0;
}
