import { describe, it, expect } from 'vitest';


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
    expect(parseStateLiteral('String', '"Hallo Welt"')).toBe('Hallo Welt');
    expect(parseStateLiteral('Boolean', 'true')).toBe(true);
    expect(parseStateLiteral('Boolean', 'false')).toBe(false);
    expect(parseStateLiteral('Int', '42')).toBe(42);
    expect(parseStateLiteral('Float', '3.5f')).toBe(3.5);
  });

  it('evaluates conditional visibility expressions and compiles to Kotlin', () => {
    const state = createInitialSharedStateMap([
      { id: 's1', name: 'status', type: 'String', initial: '"aktiv"' },
      { id: 's2', name: 'count', type: 'Int', initial: '5' },
      { id: 's3', name: 'isHidden', type: 'Boolean', initial: 'false' },
    ]);

    expect(evaluateVisibilityCondition('status == "aktiv"', state)).toBe(true);
    expect(evaluateVisibilityCondition('status == "bereit"', state)).toBe(false);
    expect(evaluateVisibilityCondition('!isHidden && count >= 5', state)).toBe(true);
    expect(evaluateVisibilityCondition('isHidden || count < 2', state)).toBe(false);

    expect(compileConditionToKotlin('status == "status" && !isHidden', ['status', 'isHidden'])).toBe('appState.status == "status" && !appState.isHidden');
  });

  it('interpolates ${appState.<name>} and evaluates set_state assignments', () => {
    const state = { status: 'bereit', count: 2, active: false };
    expect(interpolateAppStateText('Status: ${appState.status} (#${count})', state)).toBe('Status: bereit (#2)');
    expect(evaluateStateAssignment('Int', 'count + 3', state)).toBe(5);
    expect(evaluateStateAssignment('Boolean', '!active', state)).toBe(true);
    expect(evaluateStateAssignment('String', '"fertig"', state)).toBe('fertig');
  });
});

describe('exportDiff & user-owned file protection', () => {
  it('computes line diffs and excludes AppLogic.kt / MainActivity.kt from Update-Only Re-Export', () => {
    const diffLines = computeLineDiff('a\nb\nc', 'a\nb2\nc\nd');
    expect(diffLines.filter((l) => l.kind === 'add').length).toBe(2);
    expect(diffLines.filter((l) => l.kind === 'remove').length).toBe(1);

    const project = createDemoProject();
    const initialFiles = androidProjectFiles(project);
    const baseline = buildBaselineSnapshot(initialFiles);

    // Mutate a screen text element so only that Screen.kt and metadata change
    const textEl = project.screens[0].elements.find((e) => e.type === 'text');
    if (!textEl) expect.fail('expected a text element on demo start screen');
    textEl.props.text = 'Geänderter Titel';
    const nextFiles = androidProjectFiles(project);
    const diffs = computeFileDiffs(nextFiles, baseline);

    const appLogic = diffs.find((d) => d.path.endsWith('AppLogic.kt'));
    const mainActivity = diffs.find((d) => d.path.endsWith('MainActivity.kt'));
    expect(appLogic?.status).toBe('protected');
    expect(mainActivity?.status).toBe('protected');

    const updateFiles = selectUpdateExportFiles(diffs);
    expect(updateFiles.length > 0).toBeTruthy();
    expect(updateFiles.some((f) => f.path.endsWith('AppLogic.kt') || f.path.endsWith('MainActivity.kt'))).toBe(false);
  });
});

describe('plugins, binary-free Android template, and Kotlin Compose exporter', () => {
  it('keeps base Android template binary-free and injects enabled plugin Gradle deps + permissions', () => {
    const project = createDemoProject();
    const baseFiles = androidProjectFiles(project);
    expect(baseFiles.some((f) => f.path.endsWith('.jar') || f.path.endsWith('.apk'))).toBe(false);
    expect(baseFiles.some((f) => f.path === 'setup-gradle-wrapper.sh')).toBeTruthy();
    expect(baseFiles.some((f) => f.path === 'setup-gradle-wrapper.bat')).toBeTruthy();

    const baseGradle = baseFiles.find((f) => f.path === 'app/build.gradle.kts')!.code;
    expect(baseGradle.includes('coil-compose')).toBe(false);

    // Enable Coil + custom plugin
    const customManifest = normalizePluginManifest({
      id: 'timber',
      name: 'Timber',
      version: '5.0.1',
      gradleDependencies: ['implementation("com.jakewharton.timber:timber:5.0.1")'],
      permissions: ['android.permission.VIBRATE'],
    });
    if (!customManifest) expect.fail('expected valid customManifest');
    project.plugins.custom.push(customManifest);
    project.plugins.enabled.push('coil', 'timber');

    const withPlugins = androidProjectFiles(project);
    const nextGradle = withPlugins.find((f) => f.path === 'app/build.gradle.kts')!.code;
    const nextManifest = withPlugins.find((f) => f.path.endsWith('AndroidManifest.xml'))!.code;

    expect(nextGradle.includes('io.coil-kt:coil-compose:2.7.0')).toBeTruthy();
    expect(nextGradle.includes('com.jakewharton.timber:timber:5.0.1')).toBeTruthy();
    expect(nextManifest.includes('android.permission.INTERNET')).toBeTruthy();
    expect(nextManifest.includes('android.permission.VIBRATE')).toBeTruthy();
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
    expect((membership.get('col1') ?? []).map((e) => e.id)).toEqual(['txt1', 'li1']);

    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const files = exportKotlinCompose(project, { 'idb://media_test1': tinyPngDataUrl });

    const screenKt = files.find((f) => f.path.endsWith('Screen.kt'))!.code;
    const appStateKt = files.find((f) => f.path.endsWith('AppState.kt'))!.code;

    expect(appStateKt.includes('var user: String by mutableStateOf("Finn")')).toBeTruthy();
    expect(screenKt.includes('verticalScroll(rememberScrollState())')).toBeTruthy();
    expect(screenKt.includes('Column(')).toBeTruthy();
    expect(screenKt.includes('Arrangement.spacedBy((10f * s).dp)')).toBeTruthy();
    expect(screenKt.includes('if (appState.showBanner)')).toBeTruthy();
    expect(screenKt.includes('"Hallo ${appState.user}"')).toBeTruthy();
    expect(screenKt.includes('FilterChip(')).toBeTruthy();
    expect(screenKt.includes('RadioButton(')).toBeTruthy();
    expect(screenKt.includes('NavigationBar(')).toBeTruthy();
    expect(screenKt.includes('FilledTonalIconButton(')).toBeTruthy();
    expect(screenKt.includes('AsyncImage(')).toBeTruthy();
    expect(screenKt.includes('https://example.com/banner.png')).toBeTruthy();
    expect(screenKt.includes('painterResource(R.drawable.')).toBeTruthy();
    expect(files.some(
        (f) => f.path.includes('drawable-nodpi/') && f.path.endsWith('.png') && Boolean(f.binaryBase64),
      )).toBeTruthy();
  });
});

describe('ComposeForge 2.0: Theme Studio, Motion Engine, Templates & Logic Blocks', async () => {
  const { THEME_PRESETS, applyThemeToProject, generateAppThemeKotlin } = await import('./theme');
  const {
    computeStaggeredDelays,
    createDefaultMotion,
    evaluateEasing,
    evaluateElementMotionAtTime,
    generateMotionHelpersKotlin,
    getScreenTimelineDuration,
  } = await import('./motion');
  const { APP_TEMPLATES, SCREEN_SNIPPET_META } = await import('./templates');
  const { applyStateMutation, evaluateInputValidation } = await import('./previewRuntime');

  it('evaluates easings, motion timelines, stagger ordering, and emits MotionHelpers.kt', () => {
    expect(evaluateEasing('easeOut', 0)).toBe(0);
    expect(evaluateEasing('easeOut', 1)).toBe(1);
    expect(evaluateEasing('easeOut', 0.5) > 0.5).toBeTruthy();

    const motion = createDefaultMotion();
    motion.enter = {
      preset: 'slideUp',
      delayMs: 100,
      durationMs: 400,
      easing: 'easeOut',
      distanceDp: 32,
    };

    const before = evaluateElementMotionAtTime(motion, 50);
    expect(before.opacity).toBe(0);
    expect(before.translateY).toBe(32);

    const mid = evaluateElementMotionAtTime(motion, 300);
    expect(mid.opacity > 0.5 && mid.translateY < 16).toBeTruthy();

    const done = evaluateElementMotionAtTime(motion, 600);
    expect(done.opacity).toBe(1);
    expect(done.translateY).toBe(0);

    const els = [
      makeEl({ id: 'b', type: 'card', name: 'Unten', x: 16, y: 200, animations: motion }),
      makeEl({ id: 'a', type: 'text', name: 'Oben', x: 16, y: 40, animations: motion }),
    ];
    const staggered = computeStaggeredDelays(els, 80, 0);
    expect(staggered).toEqual([
      { id: 'a', delayMs: 0 },
      { id: 'b', delayMs: 80 },
    ]);
    expect(getScreenTimelineDuration(els) >= 500).toBeTruthy();

    const helpersKt = generateMotionHelpersKotlin('com.example.demo');
    expect(helpersKt.includes('fun Modifier.cfEnterMotion')).toBeTruthy();
    expect(helpersKt.includes('fun Modifier.cfTapMotion')).toBeTruthy();
    expect(helpersKt.includes('fun Modifier.cfLoopMotion')).toBeTruthy();
  });

  it('applies Material 3 themes across all screens and generates AppTheme.kt', () => {
    const project = createDemoProject();
    const darkTheme = THEME_PRESETS.find((t) => t.id === 'midnight_slate')!.theme;
    applyThemeToProject(project, darkTheme, true);

    expect(project.theme.presetId).toBe('midnight_slate');
    expect(project.screens[0].bg).toBe(darkTheme.background);

    const themeKt = generateAppThemeKotlin('com.example.demo', darkTheme);
    expect(themeKt.includes('darkColorScheme(')).toBeTruthy();
    expect(themeKt.includes('fun AppTheme(')).toBeTruthy();
  });

  it('evaluates state mutations and input validation accurately', () => {
    expect(applyStateMutation(3, 'Int', 'increment', '2')).toBe(5);
    expect(applyStateMutation(3, 'Int', 'decrement', '1')).toBe(2);
    expect(applyStateMutation(false, 'Boolean', 'toggle')).toBe(true);
    expect(applyStateMutation('abc', 'String', 'clear')).toBe('');

    expect(evaluateInputValidation('', 'required').valid).toBe(false);
    expect(evaluateInputValidation('hello', 'required').valid).toBe(true);
    expect(evaluateInputValidation('invalid', 'email').valid).toBe(false);
    expect(evaluateInputValidation('user@example.com', 'email').valid).toBe(true);
    expect(evaluateInputValidation('12345', 'min6').valid).toBe(false);
    expect(evaluateInputValidation('123456', 'min6').valid).toBe(true);
    expect(evaluateInputValidation('42.5', 'number').valid).toBe(true);
    expect(evaluateInputValidation('abc', 'number').valid).toBe(false);
  });

  it('exports all 4 App Templates with AppTheme.kt, MotionHelpers.kt, persisted AppState, and NavHost transitions', () => {
    expect(APP_TEMPLATES.length).toBe(4);
    expect(SCREEN_SNIPPET_META.length).toBe(5);

    for (const tpl of APP_TEMPLATES) {
      const proj = tpl.create();
      const files = exportKotlinCompose(proj);
      expect(files.some((f) => f.path.endsWith('AppTheme.kt'))).toBeTruthy();
      expect(files.some((f) => f.path.endsWith('MotionHelpers.kt'))).toBeTruthy();
      const genApp = files.find((f) => f.code.includes('fun GeneratedApp('))!.code;
      expect(genApp.includes('AppTheme {')).toBeTruthy();
      expect(genApp.includes('enterTransition =')).toBeTruthy();
    }

    // PulseFit specifically uses persisted sharedState + AlertDialog + Snackbar + Gradient Card
    const pulseFit = APP_TEMPLATES.find((t) => t.id === 'pulsefit')!.create();
    const pfFiles = exportKotlinCompose(pulseFit);
    const appStateKt = pfFiles.find((f) => f.path.endsWith('AppState.kt'))!.code;
    expect(appStateKt.includes('SharedPreferences')).toBeTruthy();
    const screenCode = pfFiles
      .filter((f) => f.path.endsWith('Screen.kt'))
      .map((f) => f.code)
      .join('\n');
    expect(screenCode.includes('Brush.linearGradient')).toBeTruthy();
    expect(screenCode.includes('AlertDialog(')).toBeTruthy();
    expect(screenCode.includes('Snackbar(')).toBeTruthy();
    expect(screenCode.includes('.cfEnterMotion(')).toBeTruthy();
  });
});

