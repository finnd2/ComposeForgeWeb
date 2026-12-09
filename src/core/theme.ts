import type { Element, Project } from './model';

export interface AppTheme {
  presetId: string;
  darkMode: boolean;
  primary: string;
  onPrimary: string;
  secondary: string;
  background: string;
  surface: string;
  surfaceVariant: string;
  onSurface: string;
  outline: string;
  defaultRadius: number;
}

export interface ThemePreset {
  id: string;
  name: string;
  subtitle: string;
  theme: AppTheme;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'nordic_indigo',
    name: 'Nordic Indigo',
    subtitle: 'Klarer Material-3-Look mit modernem Indigo',
    theme: {
      presetId: 'nordic_indigo',
      darkMode: false,
      primary: '#4F46E5',
      onPrimary: '#FFFFFF',
      secondary: '#0EA5E9',
      background: '#F8FAFC',
      surface: '#FFFFFF',
      surfaceVariant: '#EEF2FF',
      onSurface: '#0F172A',
      outline: '#CBD5E1',
      defaultRadius: 16,
    },
  },
  {
    id: 'forest_emerald',
    name: 'Forest Emerald',
    subtitle: 'Frische Gesundheits-, Finanz- & Natur-Apps',
    theme: {
      presetId: 'forest_emerald',
      darkMode: false,
      primary: '#059669',
      onPrimary: '#FFFFFF',
      secondary: '#0D9488',
      background: '#F4FBF8',
      surface: '#FFFFFF',
      surfaceVariant: '#E6F7F0',
      onSurface: '#0B251E',
      outline: '#B8DDD0',
      defaultRadius: 18,
    },
  },
  {
    id: 'sunset_coral',
    name: 'Sunset Coral',
    subtitle: 'Warme Lifestyle-, Food- & Shop-Erlebnisse',
    theme: {
      presetId: 'sunset_coral',
      darkMode: false,
      primary: '#EA580C',
      onPrimary: '#FFFFFF',
      secondary: '#E11D48',
      background: '#FFFBF7',
      surface: '#FFFFFF',
      surfaceVariant: '#FFEDD5',
      onSurface: '#1C1410',
      outline: '#FED7AA',
      defaultRadius: 20,
    },
  },
  {
    id: 'midnight_slate',
    name: 'Midnight Slate',
    subtitle: 'Ruhiges dunkles Pro-Design mit Violett-Akzent',
    theme: {
      presetId: 'midnight_slate',
      darkMode: true,
      primary: '#7C5CFF',
      onPrimary: '#FFFFFF',
      secondary: '#38BDF8',
      background: '#0C0F17',
      surface: '#151A27',
      surfaceVariant: '#1E2538',
      onSurface: '#F1F5F9',
      outline: '#2E3750',
      defaultRadius: 16,
    },
  },
  {
    id: 'warm_sand',
    name: 'Editorial Sand',
    subtitle: 'Minimalistisch, ruhig und lesefreundlich',
    theme: {
      presetId: 'warm_sand',
      darkMode: false,
      primary: '#292524',
      onPrimary: '#FAFAF9',
      secondary: '#B45309',
      background: '#FAF8F5',
      surface: '#FFFFFF',
      surfaceVariant: '#F2EDE6',
      onSurface: '#1C1917',
      outline: '#D6CFC5',
      defaultRadius: 14,
    },
  },
  {
    id: 'oled_pulse',
    name: 'OLED Pulse',
    subtitle: 'Tiefschwarz mit prägnantem Smaragd-Akzent',
    theme: {
      presetId: 'oled_pulse',
      darkMode: true,
      primary: '#10B981',
      onPrimary: '#042F2E',
      secondary: '#6366F1',
      background: '#05070A',
      surface: '#11151E',
      surfaceVariant: '#19202E',
      onSurface: '#F8FAFC',
      outline: '#263042',
      defaultRadius: 18,
    },
  },
];

export function createDefaultTheme(): AppTheme {
  return { ...THEME_PRESETS[0].theme };
}

function cleanHex(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toUpperCase() : fallback;
}

export function normalizeProjectTheme(raw: unknown): AppTheme {
  const def = createDefaultTheme();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Record<string, unknown>;
  return {
    presetId: typeof obj.presetId === 'string' && obj.presetId.trim() ? obj.presetId : 'custom',
    darkMode: Boolean(obj.darkMode ?? def.darkMode),
    primary: cleanHex(obj.primary, def.primary),
    onPrimary: cleanHex(obj.onPrimary, def.onPrimary),
    secondary: cleanHex(obj.secondary, def.secondary),
    background: cleanHex(obj.background, def.background),
    surface: cleanHex(obj.surface, def.surface),
    surfaceVariant: cleanHex(obj.surfaceVariant, def.surfaceVariant),
    onSurface: cleanHex(obj.onSurface, def.onSurface),
    outline: cleanHex(obj.outline, def.outline),
    defaultRadius: Math.max(0, Math.min(32, Number(obj.defaultRadius ?? def.defaultRadius) || 16)),
  };
}

export interface ThemeSwatch {
  label: string;
  color: string;
}

export function getThemeSwatches(theme: AppTheme): ThemeSwatch[] {
  return [
    { label: 'Primary', color: theme.primary },
    { label: 'OnPrimary', color: theme.onPrimary },
    { label: 'Secondary', color: theme.secondary },
    { label: 'Background', color: theme.background },
    { label: 'Surface', color: theme.surface },
    { label: 'SurfaceVar', color: theme.surfaceVariant },
    { label: 'OnSurface', color: theme.onSurface },
    { label: 'Outline', color: theme.outline },
  ];
}

function remapElementToTheme(el: Element, theme: AppTheme): void {
  const p = el.props;
  switch (el.type) {
    case 'button':
    case 'fab':
      p.bg = theme.primary;
      p.fg = theme.onPrimary;
      if (p.bgEnd) p.bgEnd = theme.secondary;
      if (el.type === 'button') p.radius = Math.max(8, theme.defaultRadius);
      break;
    case 'outlined':
      p.fg = theme.primary;
      p.radius = Math.max(8, theme.defaultRadius);
      break;
    case 'iconbutton':
      p.bg = theme.surfaceVariant;
      p.fg = theme.primary;
      break;
    case 'topbar':
      p.bg = theme.primary;
      p.fg = theme.onPrimary;
      if (p.bgEnd) p.bgEnd = theme.secondary;
      break;
    case 'bottombar':
      p.bg = theme.surface;
      p.fg = theme.primary;
      break;
    case 'card':
    case 'column':
    case 'row':
      if (p.bgEnd) {
        p.bg = theme.primary;
        p.bgEnd = theme.secondary;
      } else {
        p.bg = theme.surfaceVariant;
      }
      p.radius = theme.defaultRadius;
      break;
    case 'listitem':
      p.bg = theme.surface;
      p.fg = theme.onSurface;
      p.radius = Math.max(8, theme.defaultRadius - 4);
      break;
    case 'text':
      p.fg = theme.onSurface;
      break;
    case 'textfield':
      p.fg = theme.outline;
      p.radius = Math.max(8, theme.defaultRadius - 4);
      break;
    case 'switch':
    case 'checkbox':
    case 'slider':
    case 'radiogroup':
      p.fg = theme.primary;
      break;
    case 'chip':
      p.bg = theme.surfaceVariant;
      p.fg = theme.primary;
      break;
    case 'badge':
      p.bg = theme.surfaceVariant;
      p.fg = theme.primary;
      break;
    case 'progress':
      p.bg = theme.surfaceVariant;
      p.fg = theme.primary;
      break;
    case 'divider':
      p.bg = theme.outline;
      break;
    case 'image':
      p.bg = theme.surfaceVariant;
      p.fg = theme.outline;
      p.radius = Math.max(8, theme.defaultRadius - 4);
      break;
    default:
      p.bg = theme.surfaceVariant;
      p.fg = theme.onSurface;
      break;
  }
}

export function applyThemeToProject(project: Project, theme: AppTheme): void {
  project.theme = { ...theme };
  for (const screen of project.screens) {
    screen.bg = theme.background;
    for (const el of screen.elements) {
      remapElementToTheme(el, theme);
    }
  }
}

function kotlinColor(hex: string): string {
  const m = hex.trim().match(/^#?([0-9a-fA-F]{6})$/);
  return m ? `Color(0xFF${m[1].toUpperCase()})` : 'Color(0xFF4F46E5)';
}

export function generateAppThemeKotlin(pkg: string, theme: AppTheme): string {
  const schemeFn = theme.darkMode ? 'darkColorScheme' : 'lightColorScheme';
  return [
    `package ${pkg}`,
    '',
    'import androidx.compose.foundation.shape.RoundedCornerShape',
    'import androidx.compose.material3.MaterialTheme',
    'import androidx.compose.material3.Shapes',
    `import androidx.compose.material3.${schemeFn}`,
    'import androidx.compose.runtime.Composable',
    'import androidx.compose.ui.graphics.Color',
    'import androidx.compose.ui.unit.dp',
    '',
    '/** Generiert von ComposeForge – zentrales Material-3-Theme der App. */',
    `private val AppColorScheme = ${schemeFn}(`,
    `    primary = ${kotlinColor(theme.primary)},`,
    `    onPrimary = ${kotlinColor(theme.onPrimary)},`,
    `    secondary = ${kotlinColor(theme.secondary)},`,
    `    background = ${kotlinColor(theme.background)},`,
    `    surface = ${kotlinColor(theme.surface)},`,
    `    surfaceVariant = ${kotlinColor(theme.surfaceVariant)},`,
    `    onBackground = ${kotlinColor(theme.onSurface)},`,
    `    onSurface = ${kotlinColor(theme.onSurface)},`,
    `    outline = ${kotlinColor(theme.outline)},`,
    ')',
    '',
    'private val AppShapes = Shapes(',
    `    small = RoundedCornerShape(${Math.max(4, Math.round(theme.defaultRadius * 0.5))}.dp),`,
    `    medium = RoundedCornerShape(${Math.max(6, theme.defaultRadius)}.dp),`,
    `    large = RoundedCornerShape(${Math.min(32, Math.round(theme.defaultRadius * 1.4))}.dp),`,
    ')',
    '',
    '@Composable',
    'fun AppTheme(content: @Composable () -> Unit) {',
    '    MaterialTheme(',
    '        colorScheme = AppColorScheme,',
    '        shapes = AppShapes,',
    '        content = content',
    '    )',
    '}',
    '',
  ].join('\n');
}
