import { useCallback, useSyncExternalStore } from 'react';
import { getLocale, isLocale, setLocale, subscribeLocale, type Locale } from '../i18n';

/**
 * The active studio locale, re-rendered on change.
 *
 * Every component that calls `t()` during render is a consumer of this value whether it says so or
 * not; wrapping the whole app once (`App`) is cheaper than threading a locale prop through 20
 * components, and `t()` already reads the module-level locale.
 */
export function useLocale(): { locale: Locale; setLocale: (locale: Locale) => void } {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale);
  const change = useCallback((next: Locale) => {
    if (isLocale(next)) setLocale(next);
  }, []);
  return { locale, setLocale: change };
}
