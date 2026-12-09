// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  CATALOGS,
  DEFAULT_LOCALE,
  LOCALE_LABELS,
  en,
  getLocale,
  initLocale,
  interpolate,
  isLocale,
  setLocale,
  t,
} from './index';

beforeEach(() => {
  localStorage.clear();
  setLocale(DEFAULT_LOCALE);
});

describe('catalogs', () => {
  it('every locale covers exactly the same keys', () => {
    const base = Object.keys(en).sort();
    for (const [locale, catalog] of Object.entries(CATALOGS)) {
      expect(Object.keys(catalog).sort(), `locale ${locale}`).toEqual(base);
    }
  });

  it('has no empty translations', () => {
    for (const [locale, catalog] of Object.entries(CATALOGS)) {
      for (const [key, value] of Object.entries(catalog)) {
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('uses the same placeholders in every locale', () => {
    const placeholders = (value: string) => (value.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      const english = placeholders(en[key]);
      for (const [locale, catalog] of Object.entries(CATALOGS)) {
        expect(placeholders(catalog[key]), `${locale}:${key}`).toEqual(english);
      }
    }
  });

  it('labels every locale', () => {
    for (const locale of Object.keys(CATALOGS)) {
      expect(LOCALE_LABELS[locale as keyof typeof LOCALE_LABELS]).toBeTruthy();
    }
  });
});

describe('translation', () => {
  it('returns the active locale text', () => {
    expect(t('studio.elements', undefined, 'en')).toBe('Elements');
    expect(t('studio.elements', undefined, 'de')).toBe('Elemente');
  });

  it('interpolates placeholders', () => {
    expect(t('export.gateErrors', { count: 3 }, 'de')).toBe('3 Fehler – Export blockiert');
    expect(t('migration.applied', { from: 0, to: 2 }, 'en')).toBe('Project migrated: schema 0 → 2');
    expect(t('persist.savedToFile', { file: 'Demo.composeforge.json' }, 'de')).toBe(
      'Gespeichert: Demo.composeforge.json',
    );
  });

  it('leaves unknown placeholders visible instead of printing undefined', () => {
    expect(interpolate('a {known} b {unknown}', { known: 'x' })).toBe('a x b {unknown}');
  });

  it('returns the key when a message is missing (visible in review)', () => {
    // Deliberately reaching around the types to simulate a corrupted catalog at runtime.
    const key = 'studio.preview' as const;
    const original = CATALOGS.en[key];
    try {
      (CATALOGS.en as Record<string, string>)[key] = '';
      expect(t(key, undefined, 'en')).toBe('');
      delete (CATALOGS.en as Record<string, string>)[key];
      expect(t(key, undefined, 'en')).toBe(key);
    } finally {
      (CATALOGS.en as Record<string, string>)[key] = original;
    }
  });
});

describe('locale state', () => {
  it('validates locale tags', () => {
    expect(isLocale('en')).toBe(true);
    expect(isLocale('de')).toBe(true);
    expect(isLocale('fr')).toBe(false);
    expect(isLocale(null)).toBe(false);
  });

  it('persists and restores the chosen locale', () => {
    setLocale('de');
    expect(getLocale()).toBe('de');
    setLocale('en');
    expect(initLocale()).toBe('en');
  });

  it('falls back to the default for an unknown stored locale', () => {
    localStorage.setItem('composeforge_locale_v1', 'klingon');
    expect(initLocale()).toBe(DEFAULT_LOCALE);
  });

  it('falls back when storage throws', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: () => {
          throw new Error('denied');
        },
        setItem: () => {
          throw new Error('denied');
        },
      },
    });
    expect(() => setLocale('de')).not.toThrow();
    expect(initLocale('de')).toBe('de');
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
  });
});
