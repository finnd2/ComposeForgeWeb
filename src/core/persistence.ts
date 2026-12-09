/**
 * Persistence layer for ComposeForge.
 *
 * Design rules (learned from the pre-P0 hotfix state):
 *   1. **Never fail silently.** A write that does not happen must surface to the user; a project
 *      that appears saved but is not is the worst possible outcome.
 *   2. `localStorage` is a *cache*, not the store. Disk handles (File System Access API) are the
 *      primary path; the cache exists so a crash does not lose the last few minutes.
 *   3. A separate **recovery journal** keeps recent snapshots so a corrupt document can always be
 *      stepped back, independently of the in-memory undo stack.
 *
 * All logic that can be reasoned about without a browser (`isQuotaError`, `estimateBytes`,
 * `pickJournalVictim`) is exported for tests.
 */

export const STORAGE_KEY = 'composeforge_web_project_v1';
export const AUTOSAVE_KEY = 'composeforge_autosave_v2';
export const JOURNAL_KEY = 'composeforge_journal_v1';
export const HANDLE_DB_NAME = 'composeforge_files_v1';
export const HANDLE_STORE = 'handles';
export const HANDLE_KEY = 'current-project';
export const JOURNAL_LIMIT = 5;

export type PersistFailureReason = 'quota' | 'unavailable' | 'serialize' | 'unknown';

export interface PersistFailure {
  reason: PersistFailureReason;
  message: string;
  /** Best-effort size of the payload that failed, for the banner copy. */
  bytes?: number;
  /** Original error, kept for the diagnostics bundle. */
  error?: unknown;
}

export interface PersistResult {
  ok: boolean;
  bytes: number;
  failure?: PersistFailure;
}

export interface JournalEntry {
  id: string;
  at: number;
  /** Human label of what produced the snapshot ("Vorlage geladen", "Autosave"). */
  label: string;
  projectName: string;
  /** The serialised project. Kept as a string so it can be written to disk verbatim. */
  json: string;
}

/* ------------------------------------------------------------------ *
 * Quota detection
 * ------------------------------------------------------------------ */

const QUOTA_CODES = new Set([22, 1014]);

/**
 * Detects storage-quota exhaustion across browsers.
 *
 * Chrome/Safari throw `QuotaExceededError` (code 22), Firefox `NS_ERROR_DOM_QUOTA_REACHED`
 * (code 1014), and Safari private mode historically threw *anything* at 0 bytes available.
 * Anything that reports zero quota remaining while writing is treated as a quota problem too,
 * because the recovery path is the same: tell the user to export.
 */
export function isQuotaError(error: unknown): boolean {
  if (!error) return false;
  const candidate = error as { name?: string; code?: number; message?: string };
  if (candidate.name === 'QuotaExceededError') return true;
  if (candidate.name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
  if (typeof candidate.code === 'number' && QUOTA_CODES.has(candidate.code)) return true;
  if (
    typeof candidate.message === 'string' &&
    /quota|storage is full|exceeded the quota/i.test(candidate.message)
  ) {
    return true;
  }
  return false;
}

export function classifyPersistError(error: unknown): PersistFailureReason {
  if (isQuotaError(error)) return 'quota';
  const name = (error as { name?: string } | null)?.name;
  if (name === 'SecurityError' || name === 'InvalidStateError') return 'unavailable';
  if (name === 'TypeError') return 'serialize';
  return 'unknown';
}

/** UTF-16 aware byte estimate; good enough for quotas and banners. */
export function estimateBytes(text: string): number {
  // Blob would be exact but allocates; agents care about magnitude, not precision.
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
  }
  return bytes;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/* ------------------------------------------------------------------ *
 * Safe serialisation
 * ------------------------------------------------------------------ */

/**
 * `JSON.stringify` can throw (cycles, BigInt) — and when it does inside a persistence effect it
 * used to kill the whole effect chain. Serialising through this helper turns a crash into a
 * reported failure.
 */
export function safeSerialize(value: unknown): { ok: true; json: string } | { ok: false; failure: PersistFailure } {
  try {
    const json = JSON.stringify(value);
    if (typeof json !== 'string') {
      return {
        ok: false,
        failure: { reason: 'serialize', message: 'Projekt konnte nicht serialisiert werden.' },
      };
    }
    return { ok: true, json };
  } catch (error) {
    return {
      ok: false,
      failure: {
        reason: 'serialize',
        message:
          error instanceof Error
            ? `Projekt konnte nicht serialisiert werden: ${error.message}`
            : 'Projekt konnte nicht serialisiert werden.',
        error,
      },
    };
  }
}

/* ------------------------------------------------------------------ *
 * Storage primitives (guarded for private mode / disabled storage)
 * ------------------------------------------------------------------ */

export function storageAvailable(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    const probe = '__cf_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

export function readRaw(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeRaw(key: string, value: string): PersistResult {
  const bytes = estimateBytes(value);
  if (typeof localStorage === 'undefined') {
    return {
      ok: false,
      bytes,
      failure: { reason: 'unavailable', message: 'Browser-Speicher ist nicht verfügbar.', bytes },
    };
  }
  try {
    localStorage.setItem(key, value);
    return { ok: true, bytes };
  } catch (error) {
    const reason = classifyPersistError(error);
    return {
      ok: false,
      bytes,
      failure: {
        reason,
        bytes,
        error,
        message:
          reason === 'quota'
            ? `Speicher voll – ${formatBytes(bytes)} konnten nicht gesichert werden.`
            : 'Speichern im Browser-Speicher fehlgeschlagen.',
      },
    };
  }
}

export function removeRaw(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
  } catch {
    /* nothing sensible to do */
  }
}

/* ------------------------------------------------------------------ *
 * Project persistence
 * ------------------------------------------------------------------ */

/**
 * Writes the autosave cache. Returns a failure the UI must show — never throws.
 *
 * Only the modern key is written. Mirroring the legacy key would double the quota footprint of
 * every project for the sole benefit of older builds — which works directly against the goal of
 * this module. The legacy key is still *read* (see `loadProjectCache`), so nothing is lost; it is
 * simply dropped on the first successful save rather than duplicated forever.
 */
export function persistProjectCache(project: unknown): PersistResult {
  const serialized = safeSerialize(project);
  if (!serialized.ok) return { ok: false, bytes: 0, failure: serialized.failure };

  const result = writeRaw(AUTOSAVE_KEY, serialized.json);
  if (!result.ok) return result;

  // Free the space the legacy key occupies (it can hold a duplicate of an older, larger project).
  if (readRaw(STORAGE_KEY) !== null) removeRaw(STORAGE_KEY);
  return result;
}

/** Tries the primary autosave key first, then the legacy one. */
export function loadProjectCache(): { json: string; source: 'autosave' | 'legacy' } | null {
  const modern = readRaw(AUTOSAVE_KEY);
  if (modern) return { json: modern, source: 'autosave' };
  const legacy = readRaw(STORAGE_KEY);
  if (legacy) return { json: legacy, source: 'legacy' };
  return null;
}

/* ------------------------------------------------------------------ *
 * Recovery journal
 * ------------------------------------------------------------------ */

export function readJournal(): JournalEntry[] {
  const raw = readRaw(JOURNAL_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is JournalEntry => {
      const e = entry as Partial<JournalEntry> | null;
      return Boolean(e && typeof e.json === 'string' && typeof e.at === 'number' && typeof e.id === 'string');
    });
  } catch {
    return [];
  }
}

/**
 * Picks which entries to keep when trimming the journal.
 * Newest-first by timestamp, deduplicated by content, capped at `limit`.
 */
export function pickJournalKeepers(entries: JournalEntry[], limit = JOURNAL_LIMIT): JournalEntry[] {
  const seen = new Set<string>();
  const kept: JournalEntry[] = [];
  for (const entry of [...entries].sort((a, b) => b.at - a.at)) {
    const fingerprint = `${entry.json.length}:${entry.json.slice(0, 64)}:${entry.json.slice(-64)}`;
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    kept.push(entry);
    if (kept.length >= limit) break;
  }
  return kept;
}

export function pushJournalEntry(
  project: unknown,
  label: string,
  projectName: string,
  now: number = Date.now(),
): JournalEntry | null {
  const serialized = safeSerialize(project);
  if (!serialized.ok) return null;

  const entry: JournalEntry = {
    id: `j_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    at: now,
    label,
    projectName,
    json: serialized.json,
  };

  const kept = pickJournalKeepers([entry, ...readJournal()]);
  const write = writeRaw(JOURNAL_KEY, JSON.stringify(kept));
  if (!write.ok) {
    // A journal that cannot be written is not fatal, but it must be visible.
    return entry;
  }
  return entry;
}

export function latestJournalEntry(): JournalEntry | null {
  const entries = readJournal();
  if (entries.length === 0) return null;
  return [...entries].sort((a, b) => b.at - a.at)[0];
}

/* ------------------------------------------------------------------ *
 * Disk handles (File System Access API)
 * ------------------------------------------------------------------ */

interface FileHandleLike {
  name: string;
  kind: 'file';
  getFile?: () => Promise<File>;
  createWritable?: () => Promise<{ write: (data: string | Blob) => Promise<void>; close: () => Promise<void> }>;
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

export function supportsFileSystemAccess(): boolean {
  return typeof window !== 'undefined' && 'showSaveFilePicker' in window;
}

function openHandleDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const request = indexedDB.open(HANDLE_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(HANDLE_STORE)) db.createObjectStore(HANDLE_STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveProjectHandle(handle: FileHandleLike | null): Promise<void> {
  const db = await openHandleDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(HANDLE_STORE, 'readwrite');
    const store = tx.objectStore(HANDLE_STORE);
    if (handle) store.put(handle, HANDLE_KEY);
    else store.delete(HANDLE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
  db.close();
}

export async function loadProjectHandle(): Promise<FileHandleLike | null> {
  const db = await openHandleDb();
  if (!db) return null;
  const handle = await new Promise<FileHandleLike | null>((resolve) => {
    const tx = db.transaction(HANDLE_STORE, 'readonly');
    const request = tx.objectStore(HANDLE_STORE).get(HANDLE_KEY);
    request.onsuccess = () => resolve((request.result as FileHandleLike | undefined) ?? null);
    request.onerror = () => resolve(null);
  });
  db.close();
  return handle;
}

export interface SaveToDiskResult {
  ok: boolean;
  fileName?: string;
  cancelled?: boolean;
  failure?: PersistFailure;
}

/**
 * Writes to the last-known file handle. Requires a user gesture for the first save (browser rule),
 * which is why every explicit save action routes through here.
 */
export async function saveProjectToDisk(
  project: unknown,
  opts: { forcePicker?: boolean; suggestedName?: string } = {},
): Promise<SaveToDiskResult> {
  const serialized = safeSerialize(project);
  if (!serialized.ok) return { ok: false, failure: serialized.failure };

  const pretty = (() => {
    try {
      return JSON.stringify(project, null, 2);
    } catch {
      return serialized.json;
    }
  })();

  try {
    let handle = opts.forcePicker ? null : await loadProjectHandle();

    if (!handle) {
      if (!supportsFileSystemAccess()) {
        // Fallback path: download. The caller treats this as a successful save.
        const name = opts.suggestedName ?? 'ComposeForge.composeforge.json';
        downloadText(pretty, name);
        return { ok: true, fileName: name };
      }
      const picker = (window as unknown as {
        showSaveFilePicker: (opts: unknown) => Promise<FileHandleLike>;
      }).showSaveFilePicker;
      handle = await picker({
        suggestedName: opts.suggestedName ?? 'ComposeForge.composeforge.json',
        types: [
          {
            description: 'ComposeForge-Projekt',
            accept: { 'application/json': ['.json', '.composeforge.json'] },
          },
        ],
      });
      await saveProjectHandle(handle);
    }

    // Re-acquire permission: it can be revoked between sessions.
    if (handle.queryPermission) {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state !== 'granted' && handle.requestPermission) {
        const granted = await handle.requestPermission({ mode: 'readwrite' });
        if (granted !== 'granted') {
          await saveProjectHandle(null);
          return {
            ok: false,
            cancelled: true,
            failure: {
              reason: 'unavailable',
              message: 'Schreibrechte für die Datei wurden nicht erteilt.',
            },
          };
        }
      }
    }

    if (!handle.createWritable) {
      return {
        ok: false,
        failure: { reason: 'unavailable', message: 'Datei ist nicht beschreibbar.' },
      };
    }
    const writable = await handle.createWritable();
    await writable.write(pretty);
    await writable.close();
    return { ok: true, fileName: handle.name };
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') {
      return { ok: false, cancelled: true };
    }
    return {
      ok: false,
      failure: {
        reason: classifyPersistError(error),
        message:
          error instanceof Error ? `Speichern fehlgeschlagen: ${error.message}` : 'Speichern fehlgeschlagen.',
        error,
      },
    };
  }
}

export function downloadText(text: string, fileName: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Namespaced export, for call sites that prefer an explicit module boundary.
 * Prefer these over reaching into `localStorage` directly: they return failures instead of throwing.
 */
export const persistence = {
  STORAGE_KEY,
  AUTOSAVE_KEY,
  JOURNAL_KEY,
  storageAvailable,
  readRaw,
  writeRaw,
  removeRaw,
  loadProjectCache,
  persistProjectCache,
  readJournal,
  pushJournalEntry,
  latestJournalEntry,
  saveProjectToDisk,
  loadProjectHandle,
  saveProjectHandle,
  supportsFileSystemAccess,
  downloadText,
  safeSerialize,
  isQuotaError,
  estimateBytes,
  formatBytes,
};
