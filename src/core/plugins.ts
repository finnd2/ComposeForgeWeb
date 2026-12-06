/**
 * Manifest-based Plugin & Dependency Registry for ComposeForge.
 * Heavy Android libraries (Coil, Material Icons Extended, Lottie, Retrofit, CameraX)
 * are kept strictly out of the base template and injected into app/build.gradle.kts
 * and AndroidManifest.xml only when explicitly enabled per project.
 */

export type PluginCategory = 'Medien' | 'UI & Icons' | 'Netzwerk' | 'Hardware' | 'Custom';

export interface PluginBlockSpec {
  type: string;
  label: string;
  description: string;
  slot?: 'event' | 'ui';
  imports?: string[];
  prelude?: string[];
  code: string;
}

export interface PluginWidgetSpec {
  type: string;
  label: string;
  category?: string;
  w: number;
  h: number;
  defaultText?: string;
  bg?: string;
  fg?: string;
  radius?: number;
  imports?: string[];
  composeTemplate: string;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  category: PluginCategory;
  gradleDependencies: string[];
  permissions?: string[];
  blocks?: PluginBlockSpec[];
  widgets?: PluginWidgetSpec[];
  source?: 'builtin' | 'custom';
}

export interface ProjectPluginConfig {
  enabled: string[];
  custom: PluginManifest[];
}

export const BUILTIN_PLUGIN_CATALOG: PluginManifest[] = [
  {
    id: 'coil',
    name: 'Coil Compose',
    version: '2.7.0',
    description:
      'Lädt externe Bild-URLs (https://…) asynchron per AsyncImage direkt in Jetpack Compose.',
    category: 'Medien',
    gradleDependencies: ['implementation("io.coil-kt:coil-compose:2.7.0")'],
    permissions: ['android.permission.INTERNET'],
    source: 'builtin',
  },
  {
    id: 'material-icons-extended',
    name: 'Material Icons Extended',
    version: 'BOM',
    description:
      'Bindet die vollständige Material-3-Icon-Bibliothek (Icons.Rounded.*, Icons.Outlined.*) ein.',
    category: 'UI & Icons',
    gradleDependencies: ['implementation("androidx.compose.material:material-icons-extended")'],
    blocks: [
      {
        type: 'plugin_material_icon',
        label: 'Material Icon (UI)',
        description: 'Zeichnet ein Material-Icons-Extended-Symbol als Composable.',
        slot: 'ui',
        imports: [
          'androidx.compose.material.icons.Icons',
          'androidx.compose.material.icons.rounded.Star',
          'androidx.compose.material3.Icon',
        ],
        code: 'Icon(imageVector = Icons.Rounded.Star, contentDescription = "Icon")',
      },
    ],
    source: 'builtin',
  },
  {
    id: 'lottie',
    name: 'Lottie Compose',
    version: '6.6.0',
    description: 'Vektor-Animationen (JSON/Lottie) direkt als Compose-Baustein abspielen.',
    category: 'Medien',
    gradleDependencies: ['implementation("com.airbnb.android:lottie-compose:6.6.0")'],
    blocks: [
      {
        type: 'plugin_lottie_anim',
        label: 'Lottie-Animation (UI)',
        description: 'Fügt ein LottieAnimation-Template im UI-Slot ein.',
        slot: 'ui',
        imports: [
          'com.airbnb.lottie.compose.LottieAnimation',
          'com.airbnb.lottie.compose.LottieCompositionSpec',
          'com.airbnb.lottie.compose.rememberLottieComposition',
        ],
        code: 'val comp by rememberLottieComposition(LottieCompositionSpec.Asset("animation.json"))\nLottieAnimation(composition = comp, iterations = Int.MAX_VALUE)',
      },
    ],
    source: 'builtin',
  },
  {
    id: 'retrofit',
    name: 'Retrofit + Gson',
    version: '2.11.0',
    description: 'Typsichere REST-API-Aufrufe mit JSON-Deserialisierung für Android.',
    category: 'Netzwerk',
    gradleDependencies: [
      'implementation("com.squareup.retrofit2:retrofit:2.11.0")',
      'implementation("com.squareup.retrofit2:converter-gson:2.11.0")',
    ],
    permissions: ['android.permission.INTERNET'],
    blocks: [
      {
        type: 'plugin_http_dispatch',
        label: 'API-Request auslösen',
        description: 'Dispatched eine dedizierte API-Action an AppLogic.kt (Retrofit).',
        slot: 'event',
        code: 'actions.dispatch("api_fetch")',
      },
    ],
    source: 'builtin',
  },
  {
    id: 'camerax',
    name: 'CameraX',
    version: '1.4.0',
    description: 'Kamera-Vorschau, Foto-Aufnahme und Lifecycle-Bindung via Jetpack CameraX.',
    category: 'Hardware',
    gradleDependencies: [
      'implementation("androidx.camera:camera-core:1.4.0")',
      'implementation("androidx.camera:camera-camera2:1.4.0")',
      'implementation("androidx.camera:camera-lifecycle:1.4.0")',
      'implementation("androidx.camera:camera-view:1.4.0")',
    ],
    permissions: ['android.permission.CAMERA'],
    source: 'builtin',
  },
];

export function createEmptyPluginConfig(): ProjectPluginConfig {
  return { enabled: [], custom: [] };
}

export function normalizePluginManifest(raw: unknown): PluginManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = String(obj.id ?? '').trim().replace(/[^a-zA-Z0-9._-]/g, '-');
  const name = String(obj.name ?? '').trim();
  if (!id || !name) return null;

  const depsRaw = Array.isArray(obj.gradleDependencies) ? obj.gradleDependencies : [];
  const gradleDependencies = depsRaw
    .map((d) => String(d).trim())
    .filter((d) => d.length > 0 && !d.includes('\n'));

  const permsRaw = Array.isArray(obj.permissions) ? obj.permissions : [];
  const permissions = permsRaw
    .map((p) => String(p).trim())
    .filter((p) => /^[A-Za-z0-9_.]+$/.test(p));

  const validCats: PluginCategory[] = ['Medien', 'UI & Icons', 'Netzwerk', 'Hardware', 'Custom'];
  const category = validCats.includes(obj.category as PluginCategory)
    ? (obj.category as PluginCategory)
    : 'Custom';

  const blocks: PluginBlockSpec[] = Array.isArray(obj.blocks)
    ? obj.blocks
        .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
        .map((b) => ({
          type: String(b.type ?? '').trim() || `plugin_${id}_block`,
          label: String(b.label ?? 'Plugin-Baustein').trim(),
          description: String(b.description ?? '').trim(),
          slot: b.slot === 'ui' ? 'ui' : 'event',
          imports: Array.isArray(b.imports) ? b.imports.map(String) : [],
          prelude: Array.isArray(b.prelude) ? b.prelude.map(String) : [],
          code: String(b.code ?? ''),
        }))
    : [];

  const widgets: PluginWidgetSpec[] = Array.isArray(obj.widgets)
    ? obj.widgets
        .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
        .map((w) => ({
          type: String(w.type ?? '').trim() || `plugin_${id}_widget`,
          label: String(w.label ?? 'Plugin-Widget').trim(),
          category: String(w.category ?? 'Plugins').trim() || 'Plugins',
          w: Math.max(24, Number(w.w ?? 160) || 160),
          h: Math.max(24, Number(w.h ?? 64) || 64),
          defaultText: w.defaultText !== undefined ? String(w.defaultText) : undefined,
          bg: w.bg !== undefined ? String(w.bg) : '#EADDFF',
          fg: w.fg !== undefined ? String(w.fg) : '#1C1B1F',
          radius: w.radius !== undefined ? Number(w.radius) : 12,
          imports: Array.isArray(w.imports) ? w.imports.map(String) : [],
          composeTemplate: String(w.composeTemplate ?? 'Box(modifier = {{MODIFIER}}) { Text({{TEXT}}) }'),
        }))
    : [];

  return {
    id,
    name,
    version: String(obj.version ?? '1.0.0').trim() || '1.0.0',
    description: String(obj.description ?? '').trim(),
    category,
    gradleDependencies,
    ...(permissions.length > 0 ? { permissions } : {}),
    ...(blocks.length > 0 ? { blocks } : {}),
    ...(widgets.length > 0 ? { widgets } : {}),
    source: 'custom',
  };
}

export function normalizeProjectPlugins(raw: unknown): ProjectPluginConfig {
  if (!raw || typeof raw !== 'object') return createEmptyPluginConfig();
  const obj = raw as Record<string, unknown>;
  const enabled = Array.isArray(obj.enabled)
    ? Array.from(new Set(obj.enabled.map((s) => String(s).trim()).filter(Boolean)))
    : [];
  const custom = Array.isArray(obj.custom)
    ? obj.custom
        .map(normalizePluginManifest)
        .filter((m): m is PluginManifest => Boolean(m))
    : [];
  return { enabled, custom };
}

export function getAllAvailablePlugins(config: ProjectPluginConfig): PluginManifest[] {
  const map = new Map<string, PluginManifest>();
  for (const p of BUILTIN_PLUGIN_CATALOG) map.set(p.id, p);
  for (const p of config.custom) map.set(p.id, p);
  return Array.from(map.values());
}

export function getEnabledPlugins(config: ProjectPluginConfig): PluginManifest[] {
  const enabledSet = new Set(config.enabled);
  return getAllAvailablePlugins(config).filter((p) => enabledSet.has(p.id));
}

export function isPluginEnabled(config: ProjectPluginConfig | undefined, pluginId: string): boolean {
  return Boolean(config?.enabled.includes(pluginId));
}

export function collectPluginGradleLines(config: ProjectPluginConfig): Array<{
  pluginName: string;
  lines: string[];
}> {
  return getEnabledPlugins(config)
    .filter((p) => p.gradleDependencies.length > 0)
    .map((p) => ({ pluginName: p.name, lines: p.gradleDependencies }));
}

export function collectPluginPermissions(config: ProjectPluginConfig): string[] {
  const perms = new Set<string>();
  for (const p of getEnabledPlugins(config)) {
    for (const perm of p.permissions ?? []) perms.add(perm);
  }
  return Array.from(perms).sort();
}

export function getEnabledPluginBlocks(config: ProjectPluginConfig): PluginBlockSpec[] {
  return getEnabledPlugins(config).flatMap((p) => p.blocks ?? []);
}

export function getEnabledPluginWidgets(config: ProjectPluginConfig): PluginWidgetSpec[] {
  return getEnabledPlugins(config).flatMap((p) => p.widgets ?? []);
}
