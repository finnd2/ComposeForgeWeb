import {
  BASE_PROPS,
  createBlock,
  ensureProjectBlocks,
  uid,
  type Block,
  type Element,
  type ElementProps,
  type Project,
} from './model';
import {
  createDefaultMotion,
  createDefaultScreenTransition,
  type ElementMotion,
} from './motion';
import { createEmptyPluginConfig } from './plugins';
import { THEME_PRESETS, type AppTheme } from './theme';
import { CURRENT_SCHEMA_VERSION } from './migrations';

export interface AppTemplateMeta {
  id: string;
  name: string;
  category: string;
  description: string;
  accent: string;
  screenCount: number;
  highlights: string[];
  create: () => Project;
}

export interface ScreenSnippet {
  id: string;
  name: string;
  category: string;
  description: string;
  createElements: (theme: AppTheme, startY: number) => Element[];
}

function makeEl(
  id: string,
  type: string,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  props: Partial<ElementProps>,
  opts: {
    actionId?: string;
    blocks?: Block[];
    visibleWhen?: string;
    animations?: Partial<{
      enter: Partial<ElementMotion['enter']>;
      tap: Partial<ElementMotion['tap']>;
      loop: Partial<ElementMotion['loop']>;
    }>;
  } = {},
): Element {
  const defMotion = createDefaultMotion();
  const animations: ElementMotion = {
    enter: { ...defMotion.enter, ...(opts.animations?.enter ?? {}) },
    tap: { ...defMotion.tap, ...(opts.animations?.tap ?? {}) },
    loop: { ...defMotion.loop, ...(opts.animations?.loop ?? {}) },
  };
  return {
    id,
    type,
    name,
    x,
    y,
    w,
    h,
    actionId: opts.actionId ?? '',
    props: { ...BASE_PROPS, ...props },
    scaleMode: 'inherit',
    blocks: opts.blocks ?? [],
    ...(opts.visibleWhen ? { visibleWhen: opts.visibleWhen } : {}),
    animations,
  };
}

function presetTheme(id: string): AppTheme {
  return { ...(THEME_PRESETS.find((t) => t.id === id) ?? THEME_PRESETS[0]).theme };
}

function createHabitTrackerProject(): Project {
  const theme = presetTheme('forest_emerald');
  const p: Project = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    name: 'PulseFit',
    packageName: 'com.example.pulsefit',
    scaleMode: 'proportional',
    device: { w: 360, h: 720 },
    grid: 8,
    startScreen: 'scr_dash',
    statusBarsPadding: true,
    plugins: createEmptyPluginConfig(),
    theme,
    sharedState: [
      { id: 'st_water', name: 'waterGlasses', type: 'Int', initial: '5', persisted: true },
      { id: 'st_streak', name: 'streakDays', type: 'Int', initial: '12', persisted: true },
      { id: 'st_coachTip', name: 'coachTip', type: 'String', initial: '"Bleib hydriert – noch 3 Gläser!"', persisted: false },
    ],
    components: [],
    screens: [
      {
        id: 'scr_dash',
        name: 'Heute',
        bg: theme.background,
        statusBarsPadding: null,
        scrollable: true,
        transition: { type: 'fade', durationMs: 280 },
        elements: [
          makeEl(
            'el_hero',
            'card',
            'Hero-Karte',
            16,
            36,
            328,
            144,
            {
              bg: '#059669',
              bgEnd: '#0D9488',
              gradientAngle: 135,
              radius: 22,
              elevation: 8,
            },
            {
              animations: {
                enter: { preset: 'slideDown', delayMs: 0, durationMs: 460, easing: 'easeOut' },
              },
            },
          ),
          makeEl(
            'el_badge',
            'badge',
            'Streak-Badge',
            32,
            52,
            120,
            26,
            {
              text: 'Serie · ${appState.streakDays} Tage',
              bg: '#047857',
              fg: '#ECFDF5',
              radius: 13,
              fontSize: 11,
              bold: true,
            },
            {
              animations: {
                enter: { preset: 'scale', delayMs: 80, durationMs: 360, easing: 'springGentle' },
                loop: { preset: 'pulse', durationMs: 2400, amplitude: 3 },
              },
            },
          ),
          makeEl(
            'el_title',
            'text',
            'Begrüßung',
            32,
            88,
            296,
            34,
            { text: 'Dein Tagesfokus', fg: '#FFFFFF', fontSize: 24, bold: true },
            {
              animations: {
                enter: { preset: 'slideUp', delayMs: 120, durationMs: 420 },
              },
            },
          ),
          makeEl(
            'el_tip',
            'text',
            'Coach-Tipp',
            32,
            124,
            296,
            36,
            { text: '${appState.coachTip}', fg: '#D1FAE5', fontSize: 13 },
            {
              animations: {
                enter: { preset: 'fade', delayMs: 200, durationMs: 420 },
              },
            },
          ),
          makeEl(
            'el_stat_card',
            'card',
            'Wasser-Karte',
            16,
            196,
            328,
            116,
            {
              bg: '#FFFFFF',
              radius: 18,
              elevation: 3,
              borderWidth: 1,
              borderColor: '#D1FAE5',
            },
            {
              animations: {
                enter: { preset: 'slideUp', delayMs: 180, durationMs: 440 },
              },
            },
          ),
          makeEl(
            'el_water_label',
            'text',
            'Wasser-Titel',
            32,
            212,
            190,
            24,
            { text: 'Wasser · ${appState.waterGlasses} / 8 Gläser', fg: '#0B251E', fontSize: 15, bold: true },
            {
              animations: {
                enter: { preset: 'fade', delayMs: 240, durationMs: 360 },
              },
            },
          ),
          makeEl(
            'el_water_prog',
            'progress',
            'Wasser-Fortschritt',
            32,
            244,
            296,
            10,
            { bg: '#E6F7F0', fg: '#059669', value: 65, radius: 5 },
            {
              animations: {
                enter: { preset: 'slideRight', delayMs: 260, durationMs: 450 },
              },
            },
          ),
          makeEl(
            'el_add_water',
            'button',
            'Glas hinzufügen',
            32,
            264,
            168,
            36,
            {
              text: '+ 1 Glas trinken',
              bg: '#059669',
              bgEnd: '#10B981',
              gradientAngle: 90,
              fg: '#FFFFFF',
              radius: 12,
              fontSize: 13,
              bold: true,
              elevation: 2,
            },
            {
              actionId: 'add_water_click',
              blocks: [
                createBlock('mutate_state', {
                  params: { name: 'waterGlasses', op: 'increment', amount: '1' },
                }),
                createBlock('show_snackbar', {
                  params: { message: 'Super! Ein weiteres Glas protokolliert.' },
                }),
              ],
              animations: {
                enter: { preset: 'scale', delayMs: 300, durationMs: 360 },
                tap: { preset: 'pressScale', scale: 0.94, durationMs: 130 },
              },
            },
          ),
          makeEl(
            'el_reset_btn',
            'outlined',
            'Reset-Button',
            212,
            264,
            116,
            36,
            { text: 'Zurücksetzen', fg: '#059669', radius: 12, fontSize: 12, bold: true },
            {
              actionId: 'reset_water_click',
              blocks: [
                createBlock('show_dialog', {
                  params: {
                    title: 'Tageszähler leeren?',
                    message: 'Möchtest du den Wasser-Zähler für heute wieder auf 0 setzen?',
                    confirmLabel: 'Zurücksetzen',
                    cancelLabel: 'Abbrechen',
                  },
                }),
                createBlock('set_state', {
                  params: { name: 'waterGlasses', value: '0' },
                }),
              ],
              animations: {
                tap: { preset: 'pressScale', scale: 0.95, durationMs: 120 },
              },
            },
          ),
          makeEl(
            'el_item_1',
            'listitem',
            'Lauf-Eintrag',
            16,
            328,
            328,
            68,
            {
              text: 'Morgenlauf 5 km',
              subtitle: 'Tempo 5:18 /km · 26 Min',
              icon: '✓',
              trailing: '›',
              bg: '#FFFFFF',
              fg: '#0B251E',
              radius: 16,
              elevation: 2,
            },
            {
              actionId: 'open_detail_click',
              animations: {
                enter: { preset: 'slideUp', delayMs: 340, durationMs: 420 },
                tap: { preset: 'pressScale', scale: 0.97, durationMs: 120 },
              },
            },
          ),
          makeEl(
            'el_item_2',
            'listitem',
            'Fokus-Eintrag',
            16,
            408,
            328,
            68,
            {
              text: 'Mobilität & Dehnen',
              subtitle: '15 Min Abendroutine',
              icon: '★',
              trailing: '›',
              bg: '#FFFFFF',
              fg: '#0B251E',
              radius: 16,
              elevation: 2,
            },
            {
              animations: {
                enter: { preset: 'slideUp', delayMs: 420, durationMs: 420 },
                tap: { preset: 'pressScale', scale: 0.97, durationMs: 120 },
              },
            },
          ),
          makeEl(
            'el_item_3',
            'listitem',
            'Coach-Tipp laden',
            16,
            488,
            328,
            68,
            {
              text: 'Neuen Motivations-Tipp laden',
              subtitle: 'Live-Abruf per HTTP-Baustein',
              icon: '⚡',
              trailing: 'Sync',
              bg: '#E6F7F0',
              fg: '#065F46',
              radius: 16,
            },
            {
              actionId: 'fetch_tip_click',
              blocks: [
                createBlock('http_get', {
                  params: {
                    url: 'https://api.example.com/tips/today',
                    targetState: 'coachTip',
                    jsonField: 'tip',
                    fallback: 'Kurze 10-Minuten-Pause hält dich fokussiert.',
                  },
                }),
                createBlock('show_snackbar', {
                  params: { message: 'Coach-Tipp aktualisiert' },
                }),
              ],
              animations: {
                enter: { preset: 'slideUp', delayMs: 500, durationMs: 420 },
                tap: { preset: 'pressScale', scale: 0.96, durationMs: 120 },
              },
            },
          ),
          makeEl(
            'el_bottom',
            'bottombar',
            'Navigation',
            0,
            652,
            360,
            68,
            { items: 'Heute,Statistik,Profil', value: 0, bg: '#FFFFFF', fg: '#059669' },
          ),
        ],
      },
      {
        id: 'scr_detail',
        name: 'Aktivität',
        bg: theme.background,
        statusBarsPadding: null,
        scrollable: false,
        transition: { type: 'slideHorizontal', durationMs: 280 },
        elements: [
          makeEl(
            'el_d_top',
            'topbar',
            'Detail-Leiste',
            0,
            24,
            360,
            60,
            { text: 'Morgenlauf 5 km', icon: '←', trailing: '★', bg: '#059669', fg: '#FFFFFF', fontSize: 18, bold: true },
            { actionId: 'detail_back_click' },
          ),
          makeEl(
            'el_d_card',
            'card',
            'Zusammenfassung',
            16,
            104,
            328,
            160,
            { bg: '#FFFFFF', radius: 20, elevation: 4, borderWidth: 1, borderColor: '#D1FAE5' },
            { animations: { enter: { preset: 'scale', delayMs: 80, durationMs: 420 } } },
          ),
          makeEl(
            'el_d_metric',
            'text',
            'Distanz',
            32,
            124,
            296,
            40,
            { text: '5,04 km', fg: '#059669', fontSize: 32, bold: true },
            { animations: { enter: { preset: 'slideUp', delayMs: 140, durationMs: 400 } } },
          ),
          makeEl(
            'el_d_sub',
            'text',
            'Detail-Text',
            32,
            172,
            296,
            72,
            { text: 'Starke Einheit! Deine aktuelle Serie beträgt ${appState.streakDays} Tage am Stück.', fg: '#334155', fontSize: 14 },
            { animations: { enter: { preset: 'fade', delayMs: 220, durationMs: 400 } } },
          ),
          makeEl(
            'el_d_done',
            'button',
            'Serie steigern',
            16,
            288,
            328,
            48,
            { text: 'Einheit abschließen (+1 Tag)', bg: '#059669', fg: '#FFFFFF', radius: 14, bold: true, elevation: 3 },
            {
              actionId: 'complete_run_click',
              blocks: [
                createBlock('mutate_state', {
                  params: { name: 'streakDays', op: 'increment', amount: '1' },
                }),
                createBlock('show_snackbar', {
                  params: { message: 'Serie erhöht! Weiter so.' },
                }),
              ],
              animations: { tap: { preset: 'pressScale', scale: 0.94, durationMs: 130 } },
            },
          ),
        ],
      },
    ],
    connections: [
      { id: 'c_fit_1', from: 'el_item_1', action: 'navigate', targetScreen: 'scr_detail' },
      { id: 'c_fit_2', from: 'el_d_top', action: 'popBackStack' },
    ],
    extensions: {},
  };
  ensureProjectBlocks(p);
  return p;
}

function createFocusListProject(): Project {
  const theme = presetTheme('nordic_indigo');
  const p: Project = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    name: 'FocusList',
    packageName: 'com.example.focuslist',
    scaleMode: 'proportional',
    device: { w: 360, h: 720 },
    grid: 8,
    startScreen: 'scr_tasks',
    statusBarsPadding: true,
    plugins: createEmptyPluginConfig(),
    theme,
    sharedState: [
      { id: 'st_open', name: 'openCount', type: 'Int', initial: '3', persisted: true },
      { id: 'st_onlyHigh', name: 'onlyPriority', type: 'Boolean', initial: 'false', persisted: false },
    ],
    components: [],
    screens: [
      {
        id: 'scr_tasks',
        name: 'Aufgaben',
        bg: theme.background,
        statusBarsPadding: null,
        scrollable: true,
        transition: createDefaultScreenTransition(),
        elements: [
          makeEl(
            'fl_top',
            'topbar',
            'AppBar',
            0,
            24,
            360,
            60,
            {
              text: 'FocusList (${appState.openCount})',
              icon: '☰',
              trailing: '✓',
              bg: '#4F46E5',
              bgEnd: '#6366F1',
              gradientAngle: 90,
              fg: '#FFFFFF',
              fontSize: 19,
              bold: true,
            },
          ),
          makeEl(
            'fl_search',
            'textfield',
            'Suchfeld',
            16,
            100,
            328,
            52,
            { placeholder: 'Aufgaben durchsuchen …', fg: '#64748B', radius: 14 },
            { animations: { enter: { preset: 'fade', delayMs: 60, durationMs: 360 } } },
          ),
          makeEl(
            'fl_chip_all',
            'chip',
            'Filter Alle',
            16,
            164,
            96,
            34,
            { text: 'Alle', checked: true, bg: '#EEF2FF', fg: '#4F46E5', radius: 10 },
            {
              blocks: [
                createBlock('set_state', { params: { name: 'onlyPriority', value: 'false' } }),
              ],
            },
          ),
          makeEl(
            'fl_chip_prio',
            'chip',
            'Filter Priorität',
            120,
            164,
            136,
            34,
            { text: 'Nur Priorität', checked: false, bg: '#EEF2FF', fg: '#4F46E5', radius: 10 },
            {
              blocks: [
                createBlock('mutate_state', { params: { name: 'onlyPriority', op: 'toggle' } }),
              ],
            },
          ),
          makeEl(
            'fl_t1',
            'listitem',
            'Aufgabe 1',
            16,
            212,
            328,
            70,
            {
              text: 'Android Release-Build prüfen',
              subtitle: 'Priorität Hoch · Heute 16:00',
              icon: '★',
              trailing: 'Hoch',
              bg: '#FFFFFF',
              fg: '#0F172A',
              radius: 16,
              elevation: 2,
            },
            {
              animations: {
                enter: { preset: 'slideUp', delayMs: 120, durationMs: 420 },
                tap: { preset: 'pressScale', scale: 0.97, durationMs: 120 },
              },
            },
          ),
          makeEl(
            'fl_t2',
            'listitem',
            'Aufgabe 2',
            16,
            294,
            328,
            70,
            {
              text: 'Compose Animationen verfeinern',
              subtitle: 'Design · Morgen',
              icon: '✦',
              trailing: 'Offen',
              bg: '#FFFFFF',
              fg: '#0F172A',
              radius: 16,
              elevation: 2,
            },
            {
              visibleWhen: '!onlyPriority',
              animations: {
                enter: { preset: 'slideUp', delayMs: 200, durationMs: 420 },
              },
            },
          ),
          makeEl(
            'fl_t3',
            'listitem',
            'Aufgabe 3',
            16,
            376,
            328,
            70,
            {
              text: 'Changelog & Screenshots aktualisieren',
              subtitle: 'Doku · Freitag',
              icon: '✎',
              trailing: 'Offen',
              bg: '#FFFFFF',
              fg: '#0F172A',
              radius: 16,
              elevation: 2,
            },
            {
              visibleWhen: '!onlyPriority',
              animations: {
                enter: { preset: 'slideUp', delayMs: 280, durationMs: 420 },
              },
            },
          ),
          makeEl(
            'fl_fab',
            'fab',
            'Neue Aufgabe',
            284,
            636,
            56,
            56,
            { bg: '#4F46E5', fg: '#FFFFFF', elevation: 6 },
            {
              actionId: 'add_task_click',
              blocks: [
                createBlock('mutate_state', { params: { name: 'openCount', op: 'increment', amount: '1' } }),
                createBlock('show_snackbar', { params: { message: 'Neue Aufgabe hinzugefügt' } }),
              ],
              animations: {
                enter: { preset: 'bounce', delayMs: 360, durationMs: 520, easing: 'springBouncy' },
                tap: { preset: 'pressScale', scale: 0.9, durationMs: 120 },
              },
            },
          ),
        ],
      },
    ],
    connections: [],
    extensions: {},
  };
  ensureProjectBlocks(p);
  return p;
}

function createNordicShopProject(): Project {
  const theme = presetTheme('sunset_coral');
  const p: Project = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    name: 'NordicShop',
    packageName: 'com.example.nordicshop',
    scaleMode: 'proportional',
    device: { w: 360, h: 720 },
    grid: 8,
    startScreen: 'scr_catalog',
    statusBarsPadding: true,
    plugins: createEmptyPluginConfig(),
    theme,
    sharedState: [
      { id: 'st_cart', name: 'cartCount', type: 'Int', initial: '1', persisted: true },
      { id: 'st_total', name: 'cartTotal', type: 'Int', initial: '89', persisted: true },
    ],
    components: [],
    screens: [
      {
        id: 'scr_catalog',
        name: 'Entdecken',
        bg: theme.background,
        statusBarsPadding: null,
        scrollable: true,
        transition: { type: 'fade', durationMs: 260 },
        elements: [
          makeEl(
            'sh_top',
            'topbar',
            'Shop-Header',
            0,
            24,
            360,
            58,
            { text: 'Nordic Living', icon: '✦', trailing: 'Warenkorb (${appState.cartCount})', bg: '#FFFFFF', fg: '#1C1410', fontSize: 18, bold: true },
            { actionId: 'open_cart_click' },
          ),
          makeEl(
            'sh_banner',
            'card',
            'Promo-Banner',
            16,
            96,
            328,
            168,
            { bg: '#EA580C', bgEnd: '#E11D48', gradientAngle: 125, radius: 24, elevation: 6 },
            { animations: { enter: { preset: 'scale', delayMs: 40, durationMs: 440 } } },
          ),
          makeEl(
            'sh_badge',
            'badge',
            'Neuheit',
            32,
            114,
            92,
            24,
            { text: 'EDITION 26', bg: '#FFF7ED', fg: '#C2410C', radius: 12, fontSize: 10, bold: true },
          ),
          makeEl(
            'sh_hero_t',
            'text',
            'Produkt-Titel',
            32,
            148,
            296,
            34,
            { text: 'Keramik-Lampe Alva', fg: '#FFFFFF', fontSize: 22, bold: true },
            { animations: { enter: { preset: 'slideUp', delayMs: 120, durationMs: 400 } } },
          ),
          makeEl(
            'sh_hero_sub',
            'text',
            'Produkt-Preis',
            32,
            184,
            296,
            26,
            { text: 'Handgefertigt · 89 € inkl. Versand', fg: '#FFEDD5', fontSize: 14 },
          ),
          makeEl(
            'sh_add_btn',
            'button',
            'In Warenkorb',
            32,
            218,
            168,
            34,
            { text: 'In den Warenkorb', bg: '#FFFFFF', fg: '#C2410C', radius: 12, fontSize: 13, bold: true },
            {
              actionId: 'add_cart_click',
              blocks: [
                createBlock('mutate_state', { params: { name: 'cartCount', op: 'increment', amount: '1' } }),
                createBlock('mutate_state', { params: { name: 'cartTotal', op: 'increment', amount: '89' } }),
                createBlock('show_snackbar', { params: { message: 'Keramik-Lampe zum Warenkorb hinzugefügt' } }),
              ],
              animations: { tap: { preset: 'pressScale', scale: 0.94, durationMs: 120 } },
            },
          ),
          makeEl(
            'sh_p1',
            'listitem',
            'Produkt 1',
            16,
            284,
            328,
            72,
            { text: 'Leinen-Kissen Sand', subtitle: '45×45 cm · Bio-Leinen', icon: '●', trailing: '39 €', bg: '#FFFFFF', fg: '#1C1410', radius: 16, elevation: 2 },
            { animations: { enter: { preset: 'slideUp', delayMs: 220, durationMs: 420 } } },
          ),
          makeEl(
            'sh_p2',
            'listitem',
            'Produkt 2',
            16,
            368,
            328,
            72,
            { text: 'Eichenholz-Tablett', subtitle: 'Geölt · Handarbeit', icon: '●', trailing: '54 €', bg: '#FFFFFF', fg: '#1C1410', radius: 16, elevation: 2 },
            { animations: { enter: { preset: 'slideUp', delayMs: 300, durationMs: 420 } } },
          ),
          makeEl(
            'sh_go_cart',
            'button',
            'Zur Kasse',
            16,
            464,
            328,
            48,
            { text: 'Warenkorb öffnen (${appState.cartCount} · ${appState.cartTotal} €)', bg: '#EA580C', fg: '#FFFFFF', radius: 16, bold: true, elevation: 4 },
            { animations: { tap: { preset: 'pressScale', scale: 0.95, durationMs: 120 } } },
          ),
        ],
      },
      {
        id: 'scr_checkout',
        name: 'Kasse',
        bg: theme.background,
        statusBarsPadding: null,
        scrollable: false,
        transition: { type: 'slideUp', durationMs: 300 },
        elements: [
          makeEl(
            'ch_top',
            'topbar',
            'Kasse-Header',
            0,
            24,
            360,
            58,
            { text: 'Warenkorb', icon: '←', trailing: '', bg: '#FFFFFF', fg: '#1C1410', fontSize: 18, bold: true },
          ),
          makeEl(
            'ch_card',
            'card',
            'Summe-Karte',
            16,
            104,
            328,
            136,
            { bg: '#FFFFFF', radius: 20, elevation: 3, borderWidth: 1, borderColor: '#FED7AA' },
          ),
          makeEl(
            'ch_sum_t',
            'text',
            'Gesamtsumme',
            32,
            124,
            296,
            32,
            { text: 'Gesamt: ${appState.cartTotal} €', fg: '#1C1410', fontSize: 24, bold: true },
          ),
          makeEl(
            'ch_sum_sub',
            'text',
            'Artikelanzahl',
            32,
            164,
            296,
            24,
            { text: '${appState.cartCount} Artikel · Kostenloser Versand', fg: '#78716C', fontSize: 13 },
          ),
          makeEl(
            'ch_order',
            'button',
            'Bestellen',
            16,
            264,
            328,
            50,
            { text: 'Jetzt bestellen', bg: '#EA580C', bgEnd: '#E11D48', gradientAngle: 90, fg: '#FFFFFF', radius: 16, bold: true, elevation: 5 },
            {
              actionId: 'confirm_order_click',
              blocks: [
                createBlock('show_dialog', {
                  params: {
                    title: 'Bestellung bestätigt',
                    message: 'Vielen Dank! Deine Bestellung wird heute noch verpackt.',
                    confirmLabel: 'Fertig',
                    cancelLabel: 'Schließen',
                  },
                }),
                createBlock('set_state', { params: { name: 'cartCount', value: '0' } }),
                createBlock('set_state', { params: { name: 'cartTotal', value: '0' } }),
              ],
              animations: { tap: { preset: 'pressScale', scale: 0.94, durationMs: 120 } },
            },
          ),
        ],
      },
    ],
    connections: [
      { id: 'c_sh_1', from: 'sh_go_cart', action: 'navigate', targetScreen: 'scr_checkout' },
      { id: 'c_sh_2', from: 'sh_top', action: 'navigate', targetScreen: 'scr_checkout' },
      { id: 'c_sh_3', from: 'ch_top', action: 'popBackStack' },
    ],
    extensions: {},
  };
  ensureProjectBlocks(p);
  return p;
}

function createOnboardingLoginProject(): Project {
  const theme = presetTheme('midnight_slate');
  const p: Project = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    name: 'NovaAuth',
    packageName: 'com.example.novaauth',
    scaleMode: 'proportional',
    device: { w: 360, h: 720 },
    grid: 8,
    startScreen: 'scr_welcome',
    statusBarsPadding: true,
    plugins: createEmptyPluginConfig(),
    theme,
    sharedState: [
      { id: 'st_email', name: 'userEmail', type: 'String', initial: '""', persisted: true },
      { id: 'st_logged', name: 'isSignedIn', type: 'Boolean', initial: 'false', persisted: true },
    ],
    components: [],
    screens: [
      {
        id: 'scr_welcome',
        name: 'Willkommen',
        bg: theme.background,
        statusBarsPadding: null,
        scrollable: false,
        transition: { type: 'fade', durationMs: 320 },
        elements: [
          makeEl(
            'ob_orb',
            'card',
            'Hero-Glow',
            124,
            104,
            112,
            112,
            { bg: '#7C5CFF', bgEnd: '#38BDF8', gradientAngle: 135, radius: 32, elevation: 10 },
            {
              animations: {
                enter: { preset: 'bounce', delayMs: 40, durationMs: 620, easing: 'springBouncy' },
                loop: { preset: 'float', durationMs: 2800, amplitude: 6 },
              },
            },
          ),
          makeEl(
            'ob_logo',
            'text',
            'Symbol',
            124,
            132,
            112,
            56,
            { text: '◆', fg: '#FFFFFF', fontSize: 40, bold: true, align: 'center' },
            {
              animations: {
                enter: { preset: 'scale', delayMs: 120, durationMs: 420 },
                loop: { preset: 'float', durationMs: 2800, amplitude: 6 },
              },
            },
          ),
          makeEl(
            'ob_h1',
            'text',
            'Titel',
            24,
            252,
            312,
            72,
            { text: 'Schneller starten mit deiner App', fg: '#F8FAFC', fontSize: 28, bold: true, align: 'center' },
            { animations: { enter: { preset: 'slideUp', delayMs: 200, durationMs: 460 } } },
          ),
          makeEl(
            'ob_sub',
            'text',
            'Untertitel',
            32,
            336,
            296,
            52,
            { text: 'Animierte Übergänge, Validierung und geschützter Back-Stack direkt einsatzbereit.', fg: '#94A3B8', fontSize: 14, align: 'center' },
            { animations: { enter: { preset: 'fade', delayMs: 320, durationMs: 460 } } },
          ),
          makeEl(
            'ob_cta',
            'button',
            'Loslegen',
            24,
            584,
            312,
            52,
            { text: 'Konto anmelden', bg: '#7C5CFF', bgEnd: '#6366F1', gradientAngle: 90, fg: '#FFFFFF', radius: 16, fontSize: 15, bold: true, elevation: 6 },
            {
              animations: {
                enter: { preset: 'slideUp', delayMs: 400, durationMs: 460 },
                tap: { preset: 'pressScale', scale: 0.95, durationMs: 130 },
              },
            },
          ),
        ],
      },
      {
        id: 'scr_login',
        name: 'Anmelden',
        bg: theme.background,
        statusBarsPadding: null,
        scrollable: false,
        transition: { type: 'slideHorizontal', durationMs: 280 },
        elements: [
          makeEl(
            'lg_top',
            'topbar',
            'Login-Leiste',
            0,
            24,
            360,
            56,
            { text: 'Anmelden', icon: '←', trailing: '', bg: '#151A27', fg: '#F1F5F9', fontSize: 18, bold: true },
          ),
          makeEl(
            'lg_card',
            'card',
            'Formular-Karte',
            16,
            116,
            328,
            280,
            { bg: '#151A27', radius: 20, elevation: 4, borderWidth: 1, borderColor: '#2E3750' },
            { animations: { enter: { preset: 'slideUp', delayMs: 60, durationMs: 400 } } },
          ),
          makeEl(
            'lg_email',
            'textfield',
            'E-Mail',
            32,
            148,
            296,
            54,
            { placeholder: 'name@beispiel.de', fg: '#94A3B8', radius: 12 },
          ),
          makeEl(
            'lg_pass',
            'textfield',
            'Passwort',
            32,
            218,
            296,
            54,
            { placeholder: 'Passwort (mind. 6 Zeichen)', fg: '#94A3B8', radius: 12 },
          ),
          makeEl(
            'lg_submit',
            'button',
            'Einloggen',
            32,
            304,
            296,
            50,
            { text: 'Weiter zum Dashboard', bg: '#7C5CFF', fg: '#FFFFFF', radius: 14, bold: true },
            {
              actionId: 'login_submit_click',
              blocks: [
                createBlock('validate_input', {
                  params: {
                    targetEl: 'lg_email',
                    rule: 'email',
                    errorMessage: 'Bitte gib eine gültige E-Mail-Adresse ein.',
                  },
                }),
                createBlock('set_state', { params: { name: 'isSignedIn', value: 'true' } }),
                createBlock('show_snackbar', { params: { message: 'Erfolgreich angemeldet' } }),
              ],
              animations: { tap: { preset: 'pressScale', scale: 0.95, durationMs: 120 } },
            },
          ),
        ],
      },
      {
        id: 'scr_home',
        name: 'Dashboard',
        bg: theme.background,
        statusBarsPadding: null,
        scrollable: false,
        transition: { type: 'scale', durationMs: 300 },
        elements: [
          makeEl(
            'hm_card',
            'card',
            'Status-Karte',
            16,
            64,
            328,
            156,
            { bg: '#7C5CFF', bgEnd: '#38BDF8', gradientAngle: 135, radius: 22, elevation: 8 },
            { animations: { enter: { preset: 'scale', delayMs: 60, durationMs: 420 } } },
          ),
          makeEl(
            'hm_t',
            'text',
            'Willkommen-Text',
            32,
            92,
            296,
            36,
            { text: 'Du bist eingeloggt', fg: '#FFFFFF', fontSize: 24, bold: true },
          ),
          makeEl(
            'hm_s',
            'text',
            'Status-Sub',
            32,
            136,
            296,
            48,
            { text: 'Der Login-Screen wurde über navigateAndClear sauber aus dem Back-Stack entfernt.', fg: '#E0E7FF', fontSize: 13 },
          ),
          makeEl(
            'hm_logout',
            'outlined',
            'Abmelden',
            16,
            252,
            328,
            48,
            { text: 'Abmelden', fg: '#A78BFA', radius: 14, bold: true },
            {
              blocks: [
                createBlock('set_state', { params: { name: 'isSignedIn', value: 'false' } }),
              ],
            },
          ),
        ],
      },
    ],
    connections: [
      { id: 'c_ob_1', from: 'ob_cta', action: 'navigate', targetScreen: 'scr_login' },
      { id: 'c_ob_2', from: 'lg_top', action: 'popBackStack' },
      { id: 'c_ob_3', from: 'lg_submit', action: 'navigateAndClear', targetScreen: 'scr_home' },
      { id: 'c_ob_4', from: 'hm_logout', action: 'navigateAndClear', targetScreen: 'scr_welcome' },
    ],
    extensions: {},
  };
  ensureProjectBlocks(p);
  return p;
}

export const APP_TEMPLATES: AppTemplateMeta[] = [
  {
    id: 'pulsefit',
    name: 'PulseFit – Habit & Fitness',
    category: 'Gesundheit & Tracking',
    description: 'Gradient-Hero, persistenter Wasser- & Serien-Zähler, gestaffelte Animationen, Dialog & HTTP-Coach-Tipp.',
    accent: '#059669',
    screenCount: 2,
    highlights: ['Gradient-Hero', 'Gestaffelte Motion', 'Persistenter State', 'HTTP + Dialog'],
    create: createHabitTrackerProject,
  },
  {
    id: 'focuslist',
    name: 'FocusList – Aufgaben',
    category: 'Produktivität',
    description: 'Aufgaben-Board mit Suchfeld, Filter-Chips, bedingter Sichtbarkeit (visibleWhen) und animiertem FAB.',
    accent: '#4F46E5',
    screenCount: 1,
    highlights: ['Filter-Chips', 'visibleWhen', 'Bounce-FAB', 'Snackbar'],
    create: createFocusListProject,
  },
  {
    id: 'nordicshop',
    name: 'NordicShop – Showcase',
    category: 'E-Commerce',
    description: 'Editorial Produkt-Showcase mit Warenkorb-Zähler, Gesamtsumme im AppState und animiertem Kassen-Screen.',
    accent: '#EA580C',
    screenCount: 2,
    highlights: ['2 Screens', 'Warenkorb-State', 'Bestell-Dialog', 'Slide-Up-Kasse'],
    create: createNordicShopProject,
  },
  {
    id: 'novaauth',
    name: 'NovaAuth – Onboarding & Login',
    category: 'Auth & Flows',
    description: 'Dunkles Midnight-Theme mit schwebendem Logo, E-Mail-Validierung und sauberem navigateAndClear-Flow.',
    accent: '#7C5CFF',
    screenCount: 3,
    highlights: ['3 Screens', 'Float-Animation', 'Form-Validierung', 'Back-Stack Clear'],
    create: createOnboardingLoginProject,
  },
];

export const SCREEN_SNIPPETS: ScreenSnippet[] = [
  {
    id: 'hero_gradient',
    name: 'Gradient Hero-Banner',
    category: 'Header',
    description: 'Farbverlaufs-Karte mit Titel, Untertitel und Einblend-Animation.',
    createElements: (theme, startY) => [
      makeEl(
        uid('card'),
        'card',
        'Hero-Banner',
        16,
        startY,
        328,
        136,
        { bg: theme.primary, bgEnd: theme.secondary, gradientAngle: 135, radius: theme.defaultRadius + 4, elevation: 6 },
        { animations: { enter: { preset: 'slideDown', delayMs: 0, durationMs: 420 } } },
      ),
      makeEl(
        uid('text'),
        'text',
        'Hero-Titel',
        32,
        startY + 24,
        296,
        34,
        { text: 'Willkommen zurück', fg: theme.onPrimary, fontSize: 22, bold: true },
        { animations: { enter: { preset: 'slideUp', delayMs: 100, durationMs: 380 } } },
      ),
      makeEl(
        uid('text'),
        'text',
        'Hero-Untertitel',
        32,
        startY + 62,
        296,
        44,
        { text: 'Alles auf einen Blick bereit für deinen Tag.', fg: theme.onPrimary, fontSize: 13, opacity: 88 },
        { animations: { enter: { preset: 'fade', delayMs: 180, durationMs: 380 } } },
      ),
    ],
  },
  {
    id: 'kpi_duo',
    name: 'Statistik-Duo (2 Karten)',
    category: 'Daten',
    description: 'Zwei harmonische Kennzahlen-Karten nebeneinander mit Stagger-Animation.',
    createElements: (theme, startY) => [
      makeEl(
        uid('card'),
        'card',
        'KPI-Karte Links',
        16,
        startY,
        158,
        96,
        { bg: theme.surface, radius: theme.defaultRadius, elevation: 2, borderWidth: 1, borderColor: theme.outline },
        { animations: { enter: { preset: 'scale', delayMs: 60, durationMs: 380 } } },
      ),
      makeEl(
        uid('text'),
        'text',
        'KPI-Wert Links',
        28,
        startY + 18,
        134,
        32,
        { text: '24', fg: theme.primary, fontSize: 26, bold: true },
      ),
      makeEl(
        uid('text'),
        'text',
        'KPI-Label Links',
        28,
        startY + 56,
        134,
        22,
        { text: 'Aktive Punkte', fg: theme.onSurface, fontSize: 12, opacity: 75 },
      ),
      makeEl(
        uid('card'),
        'card',
        'KPI-Karte Rechts',
        186,
        startY,
        158,
        96,
        { bg: theme.surface, radius: theme.defaultRadius, elevation: 2, borderWidth: 1, borderColor: theme.outline },
        { animations: { enter: { preset: 'scale', delayMs: 140, durationMs: 380 } } },
      ),
      makeEl(
        uid('text'),
        'text',
        'KPI-Wert Rechts',
        198,
        startY + 18,
        134,
        32,
        { text: '92 %', fg: theme.secondary, fontSize: 26, bold: true },
      ),
      makeEl(
        uid('text'),
        'text',
        'KPI-Label Rechts',
        198,
        startY + 56,
        134,
        22,
        { text: 'Ziel erreicht', fg: theme.onSurface, fontSize: 12, opacity: 75 },
      ),
    ],
  },
  {
    id: 'login_card',
    name: 'Login-Formular-Block',
    category: 'Formulare',
    description: 'Karte mit E-Mail, Passwort und Button inkl. E-Mail-Validierung.',
    createElements: (theme, startY) => {
      const emailId = uid('textfield');
      return [
        makeEl(
          uid('card'),
          'card',
          'Login-Karte',
          16,
          startY,
          328,
          228,
          { bg: theme.surface, radius: theme.defaultRadius, elevation: 3, borderWidth: 1, borderColor: theme.outline },
          { animations: { enter: { preset: 'slideUp', delayMs: 40, durationMs: 400 } } },
        ),
        makeEl(emailId, 'textfield', 'E-Mail-Feld', 32, startY + 20, 296, 52, {
          placeholder: 'E-Mail-Adresse',
          fg: theme.outline,
          radius: 12,
        }),
        makeEl(uid('textfield'), 'textfield', 'Passwort-Feld', 32, startY + 84, 296, 52, {
          placeholder: 'Passwort',
          fg: theme.outline,
          radius: 12,
        }),
        makeEl(
          uid('button'),
          'button',
          'Login-Button',
          32,
          startY + 154,
          296,
          48,
          { text: 'Anmelden', bg: theme.primary, fg: theme.onPrimary, radius: 12, bold: true },
          {
            actionId: 'snippet_login_click',
            blocks: [
              createBlock('validate_input', {
                params: { targetEl: emailId, rule: 'email', errorMessage: 'Gültige E-Mail erforderlich.' },
              }),
              createBlock('show_snackbar', { params: { message: 'Eingabe gültig!' } }),
            ],
            animations: { tap: { preset: 'pressScale', scale: 0.95, durationMs: 120 } },
          },
        ),
      ];
    },
  },
  {
    id: 'profile_header',
    name: 'Profil-Kopf',
    category: 'Header',
    description: 'Avatar-Icon, Name, Status-Badge und Aktionsbutton.',
    createElements: (theme, startY) => [
      makeEl(
        uid('card'),
        'card',
        'Profil-Karte',
        16,
        startY,
        328,
        92,
        { bg: theme.surface, radius: theme.defaultRadius, elevation: 2, borderWidth: 1, borderColor: theme.outline },
      ),
      makeEl(uid('iconbutton'), 'iconbutton', 'Avatar', 32, startY + 20, 52, 52, {
        icon: '★',
        bg: theme.surfaceVariant,
        fg: theme.primary,
        radius: 26,
        fontSize: 22,
      }),
      makeEl(uid('text'), 'text', 'Benutzername', 98, startY + 20, 160, 26, {
        text: 'Alex Lindner',
        fg: theme.onSurface,
        fontSize: 16,
        bold: true,
      }),
      makeEl(uid('badge'), 'badge', 'Pro-Badge', 98, startY + 50, 82, 22, {
        text: 'AKTIV',
        bg: theme.surfaceVariant,
        fg: theme.primary,
        radius: 11,
        fontSize: 10,
        bold: true,
      }),
    ],
  },
  {
    id: 'bottom_nav',
    name: 'Bottom-Navigation',
    category: 'Navigation',
    description: 'Material-3-Navigationsleiste am unteren Bildschirmrand.',
    createElements: (theme) => [
      makeEl(uid('bottombar'), 'bottombar', 'BottomBar', 0, 652, 360, 68, {
        items: 'Start,Entdecken,Profil',
        value: 0,
        bg: theme.surface,
        fg: theme.primary,
      }),
    ],
  },
];
