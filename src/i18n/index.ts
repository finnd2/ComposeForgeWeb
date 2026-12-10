/**
 * Studio i18n.
 *
 * Deliberately tiny: typed catalogs, a `{placeholder}` interpolator, and a locale switch. No parser,
 * no runtime lookup by string concat, no codegen — both locales cost a few KB gzipped and a missing
 * translation is a typecheck failure.
 *
 * Default is English (the technical vocabulary of the domain is English); German is a first-class
 * second locale. The *generated app's* localization is a separate mechanism and lives in the emitter.
 */
import { en, type Catalog, type MessageKey } from './en';
import { de } from './de';

export type Locale = 'en' | 'de';

export const CATALOGS: Record<Locale, Catalog> = { en, de };

export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_LABELS: Record<Locale, string> = { en: 'English', de: 'Deutsch' };

const STORAGE_KEY = 'composeforge_locale_v1';

let activeLocale: Locale = DEFAULT_LOCALE;

/**
 * Locale changes are an event, not a function call.
 *
 * `t()` is read during render all over the tree; without a subscription a switch would only take
 * effect after an unrelated re-render — which is exactly how the studio ended up with a German header
 * and an English confirm dialog. `useLocale()` (hooks/useLocale.ts) subscribes through this.
 */
const listeners = new Set<() => void>();

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'de';
}

export function getLocale(): Locale {
  return activeLocale;
}

export function setLocale(locale: Locale): void {
  if (locale === activeLocale) return;
  activeLocale = locale;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    /* a locale that cannot be persisted is not worth failing over */
  }
  for (const listener of [...listeners]) listener();
}

/** Restores the last chosen locale; safe in non-browser environments (tests, SSR). */
export function initLocale(fallback: Locale = DEFAULT_LOCALE): Locale {
  try {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    activeLocale = isLocale(stored) ? stored : fallback;
  } catch {
    activeLocale = fallback;
  }
  return activeLocale;
}

export type Vars = Record<string, string | number>;

/** Replaces `{name}` placeholders. Unknown placeholders are left intact for easy spotting. */
export function interpolate(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

/**
 * Looks a message up in the active locale.
 *
 * Falls back to English and, failing that, returns the key itself — visible in the UI and therefore
 * impossible to miss during review, unlike an empty string.
 */
export function t(key: MessageKey, vars?: Vars, locale: Locale = activeLocale): string {
  const catalog = CATALOGS[locale] ?? CATALOGS[DEFAULT_LOCALE];
  const template = catalog[key] ?? CATALOGS[DEFAULT_LOCALE][key] ?? key;
  return interpolate(template, vars);
}

export type { Catalog, MessageKey };
export { en, de };
