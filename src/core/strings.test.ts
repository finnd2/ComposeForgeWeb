// @vitest-environment node
/**
 * P1.4 — string resources.
 *
 * The failure mode this guards against is subtle: a label that compiles and runs but is a literal, so
 * nobody can translate it. That is why the tests check the *emitted Kotlin* for `stringResource` and
 * the *emitted XML* for every tricky character, instead of checking the registry in isolation.
 */
import { describe, expect, it } from 'vitest';
import {
  StringsRegistry,
  collectProjectStrings,
  escapeStringXml,
  isResourceCandidate,
  localeDir,
  stringKey,
  stringsXml,
} from './strings';
import { APP_TEMPLATES } from './templates';
import { collectStrings, exportKotlinCompose } from './kotlinExporter';
import { androidProjectFiles } from './androidTemplate';
import { BASE_PROPS, createEmptyProject, type Element, type Project } from './model';
import { createDemoProject } from './demo';

function element(id: string, type: string, props: Record<string, unknown>, extra: Partial<Element> = {}): Element {
  return {
    id,
    type,
    name: id,
    x: 0,
    y: 0,
    w: 100,
    h: 40,
    actionId: '',
    props: { ...BASE_PROPS, ...props },
    scaleMode: 'inherit',
    blocks: [],
    ...extra,
  } as Element;
}

function projectWith(elements: Element[]): Project {
  const project = createEmptyProject();
  project.name = 'Strings';
  project.screens[0].elements = elements;
  return project;
}

function screenKotlin(project: Project): string {
  return exportKotlinCompose(project, {})
    .filter((f) => !f.binaryBase64 && f.path.endsWith('Screen.kt'))
    .map((f) => f.code)
    .join('\n');
}

function stringsFile(project: Project): string {
  const file = androidProjectFiles(project, {}).find((f) => f.path.endsWith('res/values/strings.xml'));
  expect(file, 'strings.xml missing from the Android project').toBeDefined();
  return file!.code;
}

describe('resource keys', () => {
  it('produces Android-legal names, transliterating rather than dropping characters', () => {
    expect(stringKey('scr_dash', 'el_water', 'text')).toBe('scr_dash_el_water_text');
    expect(stringKey('Größe', 'Anzeige')).toBe('groesse_anzeige');
    // A resource name may not start with a digit.
    expect(stringKey('1 Panel')).toBe('s_1_panel');
    // Empty input still has to name something.
    expect(stringKey('', '')).toBe('text');
  });

  it('keeps two different labels from collapsing onto one key', () => {
    const registry = new StringsRegistry();
    const a = registry.register({ value: 'Größe', screen: { id: 'scr_x', name: 'X' }, elementId: 'el_a', field: 'text' });
    const b = registry.register({ value: 'Grosse', screen: { id: 'scr_x', name: 'X' }, elementId: 'el_b', field: 'text' });
    expect(a).not.toBe(b);
  });

  it('does not merge identical text from different elements', () => {
    const registry = new StringsRegistry();
    const a = registry.register({ value: 'OK', screen: { id: 's', name: 'S' }, elementId: 'el_a', field: 'text' });
    const b = registry.register({ value: 'OK', screen: { id: 's', name: 'S' }, elementId: 'el_b', field: 'text' });
    // Sharing a resource is a translation decision, not something to infer from equal strings.
    expect(a).not.toBe(b);
    expect(registry.size).toBe(2);
  });
});

describe('what counts as translatable', () => {
  it('accepts language, rejects interpolation, symbols and blanks', () => {
    expect(isResourceCandidate('Willkommen zurück')).toBe(true);
    expect(isResourceCandidate('Grüße & 100 %')).toBe(true);
    expect(isResourceCandidate('${appState.count} Tage')).toBe(false);
    expect(isResourceCandidate('')).toBe(false);
    expect(isResourceCandidate('   ')).toBe(false);
    // A lone symbol is UI, not language.
    expect(isResourceCandidate('+')).toBe(false);
    expect(isResourceCandidate('★')).toBe(false);
    expect(isResourceCandidate(undefined)).toBe(false);
  });
});

describe('XML escaping', () => {
  it('handles every character aapt treats specially', () => {
    expect(escapeStringXml(`Tom's "best"`)).toBe("Tom\\'s &quot;best&quot;");
    expect(escapeStringXml('a & b < c > d')).toBe('a &amp; b &lt; c &gt; d');
    // A leading @ or ? would become a resource reference.
    expect(escapeStringXml('@string/other')).toBe('\\@string/other');
    expect(escapeStringXml('?attr/color')).toBe('\\?attr/color');
    // A bare % would start a format specifier.
    expect(escapeStringXml('50 % fertig')).toBe('50 %% fertig');
    expect(escapeStringXml('Zeile 1\nZeile 2')).toBe('Zeile 1\\nZeile 2');
    // Non-ASCII passes through: the XML is UTF-8, translating "ö" to "oe" would be wrong here.
    expect(escapeStringXml('Grüße')).toBe('Grüße');
  });

  it('writes a well-formed document', () => {
    const registry = new StringsRegistry();
    registry.register({
      value: `It's 50 % & <done>`,
      screen: { id: 'scr', name: 'Screen' },
      elementId: 'el_btn',
      field: 'text',
    });
    const xml = stringsXml('Meine "App"', registry.all());
    expect(xml).toContain('<string name="app_name">Meine &quot;App&quot;</string>');
    // `It\'s` in the XML: the apostrophe is backslash-escaped for aapt, and the `%` is doubled.
    expect(xml).toContain(`<string name="scr_el_btn_text">It\\'s 50 %% &amp; &lt;done&gt;</string>`);
    expect(xml.startsWith('<resources>')).toBe(true);
    expect(xml.trimEnd().endsWith('</resources>')).toBe(true);
  });
});

describe('locales', () => {
  it('emits one strings.xml per declared locale, with translations where present', () => {
    const project = createDemoProject();
    project.extensions = {
      locales: { default: 'de', others: ['en'] },
      i18n: { en: { screen_home_home_status_text: 'Set status' } },
    };
    const files = androidProjectFiles(project, {});
    const en = files.find((f) => f.path.endsWith('values-en/strings.xml'));
    expect(en, 'values-en/strings.xml missing').toBeDefined();
    expect(en!.code).toContain('>Set status<');
    // A key with no translation falls back to the default text, so the file is editable immediately.
    expect(en!.code).toContain('<string name="screen_home_home_logout_text">Abmelden</string>');
    // …and the default file is unaffected.
    const base = files.find((f) => f.path === 'app/src/main/res/values/strings.xml')!;
    expect(base.code).toContain('>Status setzen<');
  });

  it('emits no locale file when none is declared', () => {
    const files = androidProjectFiles(createDemoProject(), {});
    expect(files.some((f) => /values-[a-z]{2}\//.test(f.path))).toBe(false);
  });

  it('maps tags to Android directory names', () => {
    expect(localeDir('de')).toBe('values-de');
    expect(localeDir('pt-BR')).toBe('values-pt-rBR');
  });
});

describe('emission', () => {
  it('renders a static label through stringResource, with the import', () => {
    const project = projectWith([element('el_hi', 'text', { text: 'Willkommen' })]);
    const code = screenKotlin(project);
    expect(code).toContain('import androidx.compose.ui.res.stringResource');
    expect(code).toContain('stringResource(R.string.screen_main_el_hi_text)');
    expect(code).not.toContain('"Willkommen"');
    // …and the resource is declared in the same run.
    expect(stringsFile(project)).toContain('<string name="screen_main_el_hi_text">Willkommen</string>');
  });

  it('keeps interpolated text a Kotlin expression', () => {
    const project = projectWith([element('el_count', 'text', { text: '${appState.count} Tage' })]);
    project.sharedState = [{ id: 'sv', name: 'count', type: 'Int', initial: '3' }];
    const code = screenKotlin(project);
    expect(code).toContain('"${appState.count} Tage"');
    expect(code).not.toContain('stringResource(R.string.screen_main_el_count');
    expect(stringsFile(project)).not.toContain('el_count');
  });

  it('routes input placeholders through resources too', () => {
    const project = projectWith([element('el_mail', 'textfield', { placeholder: 'E-Mail-Adresse' })]);
    // The widget resolves its own placeholder, so this proves the emitter was taught about resources —
    // a new widget that forgets is caught by the "no literal labels" test below.
    expect(screenKotlin(project)).toContain(
      'placeholder = { Text(stringResource(R.string.screen_main_el_mail_placeholder)) }',
    );
    expect(stringsFile(project)).toContain('E-Mail-Adresse');
  });

  it('gives each list label its own resource', () => {
    const project = projectWith([element('el_nav', 'bottombar', { items: 'Start,Entdecken,Profil' })]);
    const xml = stringsFile(project);
    expect(xml).toContain('name="screen_main_el_nav_items_0">Start<');
    expect(xml).toContain('name="screen_main_el_nav_items_1">Entdecken<');
    expect(xml).toContain('name="screen_main_el_nav_items_2">Profil<');
  });

  it('every declared resource is referenced and every reference is declared', () => {
    // The round-trip that matters: the XML is generated from the same registry the Kotlin reads, so a
    // mismatch here means the pre-pass and the emitters disagree — precisely the bug class P1.4 exists
    // to make impossible.
    const project = createDemoProject();
    const kotlin = exportKotlinCompose(project, {})
      .filter((f) => !f.binaryBase64 && f.path.endsWith('.kt'))
      .map((f) => f.code)
      .join('\n');
    const declared = [...stringsFile(project).matchAll(/<string name="([^"]+)"/g)].map((m) => m[1]).filter((n) => n !== 'app_name');
    const referenced = [...kotlin.matchAll(/R\.string\.([a-z0-9_]+)/g)].map((m) => m[1]);
    expect(new Set(referenced)).toEqual(new Set(declared));
    expect(declared.length).toBeGreaterThan(3);
  });

  it('the two collection paths agree', () => {
    // `collectProjectStrings` (document walk) and `collectStrings` (render pass + emitter registrations)
    // must produce the same set, or the studio's future resource panel would show a different list than
    // the export writes.
    const project = createDemoProject();
    const fromDocument = collectProjectStrings(project).all().map((e) => e.key);
    const fromExport = collectStrings(project).map((e) => e.key);
    expect(fromExport.sort()).toEqual(fromDocument.sort());
  });

  it('leaves no hard-coded user-visible label in any shipped export', () => {
    // The actual guardrail for P1.4, and the reason it is a test rather than a checklist: a widget or
    // block that inlines its label compiles fine and silently removes that string from translation.
    // Every template is exported and every `Text("…")` in the Kotlin is inspected.
    const offenders: string[] = [];
    for (const template of APP_TEMPLATES) {
      const project = template.create();
      for (const file of exportKotlinCompose(project, {})) {
        if (file.binaryBase64 || !file.path.endsWith('.kt')) continue;
        for (const line of file.code.split('\n')) {
          for (const match of line.matchAll(/Text\(\s*"([^"]{2,})"/g)) {
            // An interpolated string cannot be a resource (it needs app state) — that is the one
            // legitimate literal, and `isResourceCandidate` is the same predicate the emitter uses.
            if (line.includes('stringResource')) continue;
            if (match[1].includes('${')) continue;
            offenders.push(`${template.id} ${file.path}: Text("${match[1]}")`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('every resource referenced by the shipped templates is declared', () => {
    const project = createDemoProject();
    for (const template of APP_TEMPLATES) {
      const built = template.create();
      const kotlin = exportKotlinCompose(built, {})
        .filter((f) => !f.binaryBase64 && f.path.endsWith('.kt'))
        .map((f) => f.code)
        .join('\n');
      const xml = stringsFile(built);
      for (const key of [...kotlin.matchAll(/R\.string\.([a-z0-9_]+)/g)].map((m) => m[1])) {
        expect(xml, `${template.id} references an undeclared resource`).toContain(`name="${key}"`);
      }
    }
  });
});
