import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  AUTOSAVE_KEY,
  JOURNAL_KEY,
  STORAGE_KEY,
  classifyPersistError,
  estimateBytes,
  formatBytes,
  isQuotaError,
  loadProjectCache,
  persistence,
  pickJournalKeepers,
  persistProjectCache,
  pushJournalEntry,
  readJournal,
  latestJournalEntry,
  safeSerialize,
  type JournalEntry,
} from './persistence';

/** Minimal in-memory localStorage with a configurable quota. */
function installStorage(quota = Infinity) {
  const map = new Map<string, string>();
  const impl = {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      let total = estimateBytes(v);
      for (const [key, value] of map) if (key !== k) total += estimateBytes(value);
      if (total > quota) {
        const error = new Error('The quota has been exceeded.');
        error.name = 'QuotaExceededError';
        throw error;
      }
      map.set(k, String(v));
    },
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
  Object.defineProperty(globalThis, 'localStorage', { value: impl, configurable: true });
  return map;
}

beforeEach(() => {
  installStorage();
});

describe('quota detection', () => {
  it('recognises the three browser quota shapes', () => {
    const chrome = Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
    const firefox = Object.assign(new Error('quota'), { name: 'NS_ERROR_DOM_QUOTA_REACHED' });
    const legacyCode = Object.assign(new Error('full'), { code: 22 });
    expect(isQuotaError(chrome)).toBe(true);
    expect(isQuotaError(firefox)).toBe(true);
    expect(isQuotaError(legacyCode)).toBe(true);
  });

  it('does not mistake unrelated errors for quota problems', () => {
    expect(isQuotaError(new TypeError('cycles'))).toBe(false);
    expect(isQuotaError(null)).toBe(false);
    expect(classifyPersistError(new TypeError('x'))).toBe('serialize');
    expect(classifyPersistError(Object.assign(new Error('x'), { name: 'SecurityError' }))).toBe('unavailable');
    expect(classifyPersistError(new Error('boom'))).toBe('unknown');
  });
});

describe('size helpers', () => {
  it('estimates UTF-8-ish bytes and formats them', () => {
    expect(estimateBytes('abc')).toBe(3);
    expect(estimateBytes('äöü')).toBe(6);
    expect(estimateBytes('€')).toBe(3);
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.00 MB');
  });
});

describe('safeSerialize', () => {
  it('returns the json on success and a failure on cycles', () => {
    expect(safeSerialize({ a: 1 })).toEqual({ ok: true, json: '{"a":1}' });

    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const result = safeSerialize(cyclic);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.failure.reason).toBe('serialize');
      expect(result.failure.message).toContain('serialisiert');
    }
  });
});

describe('autosave cache', () => {
  it('fails loudly when the quota is exhausted', () => {
    installStorage(80);
    const big = { blob: 'x'.repeat(200), name: 'Projekt' };
    const result = persistProjectCache(big);
    expect(result.ok).toBe(false);
    expect(result.failure?.reason).toBe('quota');
    expect(result.failure?.message).toContain('Speicher voll');
    expect(result.failure?.bytes).toBeGreaterThan(0);
  });

  it('reports a serialisation failure instead of throwing', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const result = persistProjectCache(cyclic);
    expect(result.ok).toBe(false);
    expect(result.failure?.reason).toBe('serialize');
  });

  it('writes only the modern key, so a project is never stored twice', () => {
    const result = persistProjectCache({ name: 'X' });
    expect(result.ok).toBe(true);
    expect(localStorage.getItem(AUTOSAVE_KEY)).toContain('"name":"X"');
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(loadProjectCache()?.source).toBe('autosave');
  });

  it('reclaims the legacy key after a successful save', () => {
    localStorage.setItem(STORAGE_KEY, '{"name":"Alt"}');
    persistProjectCache({ name: 'Neu' });
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(loadProjectCache()?.source).toBe('autosave');
  });

  it('does not exceed the quota for a project that fits exactly once', () => {
    const project = { name: 'P', blob: 'x'.repeat(400) };
    const once = estimateBytes(JSON.stringify(project));
    installStorage(once + 16);
    // Previously this failed because the payload was written twice.
    expect(persistProjectCache(project).ok).toBe(true);
    installStorage(once - 1);
    expect(persistProjectCache(project).ok).toBe(false);
  });

  it('falls back to the legacy key for projects saved by an older build', () => {
    localStorage.setItem(STORAGE_KEY, '{"name":"Alt"}');
    const loaded = loadProjectCache();
    expect(loaded?.source).toBe('legacy');
    expect(JSON.parse(loaded!.json).name).toBe('Alt');
  });

  it('returns null when nothing is stored', () => {
    expect(loadProjectCache()).toBeNull();
  });
});

describe('recovery journal', () => {
  const entry = (id: string, at: number, json: string): JournalEntry => ({
    id,
    at,
    label: 'Autosave',
    projectName: 'P',
    json,
  });

  it('keeps the newest entries, deduplicated by content', () => {
    const kept = pickJournalKeepers(
      [
        entry('a', 100, '{"v":1}'),
        entry('b', 300, '{"v":2}'),
        entry('c', 200, '{"v":1}'),
        entry('d', 400, '{"v":3}'),
      ],
      2,
    );
    expect(kept.map((e) => e.id)).toEqual(['d', 'b']);
  });

  it('round-trips through storage and exposes the latest snapshot', () => {
    pushJournalEntry({ name: 'Erste' }, 'Start', 'Erste', 1_000);
    pushJournalEntry({ name: 'Zweite' }, 'Autosave', 'Zweite', 2_000);

    const entries = readJournal();
    expect(entries).toHaveLength(2);
    const latest = latestJournalEntry();
    expect(latest?.projectName).toBe('Zweite');
    expect(JSON.parse(latest!.json).name).toBe('Zweite');
  });

  it('caps the journal at the limit', () => {
    for (let i = 0; i < 9; i += 1) {
      pushJournalEntry({ name: `P${i}` }, 'Autosave', `P${i}`, 1_000 + i);
    }
    expect(readJournal()).toHaveLength(5);
    expect(latestJournalEntry()?.projectName).toBe('P8');
  });

  it('survives a corrupt journal payload', () => {
    localStorage.setItem(JOURNAL_KEY, '{not json');
    expect(readJournal()).toEqual([]);
    expect(latestJournalEntry()).toBeNull();
  });

  it('ignores journal entries with the wrong shape', () => {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify([{ id: 'x' }, { id: 'y', at: 1, json: '{}' }]));
    expect(readJournal().map((e) => e.id)).toEqual(['y']);
  });

  it('does not throw when the journal cannot be written', () => {
    installStorage(10);
    const written = pushJournalEntry({ name: 'Zu groß für Quota' }, 'Autosave', 'X', 5_000);
    expect(written).not.toBeNull();
    expect(localStorage.getItem(JOURNAL_KEY)).toBeNull();
  });
});

describe('storage availability', () => {
  it('reports unavailability instead of throwing when setItem fails', () => {
    const impl = {
      getItem: () => null,
      setItem: vi.fn(() => {
        throw Object.assign(new Error('denied'), { name: 'SecurityError' });
      }),
      removeItem: () => undefined,
      clear: () => undefined,
      key: () => null,
      length: 0,
    };
    Object.defineProperty(globalThis, 'localStorage', { value: impl, configurable: true });
    expect(persistence.storageAvailable()).toBe(false);
    const result = persistence.writeRaw('k', 'v');
    expect(result.ok).toBe(false);
    expect(result.failure?.reason).toBe('unavailable');
  });
});
