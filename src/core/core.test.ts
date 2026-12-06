import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createDemoProject } from './demo';
import {
  BASE_PROPS,
  buildContainerMembership,
  createEmptyProject,
  ensureProjectBlocks,
  type Element,
  type Project,
} from './model';
import { exportKotlinCompose } from './kotlinExporter';
import { androidProjectFiles } from './androidTemplate';
import {
  compileConditionToKotlin,
  createInitialSharedStateMap,
  evaluateStateAssignment,
  evaluateVisibilityCondition,
  interpolateAppStateText,
  parseStateLiteral,
} from './previewRuntime';
import {
  buildBaselineSnapshot,
  computeFileDiffs,
  computeLineDiff,
  selectUpdateExportFiles,
} from './exportDiff';
import { normalizePluginManifest } from './plugins';

function makeEl(partial: Partial<Element> & Pick<Element, 'id' | 'type' | 'name'>): Element {
  return {
    x: 16,
    y: 32,
    w: 200,
    h: 48,
    actionId: '',
    scaleMode: 'inherit',
    blocks: [],
    ...partial,
    props: { ...BASE_PROPS, ...(partial.props ?? {}) },
  };
}

describe('previewRuntime pure logic', () => {
  it('parses Kotlin state literals accurately', () => {
    assert.equal(parseStateLiteral('String', '"Hallo Welt"'), 'Hallo Welt');
    assert.equal(parseStateLiteral('Boolean', 'true'), true);
    assert.equal(parseStateLiteral('Boolean', 'false'), false);
    assert.equal(parseStateLiteral('Int', '42'), 42);
    assert.equal(parseStateLiteral('Float', '3.5f'), 3.5);
  });

  it('evaluates conditional visibility expressions and compiles to Kotlin', () => {
    const state = createInitialSharedStateMap([
      { id: 's1', name: 'status', type: 'String', initial: '"aktiv"' },
      { id: 's2', name: 'count', type: 'Int', initial: '5' },
      { id: 's3', name: 'isHidden', type: 'Boolean', initial: 'false' },
    ]);

    assert.equal(evaluateVisibilityCondition('status == "aktiv"', state), true);
    assert.equal(evaluateVisibilityCondition('status == "bereit"', state), false);
    assert.equal(evaluateVisibilityCondition('!isHidden && count >= 5', state), true);
    assert.equal(evaluateVisibilityCondition('isHidden || count < 2', state), false);

    assert.equal(
      compileConditionToKotlin('status == "status" && !isHidden', ['status', 'isHidden']),
      'appState.status == "status" && !appState.isHidden',
    );
  });

  it('interpolates ${appState.<name>} and evaluates set_state assignments', () => {
    const state = { status: 'bereit', count: 2, active: false };
    assert.equal(
      interpolateAppStateText('Status: ${appState.status} (#${count})', state),
      'Status: bereit (#2)',
    );
    assert.equal(evaluateStateAssignment('Int', 'count + 3', state), 5);
    assert.equal(evaluateStateAssignment('Boolean', '!active', state), true);
    assert.equal(evaluateStateAssignment('String', '"fertig"', state), 'fertig');
  });
});

describe('exportDiff & user-owned file protection', () => {
  it('computes line diffs and excludes AppLogic.kt / MainActivity.kt from Update-Only Re-Export', () => {
    const diffLines = computeLineDiff('a\nb\nc', 'a\nb2\nc\nd');
    assert.equal(diffLines.filter((l) => l.kind === 'add').length, 2);
    assert.equal(diffLines.filter((l) => l.kind === 'remove').length, 1);

    const project = createDemoProject();
    const initialFiles = androidProjectFiles(project);
    const baseline = buildBaselineSnapshot(initialFiles);

    // Mutate a screen text element so only that Screen.kt and metadata change
    const textEl = project.screens[0].elements.find((e) => e.type === 'text');
    if (!textEl) assert.fail('expected a text element on demo start screen');
    textEl.props.text = 'Geänderter Titel';
    const nextFiles = androidProjectFiles(project);
    const diffs = computeFileDiffs(nextFiles, baseline);

    const appLogic = diffs.find((d) => d.path.endsWith('AppLogic.kt'));
    const mainActivity = diffs.find((d) => d.path.endsWith('MainActivity.kt'));
    assert.equal(appLogic?.status, 'protected');
    assert.equal(mainActivity?.status, 'protected');

    const updateFiles = selectUpdateExportFiles(diffs);
    assert.ok(updateFiles.length > 0, 'expected modified screen files in update export');
    assert.equal(
      updateFiles.some((f) => f.path.endsWith('AppLogic.kt') || f.path.endsWith('MainActivity.kt')),
      false,
      'user-owned files must never be included in selective update export',
    );
  });
});

describe('plugins, binary-free Android template, and Kotlin Compose exporter', () => {
  it('keeps base Android template binary-free and injects enabled plugin Gradle deps + permissions', () => {
    const project = createDemoProject();
    const baseFiles = androidProjectFiles(project);
    assert.equal(
      baseFiles.some((f) => f.path.endsWith('.jar') || f.path.endsWith('.apk')),
      false,
      'base template must not bundle binary JAR/APK files',
    );
    assert.ok(baseFiles.some((f) => f.path === 'setup-gradle-wrapper.sh'));
    assert.ok(baseFiles.some((f) => f.path === 'setup-gradle-wrapper.bat'));

    const baseGradle = baseFiles.find((f) => f.path === 'app/build.gradle.kts')!.code;
    assert.equal(baseGradle.includes('coil-compose'), false);

    // Enable Coil + custom plugin
    const customManifest = normalizePluginManifest({
      id: 'timber',
      name: 'Timber',
      version: '5.0.1',
      gradleDependencies: ['implementation("com.jakewharton.timber:timber:5.0.1")'],
      permissions: ['android.permission.VIBRATE'],
    });
    if (!customManifest) assert.fail('expected valid customManifest');
    project.plugins.custom.push(customManifest);
    project.plugins.enabled.push('coil', 'timber');

    const withPlugins = androidProjectFiles(project);
    const nextGradle = withPlugins.find((f) => f.path === 'app/build.gradle.kts')!.code;
    const nextManifest = withPlugins.find((f) => f.path.endsWith('AndroidManifest.xml'))!.code;

    assert.ok(nextGradle.includes('io.coil-kt:coil-compose:2.7.0'));
    assert.ok(nextGradle.includes('com.jakewharton.timber:timber:5.0.1'));
    assert.ok(nextManifest.includes('android.permission.INTERNET'));
    assert.ok(nextManifest.includes('android.permission.VIBRATE'));
  });

  it('emits Stack containers (Column/Row), scrollable screens, visibleWhen, templates, Coil AsyncImage, and all new M3 widgets', () => {
    const project: Project = createEmptyProject();
    project.sharedState = [
      { id: 'sv1', name: 'user', type: 'String', initial: '"Finn"' },
      { id: 'sv2', name: 'showBanner', type: 'Boolean', initial: 'true' },
    ];
    project.plugins.enabled = ['coil'];
    project.screens[0].scrollable = true;

    const col = makeEl({
      id: 'col1',
      type: 'column',
      name: 'Liste',
      x: 16,
      y: 80,
      w: 328,
      h: 240,
      props: { ...BASE_PROPS, bg: '#F7F2FA', radius: 12, spacing: 10, padding: 12 },
    });
    const childText = makeEl({
      id: 'txt1',
      type: 'text',
      name: 'Begrüßung',
      x: 28,
      y: 96,
      w: 280,
      h: 32,
      visibleWhen: 'showBanner',
      props: { ...BASE_PROPS, text: 'Hallo ${appState.user}' },
    });
    const childList = makeEl({
      id: 'li1',
      type: 'listitem',
      name: 'Eintrag 1',
      x: 28,
      y: 140,
      w: 280,
      h: 64,
      actionId: 'open_item',
      props: { ...BASE_PROPS, text: 'Profil', subtitle: 'Einstellungen', icon: '★', trailing: '›' },
    });
    const topBar = makeEl({
      id: 'tb1',
      type: 'topbar',
      name: 'TopBar',
      x: 0,
      y: 0,
      w: 360,
      h: 56,
      props: { ...BASE_PROPS, text: 'Dashboard', icon: '☰', trailing: '⋮' },
    });
    const bottomBar = makeEl({
      id: 'bb1',
      type: 'bottombar',
      name: 'BottomBar',
      x: 0,
      y: 656,
      w: 360,
      h: 64,
      props: { ...BASE_PROPS, items: 'Start,Suche,Profil', value: 1 },
    });
    const chip = makeEl({
      id: 'ch1',
      type: 'chip',
      name: 'Filter',
      x: 16,
      y: 340,
      w: 112,
      h: 32,
      props: { ...BASE_PROPS, text: 'Aktiv', checked: true },
    });
    const radio = makeEl({
      id: 'rg1',
      type: 'radiogroup',
      name: 'Auswahl',
      x: 16,
      y: 390,
      w: 200,
      h: 96,
      props: { ...BASE_PROPS, items: 'Hell,Dunkel', value: 0 },
    });
    const badge = makeEl({
      id: 'bg1',
      type: 'badge',
      name: 'Badge',
      x: 240,
      y: 340,
      w: 64,
      h: 24,
      props: { ...BASE_PROPS, text: 'NEU' },
    });
    const iconBtn = makeEl({
      id: 'ib1',
      type: 'iconbutton',
      name: 'StarBtn',
      x: 240,
      y: 380,
      w: 44,
      h: 44,
      actionId: 'fav_click',
      props: { ...BASE_PROPS, icon: '★' },
    });
    const remoteImg = makeEl({
      id: 'img1',
      type: 'image',
      name: 'RemoteBanner',
      x: 16,
      y: 500,
      w: 160,
      h: 100,
      props: { ...BASE_PROPS, src: 'https://example.com/banner.png' },
    });
    const localImg = makeEl({
      id: 'img2',
      type: 'image',
      name: 'LocalLogo',
      x: 184,
      y: 500,
      w: 160,
      h: 100,
      props: { ...BASE_PROPS, src: 'idb://media_test1' },
    });

    project.screens[0].elements = [
      topBar,
      col,
      childText,
      childList,
      chip,
      radio,
      badge,
      iconBtn,
      remoteImg,
      localImg,
      bottomBar,
    ];
    ensureProjectBlocks(project);

    const membership = buildContainerMembership(project.screens[0]);
    assert.deepEqual(
      (membership.get('col1') ?? []).map((e) => e.id),
      ['txt1', 'li1'],
    );

    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const files = exportKotlinCompose(project, { 'idb://media_test1': tinyPngDataUrl });

    const screenKt = files.find((f) => f.path.endsWith('Screen.kt'))!.code;
    const appStateKt = files.find((f) => f.path.endsWith('AppState.kt'))!.code;

    assert.ok(appStateKt.includes('var user: String by mutableStateOf("Finn")'));
    assert.ok(screenKt.includes('verticalScroll(rememberScrollState())'));
    assert.ok(screenKt.includes('Column('));
    assert.ok(screenKt.includes('Arrangement.spacedBy((10f * s).dp)'));
    assert.ok(screenKt.includes('if (appState.showBanner)'));
    assert.ok(screenKt.includes('"Hallo ${appState.user}"'));
    assert.ok(screenKt.includes('FilterChip('));
    assert.ok(screenKt.includes('RadioButton('));
    assert.ok(screenKt.includes('NavigationBar('));
    assert.ok(screenKt.includes('FilledTonalIconButton('));
    assert.ok(screenKt.includes('AsyncImage('));
    assert.ok(screenKt.includes('https://example.com/banner.png'));
    assert.ok(screenKt.includes('painterResource(R.drawable.'));
    assert.ok(
      files.some(
        (f) => f.path.includes('drawable-nodpi/') && f.path.endsWith('.png') && Boolean(f.binaryBase64),
      ),
    );
  });
});
