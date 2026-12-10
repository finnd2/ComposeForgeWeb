/**
 * String resources — the P1.4 guardrail.
 *
 * ## The problem this solves
 *
 * Every user-visible label used to be a Kotlin literal (`Text("Willkommen zurück")`). That compiles and
 * is unmaintainable in a shipped app: there is no way to translate it, and a reviewer cannot tell a
 * design string from a debug string. Retrofitting this after a second emitter exists is expensive —
 * which is why it is in this packet rather than in "later".
 *
 * ## The rule
 *
 * A string becomes a resource when it is **static text a user reads**. It stays a Kotlin expression when
 * it is not:
 *
 * - it contains an interpolation (`${appState.count}`) — resources cannot interpolate app state,
 *   the app supplies the value as a format argument or not at all;
 * - it is an internal value (ids, keys, colours, event names);
 * - the emitter explicitly marks it as not-a-string (nothing user-visible).
 *
 * Keys are derived, never invented per call site: `<screen-id>_<element-id>_<field>` (plus an index for
 * list labels). That makes a resource greppable from the element id in the studio, and makes two
 * elements with the same text share one resource only when the purpose is the same — see `register`.
 *
 * Android resource names are `[a-z0-9_]` and may not start with a digit, so the registry owns
 * sanitisation. It is the only place that does, exactly like `kIdent` for identifiers.
 */
import type { Project, Screen } from './model';

export interface StringEntry {
  /** Android resource name — `[a-z_][a-z0-9_]*`. */
  key: string;
  /** The literal value, unescaped. XML escaping happens only in `stringsXml()`. */
  value: string;
  /** Where it came from, for the reviewer and for the studio's future "find in resources". */
  comment: string;
  /** The element the string belongs to, so a rename can be traced. */
  elementId: string;
  screenId: string;
  field: string;
}

/**
 * Widget types that render their own `items` list as separate strings.
 *
 * The emitter is the source of truth for *which* widget splits `items` — this set only keeps the
 * document-side collector from declaring strings the exporter never references. A non-list widget with
 * a leftover `items` value is common (the prop exists on every element), and treating it as UI built
 * 64 resources for 13 screens' worth of text in the demo project.
 */
export const LIST_LABEL_WIDGETS = new Set(['bottombar', 'chip', 'radio', 'dropdown']);

/**
 * Locales a project declares.
 *
 * `default` is the language the strings in the document are written in; `others` get a
 * `res/values-<tag>/strings.xml`. Emitting a locale file with the *default* text is deliberate: it is
 * the translator's starting point, and an Android project without it silently falls back to the default
 * language, which is how "we ship German" turns out to be false.
 */
export interface Locales {
  /** BCP-47 tag of the document language (`en`, `de`). Maps to `values/` — Android has no tag for it. */
  default: string;
  others: string[];
}

export function defaultLocales(): Locales {
  return { default: 'en', others: [] };
}

/** `de` → `values-de`, `pt-BR` → `values-pt-rBR` (the Android directory convention). */
export function localeDir(tag: string): string {
  const [language, region] = tag.split('-');
  return region ? `values-${language}-r${region.toUpperCase()}` : `values-${language}`;
}

/**
 * Android resource name rules, applied once.
 *
 * Umlauts and other non-ASCII are transliterated rather than dropped: `Größe` → `groesse` keeps two
 * different labels from collapsing onto the same key.
 */
export function stringKey(...parts: string[]): string {
  const raw = parts
    .filter(Boolean)
    .join('_')
    // German and Nordic characters first, before the generic non-ASCII strip.
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  const safe = raw || 'text';
  // A resource name may not start with a digit.
  return /^[0-9]/.test(safe) ? `s_${safe}` : safe;
}

/**
 * True when a value can live in `strings.xml`.
 *
 * The interpolation test is deliberately about *any* `${…}`, not only known state names: an unknown
 * interpolation is a bug the emitter reports elsewhere, and it is certainly not a translatable string.
 */
export function isResourceCandidate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.includes('${')) return false;
  // A lone symbol is UI, not language ("+", "★", "→"): translating it is noise, and Android would
  // happily ship a resource nobody can find. Single emoji/symbol clusters are caught by this.
  if (!/[\p{L}\p{N}]/u.test(trimmed)) return false;
  return true;
}

export class StringsRegistry {
  private entries = new Map<string, StringEntry>();
  private byValue = new Map<string, string>();
  /** Fields seen more than once with the same key prefix — used to keep keys unique. */
  private used = new Set<string>();

  /**
   * Registers a user-visible literal and returns its key.
   *
   * Deduplication is by **key**, not by value: two different elements with the same label stay two
   * resources. That is the honest default — a shared resource is a translation decision ("OK" in a
   * dialog and "OK" on a button may become different words in another language), and merging by value
   * would silently remove that choice. Identical keys (same element, same field) are the only merge.
   */
  register(opts: {
    value: string;
    screen: Pick<Screen, 'id' | 'name'>;
    elementId: string;
    field: string;
    /** Optional key suffix for widgets that carry several strings. */
    suffix?: string;
  }): string {
    const { value, screen, elementId, field, suffix } = opts;
    // `<screen-id>_<element-id>_<field>`: screen ids are already prefixed in this app, and adding a
    // literal "screen" produced `screen_screen_login_…`. The id is used (not the name) so renaming a
    // screen in the studio does not churn the resource file.
    const key = unique(this.used, stringKey(screen.id, elementId, field, suffix ?? ''));
    this.used.add(key);
    this.entries.set(key, {
      key,
      value,
      comment: `${screen.name} · ${elementId}`,
      elementId,
      screenId: screen.id,
      field: suffix ? `${field}.${suffix}` : field,
    });
    return key;
  }

  /**
   * Registers a value that may repeat verbatim (labels the emitters interpolate into larger strings).
   * Identical values share one key, which is what a caller asking for a *shared* string wants.
   */
  registerShared(value: string, comment: string): string {
    const existing = this.byValue.get(value);
    if (existing) return existing;
    const key = unique(this.used, stringKey('shared', value.slice(0, 32)));
    this.used.add(key);
    this.byValue.set(value, key);
    this.entries.set(key, {
      key,
      value,
      comment,
      elementId: '',
      screenId: '',
      field: 'shared',
    });
    return key;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  get(key: string): StringEntry | undefined {
    return this.entries.get(key);
  }

  all(): StringEntry[] {
    // Sorted so `strings.xml` is stable across runs and diffable in review.
    return [...this.entries.values()].sort((a, b) => a.key.localeCompare(b.key));
  }

  get size(): number {
    return this.entries.size;
  }
}

function unique(used: Set<string>, base: string): string {
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base}_${i}`)) i += 1;
  return `${base}_${i}`;
}

/**
 * XML escaping for `strings.xml` — the single place it happens.
 *
 * Android's aapt rules matter beyond XML: an unescaped `'` or `"` ends the value, `@` and `?` at the
 * start make the string a resource *reference*, and `%` starts a format specifier. Getting one of these
 * wrong is a runtime crash or a silently wrong label, so each has a test.
 */
export function escapeStringXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, "\\'")
    // A leading @ or ? would be parsed as a reference.
    .replace(/^@/, '\\@')
    .replace(/^\?/, '\\?')
    // `%` only matters when it starts a format specifier; escaping all of them is what the platform
    // documents for literal percent signs.
    .replace(/%/g, '%%')
    .replace(/\n/g, '\\n');
}

/** Renders `res/values/strings.xml` (or `res/values-<tag>/strings.xml`). */
export function stringsXml(appName: string, entries: StringEntry[] = [], appNameKey = 'app_name'): string {
  const lines = [
    '<resources>',
    `    <string name="${appNameKey}">${escapeStringXml(appName)}</string>`,
    ...entries.map(
      (entry) => `    <string name="${entry.key}">${escapeStringXml(entry.value)}</string>`,
    ),
    '</resources>',
    '',
  ];
  return lines.join('\n');
}

/**
 * Optional translations, keyed by resource key, per locale tag.
 *
 * Kept on the document (`project.extensions.locales`) rather than in a new top-level field: the
 * extension bag exists exactly for this, and a schema migration for a feature that is still being
 * adopted would be worse than the honest `Record<string, unknown>` read below.
 */
export function translationsOf(project: Project, locale: string): Record<string, string> {
  const bag = project.extensions?.i18n as Record<string, Record<string, string>> | undefined;
  return bag?.[locale] ?? {};
}

/**
 * Collects every translatable string of a project.
 *
 * This is the *only* traversal: the emitters ask the registry for keys, and the exporter writes the
 * XML from the same registry. Collecting in two places is how a resource ends up referenced but never
 * declared — the exact failure class the export gate already caught once for identifiers.
 */
export function collectProjectStrings(project: Project, registry = new StringsRegistry()): StringsRegistry {
  const visit = (screen: Screen) => {
    for (const element of screen.elements) {
      // Text-bearing props, by widget contract: `text` for almost everything, `placeholder` for inputs.
      for (const field of ['text', 'placeholder', 'subtitle', 'trailing'] as const) {
        const value = element.props[field];
        if (!isResourceCandidate(value)) continue;
        registry.register({ value, screen, elementId: element.id, field });
      }
      // Tab / chip labels are a comma-separated list — each entry is its own string.
      const items = element.props.items;
      if (LIST_LABEL_WIDGETS.has(element.type) && typeof items === 'string' && items.includes(',')) {
        items
          .split(',')
          .map((item) => item.trim())
          .filter(isResourceCandidate)
          .forEach((item, index) => {
            registry.register({ value: item, screen, elementId: element.id, field: 'items', suffix: String(index) });
          });
      }
    }
  };
  for (const screen of project.screens) visit(screen);
  for (const component of project.components) {
    for (const element of component.elements) {
      for (const field of ['text', 'placeholder', 'subtitle', 'trailing'] as const) {
        const value = element.props[field];
        if (!isResourceCandidate(value)) continue;
        registry.register({
          value,
          screen: { id: component.id, name: component.name },
          elementId: element.id,
          field,
        });
      }
    }
  }
  return registry;
}
