import JSZip from 'jszip';
import { allElements, type Project } from './model';
import { collectStrings, exportKotlinCompose, type ExportFile } from './kotlinExporter';
import { localeDir, stringsXml, translationsOf } from './strings';
import { getMediaMemorySnapshot, isExternalHttpUrl, resolveAllMediaDataUrls } from './mediaStore';
import { collectPluginGradleLines, collectPluginPermissions, isPluginEnabled } from './plugins';
import { safePackage } from './registry';

export const GRADLE_VERSION = '8.10.2';
export const AGP_VERSION = '8.7.3';
export const KOTLIN_VERSION = '2.0.21';
export const COMPILE_SDK = 35;
export const BUILD_TOOLS = '35.0.0';
export const MIN_SDK = 24;

export const EXTERNAL_REQUIREMENTS: Array<{ name: string; purpose: string }> = [
  { name: 'JDK 17+', purpose: 'Gradle und das Android-Gradle-Plugin; Android Studio bringt eine JBR mit.' },
  { name: `Android SDK Platform android-${COMPILE_SDK}`, purpose: 'Stellt android.jar zum Kompilieren bereit.' },
  { name: `Android SDK Build-Tools ${BUILD_TOOLS}`, purpose: 'Enthält unter anderem aapt2 und d8.' },
  { name: 'Android SDK Platform-Tools', purpose: 'Nur zum Installieren/Testen per USB; adb liegt hier.' },
  { name: `Gradle ${GRADLE_VERSION}`, purpose: 'Wird beim ersten Build automatisch in Android Studio oder über Gradle geladen.' },
];

export interface ManifestEntry {
  path: string;
  role: string;
  overwrittenOnExport: boolean;
  binary: boolean;
  sizeBytes: number;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function settingsGradle(): string {
  return `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "ComposeForgeApp"
include(":app")
`;
}

function rootBuildGradle(): string {
  return `plugins {
    id("com.android.application") version "${AGP_VERSION}" apply false
    id("org.jetbrains.kotlin.android") version "${KOTLIN_VERSION}" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "${KOTLIN_VERSION}" apply false
}
`;
}

function appBuildGradle(pkg: string, project: Project): string {
  const pluginBlocks = collectPluginGradleLines(project.plugins);
  const pluginSection =
    pluginBlocks.length > 0
      ? [
          '',
          '    // Aktivierte ComposeForge-Plugins (Manifest-basiert)',
          ...pluginBlocks.flatMap((pb) => [
            `    // Plugin: ${pb.pluginName}`,
            ...pb.lines.map((line) => `    ${line}`),
          ]),
        ].join('\n')
      : '';

  return `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "${pkg}"
    compileSdk = ${COMPILE_SDK}

    defaultConfig {
        applicationId = "${pkg}"
        minSdk = ${MIN_SDK}
        targetSdk = ${COMPILE_SDK}
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlin {
        compilerOptions {
            jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        }
    }
    buildFeatures {
        compose = true
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.runtime:runtime")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.navigation:navigation-compose:2.8.5")${pluginSection}
}
`;
}

function androidManifest(project: Project): string {
  const perms = new Set(collectPluginPermissions(project.plugins));
  const usesExternalImg = allElements(project).some(
    (e) => e.type === 'image' && isExternalHttpUrl(e.props.src),
  );
  const usesHttpGet = allElements(project).some((e) =>
    e.blocks.some(
      (b) =>
        b.enabled &&
        b.type === 'http_get' &&
        (b.params.url ?? '').trim().length > 0 &&
        (b.params.targetState ?? '').trim().length > 0,
    ),
  );
  if ((usesExternalImg && isPluginEnabled(project.plugins, 'coil')) || usesHttpGet) {
    perms.add('android.permission.INTERNET');
  }
  const permLines = Array.from(perms)
    .sort()
    .map((p) => `    <uses-permission android:name="${p}" />`);

  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
${permLines.length > 0 ? permLines.join('\n') + '\n' : ''}    <application
        android:allowBackup="true"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.ComposeForge">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`;
}

function themesXml(): string {
  return `<resources>
    <style name="Theme.ComposeForge" parent="android:style/Theme.Material.Light.NoActionBar">
        <item name="android:fontFamily">sans</item>
        <item name="android:windowActionModeOverlay">true</item>
        <item name="android:windowNoTitle">true</item>
    </style>
</resources>
`;
}

function wrapperProperties(): string {
  return `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip
networkTimeout=60000
validateDistributionUrl=true
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`;
}

function gradleProperties(): string {
  return [
    'org.gradle.jvmargs=-Xmx768m -XX:MaxMetaspaceSize=384m -Dfile.encoding=UTF-8 -XX:+UseSerialGC',
    'org.gradle.workers.max=1',
    'org.gradle.daemon=false',
    'kotlin.compiler.execution.strategy=in-process',
    'kotlin.incremental=false',
    'android.useAndroidX=true',
    'android.nonTransitiveRClass=true',
    'kotlin.code.style=official',
    '',
  ].join('\n');
}

function setupWrapperShell(): string {
  return `#!/usr/bin/env bash
set -euo pipefail

# ComposeForge verzichtet bewusst auf eingecheckte Binärdateien (gradle-wrapper.jar).
# Dieses Skript lädt den offiziellen Gradle-Wrapper lokal nach.
if ! command -v gradle >/dev/null 2>&1; then
  echo "Hinweis: Öffne den Ordner direkt in Android Studio (lädt Gradle ${GRADLE_VERSION} automatisch)"
  echo "oder installiere Gradle lokal und führe erneut aus: gradle wrapper --gradle-version ${GRADLE_VERSION}"
  exit 1
fi

gradle wrapper --gradle-version ${GRADLE_VERSION}
echo "Gradle-Wrapper ${GRADLE_VERSION} bereit. Build starten mit: ./gradlew assembleDebug"
`;
}

function setupWrapperBat(): string {
  return `@echo off
REM ComposeForge verzichtet bewusst auf eingecheckte Binaerdateien (gradle-wrapper.jar).
where gradle >nul 2>&1
if errorlevel 1 (
  echo Oeffne den Ordner direkt in Android Studio oder installiere Gradle lokal.
  echo Danach ausfuehren: gradle wrapper --gradle-version ${GRADLE_VERSION}
  exit /b 1
)
gradle wrapper --gradle-version ${GRADLE_VERSION}
echo Gradle-Wrapper ${GRADLE_VERSION} bereit. Build starten mit: gradlew.bat assembleDebug
`;
}

function fileRole(path: string): string {
  if (path.endsWith('AppLogic.kt')) return 'Deine Aktionslogik; wird beim erneuten Export nicht überschrieben';
  if (path.endsWith('MainActivity.kt')) return 'Android-Einstieg; wird beim erneuten Export nicht überschrieben';
  if (path.endsWith('Screen.kt')) return 'Generierte Compose-Oberfläche';
  if (path.endsWith('AppState.kt')) return 'Zentraler App-State über alle Screens (State-Hoisting)';
  if (path.endsWith('AppNavigation.kt')) return 'Generierte Navigation und Routen';
  if (path.endsWith('UiActions.kt')) return 'Generierte Action-ID-Konstanten';
  if (path.endsWith('ActionRegistry.kt')) return 'Dynamische Anbindung der App-Logik';
  if (path.endsWith('AndroidManifest.xml')) return 'App-Deklaration, Permissions und Launcher-Activity';
  if (path.endsWith('.gradle.kts')) return 'Gradle-/Android-Konfiguration inkl. aktivierter Plugins';
  if (path.includes('gradle/wrapper')) return 'Gradle-Wrapper-Konfiguration (ohne Binär-JAR)';
  if (path.startsWith('setup-gradle-wrapper.')) return 'Hilfsskript zum Nachladen von gradle-wrapper.jar';
  if (path === 'local.properties.example') return 'Beispiel für den lokalen SDK-Pfad; in local.properties kopieren';
  if (path === 'ANLEITUNG.md') return 'Voraussetzungen und Build-/Installationsschritte';
  if (path === 'PROJEKT_SCHEMA.md' || path === 'export-schema.json') return 'Übersicht dieses Exports';
  if (path.includes('drawable-')) return 'Aus dem Projekt übernommene Bildressource';
  if (path.endsWith('.xml')) return 'Android-Ressource';
  return 'Projektdatei';
}

function byteSize(file: ExportFile): number {
  if (file.binaryBase64) return Math.floor((file.binaryBase64.length * 3) / 4);
  return new TextEncoder().encode(file.code).length;
}

function instructionsMarkdown(project: Project): string {
  const reqs = EXTERNAL_REQUIREMENTS.map((r) => `- **${r.name}**: ${r.purpose}`).join('\n');
  const activePlugins = collectPluginGradleLines(project.plugins);
  const pluginNote =
    activePlugins.length > 0
      ? `\n## Aktivierte Plugins\n\n${activePlugins.map((p) => `- **${p.pluginName}**: \`${p.lines.join('`, `')}\``).join('\n')}\n`
      : '';
  return `# ${project.name}: Android-Projekt vorbereiten und APK bauen

ComposeForge hält das Projekt strikt schlank und **binärfrei**: weder \`gradle-wrapper.jar\` noch Android-SDKs oder ungenutzte Bibliotheken werden gebündelt.

## Benötigte externe Werkzeuge (nicht im Projekt enthalten)

${reqs}
${pluginNote}
Am einfachsten installierst du **Android Studio**: https://developer.android.com/studio

## Option A: Direkt in Android Studio bauen (empfohlen)

1. ZIP entpacken und den Ordner in Android Studio über **Open** öffnen.
2. Android Studio liest \`gradle/wrapper/gradle-wrapper.properties\` und lädt Gradle ${GRADLE_VERSION} automatisch.
3. **Build > Build App Bundle(s) / APK(s) > Build APK(s)** wählen.
4. Das fertige APK liegt unter \`app/build/outputs/apk/debug/app-debug.apk\`.

## Option B: Gradle-Wrapper per Terminal initialisieren (ohne Binär-JAR im Repo)

\`\`\`bash
gradle wrapper --gradle-version ${GRADLE_VERSION}
./gradlew assembleDebug
\`\`\`

Alternativ kannst du \`./setup-gradle-wrapper.sh\` (Linux/macOS) bzw. \`setup-gradle-wrapper.bat\` (Windows) ausführen.

## Auf einem Android-Gerät installieren

1. Entwickleroptionen und **USB-Debugging** aktivieren.
2. Im Terminal ausführen:

\`\`\`bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
\`\`\`
`;
}

/**
 * The project's declared locales.
 *
 * Read from `extensions.locales` when present (the studio will write it), otherwise derived: a
 * project whose UI language is German gets a `values-de/` file even before anyone declares it, because
 * the alternative is shipping a German app with no German resource file.
 */
function projectLocales(project: Project): { default: string; others: string[] } {
  const declared = project.extensions?.locales as { default?: string; others?: string[] } | undefined;
  if (declared?.others?.length) {
    return { default: declared.default ?? 'en', others: declared.others };
  }
  return { default: 'en', others: [] };
}

export function androidProjectFiles(
  project: Project,
  mediaDataMap: Record<string, string> = getMediaMemorySnapshot(),
): ExportFile[] {
  const pkg = safePackage(project.packageName);
  const files: ExportFile[] = [
    ...exportKotlinCompose(project, mediaDataMap),
    { path: 'settings.gradle.kts', code: settingsGradle() },
    { path: 'build.gradle.kts', code: rootBuildGradle() },
    { path: 'gradle.properties', code: gradleProperties() },
    { path: 'app/build.gradle.kts', code: appBuildGradle(pkg, project) },
    { path: 'app/proguard-rules.pro', code: '# ComposeForge: keine zusätzlichen Regeln nötig.\n' },
    { path: 'app/src/main/AndroidManifest.xml', code: androidManifest(project) },
    { path: 'app/src/main/res/values/strings.xml', code: stringsXml(project.name, collectStrings(project)) },
    // One file per declared locale. Untranslated keys are emitted with the default text, so the file
    // is immediately editable instead of being a list of missing strings.
    ...projectLocales(project).others.map((tag) => ({
      path: `app/src/main/res/${localeDir(tag)}/strings.xml`,
      code: stringsXml(
        project.name,
        collectStrings(project).map((entry) => ({
          ...entry,
          value: translationsOf(project, tag)[entry.key] ?? entry.value,
        })),
      ),
    })),
    { path: 'app/src/main/res/values/themes.xml', code: themesXml() },
    { path: 'gradle/wrapper/gradle-wrapper.properties', code: wrapperProperties() },
    { path: 'setup-gradle-wrapper.sh', code: setupWrapperShell() },
    { path: 'setup-gradle-wrapper.bat', code: setupWrapperBat() },
    { path: 'local.properties.example', code: '# Beispiel: sdk.dir=/pfad/zum/android-sdk\n' },
    {
      path: '.gitignore',
      code: '.gradle/\nlocal.properties\nbuild/\napp/build/\n*.apk\n*.jar\nmedia/\n.idea/\n',
    },
  ];

  const docsPlaceholder: ExportFile[] = [
    { path: 'ANLEITUNG.md', code: '' },
    { path: 'PROJEKT_SCHEMA.md', code: '' },
    { path: 'export-schema.json', code: '' },
  ];

  const manifest = buildManifest([...files, ...docsPlaceholder]);
  const rows = [
    '| Datei | Aufgabe | Bei erneutem Export |',
    '|---|---|---|',
    ...manifest.map(
      (m) => `| \`${m.path}\` | ${m.role} | ${m.overwrittenOnExport ? 'wird aktualisiert' : 'bleibt erhalten'} |`,
    ),
  ];

  const schemaMd = `# Projekt-Schema: ${project.name}\n\nPackage: \`${pkg}\`\n\n## Dateien\n\n${rows.join('\n')}\n`;
  const schemaJson =
    JSON.stringify(
      {
        schemaVersion: 1,
        project: project.name,
        package: pkg,
        compileSdk: COMPILE_SDK,
        buildTools: BUILD_TOOLS,
        files: manifest.map(({ sizeBytes: _s, ...rest }) => rest),
        externalRequirements: EXTERNAL_REQUIREMENTS,
      },
      null,
      2,
    ) + '\n';

  files.push(
    { path: 'ANLEITUNG.md', code: instructionsMarkdown(project) },
    { path: 'PROJEKT_SCHEMA.md', code: schemaMd },
    { path: 'export-schema.json', code: schemaJson },
  );

  return files;
}

function buildManifest(files: ExportFile[]): ManifestEntry[] {
  return [...files]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((f) => ({
      path: f.path,
      role: fileRole(f.path),
      overwrittenOnExport: !f.userOwned,
      binary: Boolean(f.binaryBase64),
      sizeBytes: byteSize(f),
    }));
}

export function androidExportManifest(
  project: Project,
  mediaDataMap: Record<string, string> = getMediaMemorySnapshot(),
): ManifestEntry[] {
  return buildManifest(androidProjectFiles(project, mediaDataMap));
}

/**
 * Resolves all IndexedDB media references (`idb://...`) asynchronously before generating
 * the complete Android project file list for ZIP export.
 */
export async function prepareAndroidProjectFiles(project: Project): Promise<ExportFile[]> {
  const refs = allElements(project)
    .map((e) => e.props.src || '')
    .filter(Boolean);
  const mediaDataMap = await resolveAllMediaDataUrls(refs);
  return androidProjectFiles(project, { ...getMediaMemorySnapshot(), ...mediaDataMap });
}

export async function prepareKotlinComposeFiles(project: Project): Promise<ExportFile[]> {
  const refs = allElements(project)
    .map((e) => e.props.src || '')
    .filter(Boolean);
  const mediaDataMap = await resolveAllMediaDataUrls(refs);
  return exportKotlinCompose(project, { ...getMediaMemorySnapshot(), ...mediaDataMap });
}

export async function downloadExportZip(files: ExportFile[], zipName: string): Promise<void> {
  const zip = new JSZip();
  for (const f of files) {
    if (f.binaryBase64) {
      zip.file(f.path, f.binaryBase64, { base64: true });
    } else {
      zip.file(f.path, f.code);
    }
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = zipName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
