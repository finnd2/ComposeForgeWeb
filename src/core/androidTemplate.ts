import JSZip from 'jszip';
import type { Project } from './model';
import { exportKotlinCompose, type ExportFile } from './kotlinExporter';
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

function appBuildGradle(pkg: string): string {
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
    implementation("androidx.navigation:navigation-compose:2.8.5")
}
`;
}

function androidManifest(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application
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

function stringsXml(appName: string): string {
  return `<resources>
    <string name="app_name">${escapeXml(appName)}</string>
</resources>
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

function fileRole(path: string): string {
  if (path.endsWith('AppLogic.kt')) return 'Deine Aktionslogik; wird beim erneuten Export nicht überschrieben';
  if (path.endsWith('MainActivity.kt')) return 'Android-Einstieg; wird beim erneuten Export nicht überschrieben';
  if (path.endsWith('Screen.kt')) return 'Generierte Compose-Oberfläche';
  if (path.endsWith('AppState.kt')) return 'Zentraler App-State über alle Screens (State-Hoisting)';
  if (path.endsWith('AppNavigation.kt')) return 'Generierte Navigation und Routen';
  if (path.endsWith('UiActions.kt')) return 'Generierte Action-ID-Konstanten';
  if (path.endsWith('ActionRegistry.kt')) return 'Dynamische Anbindung der App-Logik';
  if (path.endsWith('AndroidManifest.xml')) return 'App-Deklaration und Launcher-Activity';
  if (path.endsWith('.gradle.kts')) return 'Gradle-/Android-Konfiguration';
  if (path.includes('gradle/wrapper')) return 'Gradle-Wrapper-Konfiguration';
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
  return `# ${project.name}: Android-Projekt vorbereiten und APK bauen

ComposeForge hat die Projektstruktur vorbereitet. Es werden keine Android-Werkzeuge oder großen Icon-Pakete gebündelt.

## Benötigte externe Werkzeuge (nicht im Projekt enthalten)

${reqs}

Am einfachsten installierst du **Android Studio**: https://developer.android.com/studio

## APK bauen in Android Studio

1. ZIP entpacken und den Ordner in Android Studio über **Open** öffnen.
2. Gradle-Sync abwarten und fehlende SDK-Pakete bei Bedarf über den SDK Manager nachinstallieren.
3. **Build > Build App Bundle(s) / APK(s) > Build APK(s)** wählen.
4. Das fertige APK liegt unter \`app/build/outputs/apk/debug/app-debug.apk\`.

## Auf einem Android-Gerät installieren

1. Entwickleroptionen und **USB-Debugging** aktivieren.
2. Im Terminal ausführen:

\`\`\`bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
\`\`\`
`;
}

export function androidProjectFiles(project: Project): ExportFile[] {
  const pkg = safePackage(project.packageName);
  const files: ExportFile[] = [
    ...exportKotlinCompose(project),
    { path: 'settings.gradle.kts', code: settingsGradle() },
    { path: 'build.gradle.kts', code: rootBuildGradle() },
    { path: 'gradle.properties', code: gradleProperties() },
    { path: 'app/build.gradle.kts', code: appBuildGradle(pkg) },
    { path: 'app/proguard-rules.pro', code: '# ComposeForge: keine zusätzlichen Regeln nötig.\n' },
    { path: 'app/src/main/AndroidManifest.xml', code: androidManifest() },
    { path: 'app/src/main/res/values/strings.xml', code: stringsXml(project.name) },
    { path: 'app/src/main/res/values/themes.xml', code: themesXml() },
    { path: 'gradle/wrapper/gradle-wrapper.properties', code: wrapperProperties() },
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

export function androidExportManifest(project: Project): ManifestEntry[] {
  return buildManifest(androidProjectFiles(project));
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
