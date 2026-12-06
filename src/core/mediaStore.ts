/**
 * IndexedDB-backed media store for ComposeForge.
 * Uploaded images are stored locally in IndexedDB and referenced from Project JSON
 * via lightweight `idb://<assetId>` URIs so `.composeforge.json` and `localStorage`
 * stay small and Git-friendly.
 */

const DB_NAME = 'composeforge_media_v1';
const DB_VERSION = 1;
const STORE_NAME = 'assets';

export interface MediaAsset {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes: number;
  createdAt: number;
}

const memoryCache = new Map<string, MediaAsset>();

export function isIdbMediaRef(src: string | undefined | null): boolean {
  return Boolean(src && src.startsWith('idb://'));
}

export function extractIdbAssetId(src: string): string | null {
  if (!isIdbMediaRef(src)) return null;
  return src.slice('idb://'.length) || null;
}

export function isExternalHttpUrl(src: string | undefined | null): boolean {
  if (!src) return false;
  try {
    const u = new URL(src.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeImageUrl(src: string | undefined | null): boolean {
  if (!src) return false;
  const trimmed = src.trim();
  return (
    isExternalHttpUrl(trimmed) ||
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed) ||
    isIdbMediaRef(trimmed)
  );
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDb()) {
      reject(new Error('IndexedDB not available'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function estimateDataUrlBytes(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  if (idx < 0) return dataUrl.length;
  return Math.floor(((dataUrl.length - idx - 1) * 3) / 4);
}

function parseMimeFromDataUrl(dataUrl: string): string {
  const m = dataUrl.match(/^data:([^;]+);base64,/i);
  return m ? m[1] : 'image/png';
}

export function getCachedMediaDataUrl(src: string | undefined | null): string | null {
  if (!src) return null;
  const id = extractIdbAssetId(src);
  if (!id) return src;
  return memoryCache.get(id)?.dataUrl ?? null;
}

export async function saveMediaDataUrl(
  dataUrl: string,
  name: string,
  existingId?: string,
): Promise<{ ref: string; asset: MediaAsset }> {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const id = existingId || `media_${hex}`;
  const asset: MediaAsset = {
    id,
    name: name || 'image.png',
    mimeType: parseMimeFromDataUrl(dataUrl),
    dataUrl,
    sizeBytes: estimateDataUrlBytes(dataUrl),
    createdAt: Date.now(),
  };

  memoryCache.set(id, asset);

  if (hasIndexedDb()) {
    try {
      const db = await openMediaDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(asset);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
      });
      db.close();
    } catch {
      // Fallback gracefully to in-memory cache if IndexedDB is blocked
    }
  }

  return { ref: `idb://${id}`, asset };
}

export async function loadMediaAsset(idOrRef: string): Promise<MediaAsset | null> {
  const id = isIdbMediaRef(idOrRef) ? extractIdbAssetId(idOrRef) : idOrRef;
  if (!id) return null;
  const cached = memoryCache.get(id);
  if (cached) return cached;
  if (!hasIndexedDb()) return null;

  try {
    const db = await openMediaDb();
    const asset = await new Promise<MediaAsset | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as MediaAsset | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
    });
    db.close();
    if (asset) memoryCache.set(id, asset);
    return asset;
  } catch {
    return null;
  }
}

export async function resolveAllMediaDataUrls(
  refs: string[],
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const unique = Array.from(new Set(refs.filter((r) => isIdbMediaRef(r))));
  await Promise.all(
    unique.map(async (ref) => {
      const asset = await loadMediaAsset(ref);
      if (asset) out[ref] = asset.dataUrl;
    }),
  );
  return out;
}

export async function deleteMediaAsset(idOrRef: string): Promise<void> {
  const id = isIdbMediaRef(idOrRef) ? extractIdbAssetId(idOrRef) : idOrRef;
  if (!id) return;
  memoryCache.delete(id);
  if (!hasIndexedDb()) return;
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
    });
    db.close();
  } catch {
    // Ignore storage cleanup error
  }
}

export function getMediaMemorySnapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, asset] of memoryCache.entries()) {
    out[`idb://${id}`] = asset.dataUrl;
  }
  return out;
}
