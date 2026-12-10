import {
  BASE_PROPS,
  ensureProjectBlocks,
  type Element,
  type ElementProps,
  type Project,
} from './model';
import { createDefaultMotion, createDefaultScreenTransition } from './motion';
import { createEmptyPluginConfig } from './plugins';
import { getWidgetDef } from './registry';
import { createDefaultTheme } from './theme';
import { CURRENT_SCHEMA_VERSION } from './migrations';

function el(
  type: string,
  name: string,
  x: number,
  y: number,
  w: number | null,
  h: number | null,
  action: string,
  id: string,
  props: Partial<ElementProps>,
  enterPreset: 'none' | 'fade' | 'slideUp' | 'slideDown' | 'scale' | 'bounce' = 'none',
  delayMs = 0,
  tapPress = false,
): Element {
  const wd = getWidgetDef(type);
  const animations = createDefaultMotion();
  if (enterPreset !== 'none') {
    animations.enter.preset = enterPreset;
    animations.enter.delayMs = delayMs;
  }
  if (tapPress) {
    animations.tap.preset = 'pressScale';
  }
  return {
    id,
    type,
    name,
    x,
    y,
    w: w ?? wd.w,
    h: h ?? wd.h,
    actionId: action,
    props: { ...BASE_PROPS, ...wd.props, ...props },
    scaleMode: 'inherit',
    blocks: [],
    animations,
  };
}

function header(prefix: string, title: string): Element[] {
  return [
    el('card', 'Kopfzeile', 0, 0, 360, 72, '', `${prefix}_header`, {
      bg: '#4F46E5',
      bgEnd: '#6366F1',
      gradientAngle: 120,
      radius: 0,
      elevation: 3,
    }),
    el('text', 'Titel', 24, 22, 312, 32, '', `${prefix}_title`, {
      text: title,
      fg: '#FFFFFF',
      fontSize: 20,
      bold: true,
    }),
  ];
}

export function createDemoProject(): Project {
  const theme = createDefaultTheme();
  const login: Element[] = [
    ...header('login', 'ComposeForge Demo'),
    el(
      'text',
      'Willkommen',
      24,
      100,
      312,
      40,
      '',
      'login_welcome',
      { text: 'Willkommen zurück', fg: '#0F172A', fontSize: 28, bold: true },
      'slideUp',
      40,
    ),
    el(
      'text',
      'Hinweis',
      24,
      144,
      312,
      24,
      '',
      'login_hint',
      { text: 'Melde dich an, um fortzufahren.', fg: '#475569', fontSize: 14 },
      'fade',
      110,
    ),
    el(
      'textfield',
      'E-Mail',
      24,
      200,
      312,
      56,
      '',
      'login_mail',
      { placeholder: 'E-Mail', fg: '#64748B', radius: 14 },
      'slideUp',
      160,
    ),
    el(
      'textfield',
      'Passwort',
      24,
      272,
      312,
      56,
      '',
      'login_pw',
      { placeholder: 'Passwort', fg: '#64748B', radius: 14 },
      'slideUp',
      220,
    ),
    el('switch', 'Angemeldet bleiben', 24, 352, 52, 32, '', 'login_remember', {
      fg: '#4F46E5',
      checked: true,
    }),
    el('text', 'Schalter-Label', 88, 352, 220, 32, '', 'login_remember_text', {
      text: 'Angemeldet bleiben',
      fg: '#0F172A',
      fontSize: 14,
    }),
    el(
      'button',
      'Anmelden',
      24,
      416,
      312,
      52,
      'auth_login',
      'login_button',
      {
        text: 'Anmelden',
        bg: '#4F46E5',
        bgEnd: '#6366F1',
        gradientAngle: 90,
        fg: '#FFFFFF',
        radius: 16,
        bold: true,
        elevation: 4,
      },
      'slideUp',
      280,
      true,
    ),
    el(
      'outlined',
      'Registrieren',
      24,
      488,
      312,
      52,
      'auth_register',
      'login_register',
      { text: 'Registrieren', fg: '#4F46E5', radius: 16, bold: true },
      'fade',
      340,
      true,
    ),
  ];

  const home: Element[] = [
    ...header('home', 'Dashboard'),
    el(
      'text',
      'Begrüßung',
      24,
      96,
      312,
      40,
      '',
      'home_greeting',
      { text: 'Hallo Welt', fg: '#0F172A', fontSize: 26, bold: true },
      'slideUp',
      40,
    ),
    el(
      'card',
      'Info-Karte',
      24,
      152,
      312,
      136,
      '',
      'home_card',
      { bg: '#EEF2FF', radius: 20, elevation: 2, borderWidth: 1, borderColor: '#C7D2FE' },
      'scale',
      100,
    ),
    el('text', 'Info-Text', 44, 172, 272, 48, '', 'home_card_text', {
      text: 'Diese Karte wird per Verbindung ein- und ausgeblendet.',
      fg: '#1E293B',
      fontSize: 15,
    }),
    el('progress', 'Fortschritt', 44, 244, 272, 8, '', 'home_progress', {
      bg: '#C7D2FE',
      fg: '#4F46E5',
      value: 65,
      radius: 4,
    }),
    el('slider', 'Lautstärke', 24, 320, 312, 32, 'volume_changed', 'home_slider', {
      fg: '#4F46E5',
      value: 40,
    }),
    el(
      'button',
      'Karte umschalten',
      24,
      376,
      152,
      48,
      'home_toggle_card',
      'home_toggle',
      { text: 'Karte ein/aus', bg: '#4F46E5', fg: '#FFFFFF', radius: 16, bold: true },
      'slideUp',
      180,
      true,
    ),
    el(
      'button',
      'Status setzen',
      184,
      376,
      152,
      48,
      'home_set_status',
      'home_status',
      { text: 'Status setzen', bg: '#0EA5E9', fg: '#FFFFFF', radius: 16, bold: true },
      'slideUp',
      240,
      true,
    ),
    el(
      'outlined',
      'Abmelden',
      24,
      448,
      152,
      48,
      'auth_logout',
      'home_logout',
      { text: 'Abmelden', fg: '#4F46E5', radius: 16, bold: true },
      'fade',
      280,
      true,
    ),
    el(
      'fab',
      'Neue Aktion',
      280,
      632,
      56,
      56,
      'home_fab_click',
      'home_fab',
      { bg: '#4F46E5', fg: '#FFFFFF', elevation: 6 },
      'bounce',
      320,
      true,
    ),
  ];

  const project: Project = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    name: 'Demo-App',
    packageName: 'com.example.composeforge',
    scaleMode: 'proportional',
    device: { w: 360, h: 720 },
    grid: 8,
    startScreen: 'screen_login',
    screens: [
      {
        id: 'screen_login',
        name: 'Login',
        bg: theme.background,
        elements: login,
        statusBarsPadding: null,
        scrollable: false,
        transition: createDefaultScreenTransition(),
      },
      {
        id: 'screen_home',
        name: 'Home',
        bg: theme.background,
        elements: home,
        statusBarsPadding: null,
        scrollable: false,
        transition: createDefaultScreenTransition(),
      },
    ],
    connections: [
      { id: 'demo_c1', from: 'login_button', action: 'navigate', targetScreen: 'screen_home' },
      { id: 'demo_c2', from: 'home_logout', action: 'navigateAndClear', targetScreen: 'screen_login' },
      { id: 'demo_c3', from: 'home_toggle', action: 'toggle', targetEl: 'home_card' },
      { id: 'demo_c4', from: 'home_toggle', action: 'toggle', targetEl: 'home_card_text' },
      { id: 'demo_c5', from: 'home_status', action: 'setText', targetEl: 'home_greeting', param: 'Status: aktiv ✔' },
    ],
    statusBarsPadding: false,
    sharedState: [{ id: 'demo_status', name: 'status', type: 'String', initial: '"bereit"', persisted: false }],
    components: [],
    plugins: createEmptyPluginConfig(),
    theme,
    extensions: {},
  };

  ensureProjectBlocks(project);
  return project;
}
