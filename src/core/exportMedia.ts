/**
 * Collecting image assets for a Kotlin export.
 *
 * Two jobs, both of which used to be a 45-line block inside `kotlinExporter.ts`:
 *
 *   1. **Resolve** each element's `src` to actual bytes — either an inline `data:` URL, or an
 *      IndexedDB reference looked up in `mediaDataMap` (the exporter is synchronous and DOM-free, so
 *      the bytes have to be handed in).
 *   2. **Name** the drawable. Two elements sharing one image must share one file: Android resource
 *      names are global, and emitting the same bitmap twice bloats the APK and can collide.
 *
 * Resource names must match `[a-z0-9_]` and must not start with a digit, and the counter fallback
 * (`photo`, `photo_2`) is what makes two different images with the same file name both survive.
 */
import { isIdbMediaRef } from './mediaStore';
import { allElements, type Project } from './model';
/** A file to write. Structurally identical to the exporter's `ExportFile`. */
export interface MediaFile {
  path: string;
  code: string;
  binaryBase64?: string;
}

const DATA_URL = /^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i;

/** Turns an element/file name into a legal, unique Android drawable name. */
export function resourceName(stem: string, used: Set<string>): string {
  let base =
    stem
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/^_+|_+$/g, '') || 'image';
  // A resource name may not begin with a digit.
  if (/^\d/.test(base)) base = `img_${base}`;
  let name = base;
  let i = 2;
  while (used.has(name)) {
    name = `${base}_${i}`;
    i += 1;
  }
  used.add(name);
  return name;
}

export interface CollectedMedia {
  /** element id → drawable resource name (no extension). */
  media: Record<string, string>;
  /** The `drawable-nodpi` files to write. */
  files: MediaFile[];
}

export function collectMedia(
  project: Project,
  mediaDataMap: Record<string, string>,
): CollectedMedia {
  const media: Record<string, string> = {};
  const files: MediaFile[] = [];
  const used = new Set<string>();
  /** One drawable per distinct payload, so a shared image is written once. */
  const bySrc = new Map<string, string>();

  for (const el of allElements(project)) {
    const rawSrc = (el.props.src || '').trim();
    if (!rawSrc) continue;
    const resolvedSrc = isIdbMediaRef(rawSrc) ? (mediaDataMap[rawSrc] ?? '') : rawSrc;
    // An IndexedDB reference with no supplied bytes is skipped rather than emitting a broken drawable.
    if (!resolvedSrc) continue;

    const known = bySrc.get(resolvedSrc);
    if (known) {
      media[el.id] = known;
      continue;
    }

    const dataMatch = resolvedSrc.match(DATA_URL);
    if (!dataMatch) continue;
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

  return { media, files };
}
