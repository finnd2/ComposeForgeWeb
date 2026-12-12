/**
 * Behavioural tests for the emitter fixes in P0-B.
 *
 * Golden snapshots prove "the output did not change unexpectedly"; these tests prove the output is
 * *correct*, so a deliberate snapshot update cannot paper over a regression.
 */
import { describe, it, expect } from 'vitest';
import { exportKotlinCompose } from './kotlinExporter';
import { androidProjectFiles } from './androidTemplate';
import { lintEmittedFiles, checkReturnLabels, checkDelimiters } from './emitterLint';
import { createBlock, type Element } from './model';
import { WIDGET_DEFS, getWidgetDef } from './registry';
import { fixtureBaseProject, fixtureElement } from './__fixtures__/catalog';
import { generateDataHelpersKotlin } from './dataHelpers';

const WIDGET_TYPES = WIDGET_DEFS.map((d) => d.type);

function projectWithHost(hostType: string, blocks: ReturnType<typeof createBlock>[]) {
  const project = fixtureBaseProject();
  const host = fixtureElement(hostType, 'host', { name: 'Host', actionId: 'host_action' });
  const field = fixtureElement('textfield', 'tf', { name: 'Mail' });
  const label = fixtureElement('text', 'lbl', { name: 'Label' });
  host.blocks = [
    createBlock('widget', { id: 'auto_widget', kind: 'prefab', auto: true }),
    ...blocks,
  ];
  project.screens[0].elements = [host, field, label];
  return { project, ids: ['host', 'tf', 'lbl'] };
}

function screenCode(files: Array<{ path: string; code: string }>, screenName = 'Main'): string {
  const file = files.find((f) => f.path.endsWith(`${screenName}Screen.kt`));
  if (!file) throw new Error(`screen file not found: ${files.map((f) => f.path).join(', ')}`);
  return file.code;
}

const validateEmail = () =>
  createBlock('validate_input', {
    params: { targetEl: 'tf', rule: 'email', errorMessage: 'Bitte E-Mail prüfen.' },
  });

const toastAfter = () => createBlock('toast', { params: { message: 'weiter' } });

describe('validate_input is receiver-agnostic', () => {
  it.each(WIDGET_TYPES)('emits no hardcoded return@Button on a %s host', (hostType) => {
    const { project, ids } = projectWithHost(hostType, [validateEmail(), toastAfter()]);
    const files = exportKotlinCompose(project);
    const code = files.map((f) => f.code).join('\n');

    expect(code).not.toContain('return@Button');

    const issues = lintEmittedFiles(files, { elementIds: ids, includeWarnings: true });
    const errors = issues.filter((i) => i.severity === 'error');
    expect(errors.map((i) => `${i.file}:${i.line} ${i.rule} ${i.message}`)).toEqual([]);
  });

  it.each(WIDGET_TYPES)('produces balanced Kotlin on a %s host', (hostType) => {
    const { project } = projectWithHost(hostType, [validateEmail()]);
    const files = exportKotlinCompose(project);
    for (const file of files) {
      expect(checkDelimiters(file.path, file.code)).toEqual([]);
      expect(checkReturnLabels(file.path, file.code)).toEqual([]);
    }
  });

  it('wraps the handler exactly once and keeps later blocks inside it', () => {
    const { project } = projectWithHost('button', [validateEmail(), toastAfter()]);
    const code = screenCode(exportKotlinCompose(project));

    expect(code.match(/\brun \{/g)?.length).toBe(1);
    const runIndex = code.indexOf('run {');
    const guardIndex = code.indexOf('return@run');
    // The validation toast appears before the guard; the *following* block's toast comes after it,
    // i.e. later blocks still execute when validation passes.
    const toastIndices = [...code.matchAll(/Toast\.makeText\(/g)].map((m) => m.index ?? -1);
    expect(runIndex).toBeGreaterThan(-1);
    expect(guardIndex).toBeGreaterThan(runIndex);
    expect(toastIndices).toHaveLength(2);
    expect(toastIndices[1]).toBeGreaterThan(guardIndex);
  });

  it('does not wrap handlers when no block needs an early exit', () => {
    const { project } = projectWithHost('button', [toastAfter()]);
    const code = screenCode(exportKotlinCompose(project));
    expect(code).not.toContain('return@run');
    expect(code).not.toMatch(/\brun \{/);
  });

  it.each([
    ['required', '.isBlank()'],
    ['email', '.contains("@")'],
    ['min6', '.trim().length < 6'],
    ['number', '.toDoubleOrNull() == null'],
  ])('maps rule %s to the expected guard', (rule, expected) => {
    const block = createBlock('validate_input', {
      params: { targetEl: 'tf', rule, errorMessage: 'Fehler' },
    });
    const { project } = projectWithHost('button', [block]);
    const code = screenCode(exportKotlinCompose(project));
    expect(code).toContain(expected);
    expect(code).toContain('input_tf');
  });

  it('emits nothing when the target element does not exist', () => {
    const block = createBlock('validate_input', {
      params: { targetEl: 'ghost', rule: 'required', errorMessage: 'x' },
    });
    const { project } = projectWithHost('button', [block]);
    const code = screenCode(exportKotlinCompose(project));
    expect(code).not.toContain('return@run');
    expect(code).not.toContain('valCtx_');
  });
});

describe('http_get extracts JSON fields and handles failures', () => {
  function httpProject(params: Record<string, string>) {
    const block = createBlock('http_get', {
      params: {
        url: 'https://api.example.com/x',
        targetState: 'title',
        jsonField: '',
        fallback: 'offline',
        errorState: '',
        timeoutSeconds: '8',
        ...params,
      },
    });
    return projectWithHost('button', [block]);
  }

  it('uses the platform-only helpers instead of a bare readText', () => {
    const { project } = httpProject({ jsonField: 'data.tip' });
    const files = exportKotlinCompose(project);
    const code = screenCode(files);

    expect(code).toContain('cfHttpGet(');
    expect(code).toContain('cfJsonField(cfHttpText(body), "data.tip")');
    expect(code).not.toContain('readText()');
    expect(files.some((f) => f.path.endsWith('DataHelpers.kt'))).toBe(true);
  });

  it('emits DataHelpers.kt only for projects that need it', () => {
    const { project } = httpProject({});
    expect(exportKotlinCompose(project).some((f) => f.path.endsWith('DataHelpers.kt'))).toBe(true);

    const plain = projectWithHost('button', [toastAfter()]).project;
    expect(exportKotlinCompose(plain).some((f) => f.path.endsWith('DataHelpers.kt'))).toBe(false);
  });

  it('sets the error flag on failure and clears it on success', () => {
    const { project } = httpProject({ errorState: 'isOn' });
    const code = screenCode(exportKotlinCompose(project));
    expect(code).toContain('appState.isOn = false');
    expect(code).toContain('appState.isOn = true');
    expect(code).toContain('onFailure = {');
  });

  it('omits the error flag when no error state is configured', () => {
    const { project } = httpProject({ errorState: '' });
    const code = screenCode(exportKotlinCompose(project));
    expect(code).not.toContain('appState.isOn');
    expect(code).toContain('onFailure = {');
  });

  it.each([
    [1, 'cfHttpGet("https://api.example.com/x", 1)'],
    [8, 'cfHttpGet("https://api.example.com/x", 8)'],
    [0, 'cfHttpGet("https://api.example.com/x", 1)'],
    [999, 'cfHttpGet("https://api.example.com/x", 60)'],
    [Number.NaN, 'cfHttpGet("https://api.example.com/x", 8)'],
  ])('clamps timeout %s into a safe range', (raw, expected) => {
    const { project } = httpProject({ timeoutSeconds: String(raw) });
    expect(screenCode(exportKotlinCompose(project))).toContain(expected);
  });

  it('coerces the loaded value to the declared state type', () => {
    const intProject = httpProject({ targetState: 'counter', jsonField: 'n' }).project;
    const intCode = screenCode(exportKotlinCompose(intProject));
    expect(intCode).toContain('toIntOrNull()');

    const boolProject = httpProject({ targetState: 'isOn', jsonField: 'ok' }).project;
    const boolCode = screenCode(exportKotlinCompose(boolProject));
    expect(boolCode).toContain('equals("true", ignoreCase = true)');

    const strProject = httpProject({ targetState: 'title' }).project;
    expect(screenCode(exportKotlinCompose(strProject))).not.toContain('toIntOrNull()');
  });

  it('drops the block when essential parameters are missing', () => {
    const noUrl = httpProject({ url: '   ' });
    const noUrlFiles = exportKotlinCompose(noUrl.project);
    expect(screenCode(noUrlFiles)).not.toContain('cfHttpGet');
    expect(noUrlFiles.some((f) => f.path.endsWith('DataHelpers.kt'))).toBe(false);

    const noTarget = httpProject({ targetState: '' });
    const noTargetFiles = exportKotlinCompose(noTarget.project);
    expect(screenCode(noTargetFiles)).not.toContain('cfHttpGet');
    expect(noTargetFiles.some((f) => f.path.endsWith('DataHelpers.kt'))).toBe(false);
    // Regression: an empty state name used to emit `appState.value = …` via kIdent('').
    expect(screenCode(noTargetFiles)).not.toContain('appState.value');
  });

  it('never writes to a placeholder state for unfilled state blocks', () => {
    for (const type of ['set_state', 'mutate_state']) {
      const block = createBlock(type, { params: { name: '', value: '"x"' } });
      const { project } = projectWithHost('button', [block]);
      const code = screenCode(exportKotlinCompose(project));
      expect(code, `${type} must not emit appState.value`).not.toContain('appState.value');
    }
  });

  it('emits helper Kotlin that is structurally valid and dependency-free', () => {
    const kt = generateDataHelpersKotlin('com.example.demo');
    expect(checkDelimiters('DataHelpers.kt', kt)).toEqual([]);
    expect(checkReturnLabels('DataHelpers.kt', kt)).toEqual([]);
    expect(kt).toContain('package com.example.demo');
    // No third-party imports: HttpURLConnection and org.json ship with Android.
    expect(kt).not.toMatch(/^import (?!android|java|kotlinx)/m);
    expect(kt).toContain('java.net.HttpURLConnection');
    expect(kt).toContain('org.json.JSONObject');
    expect(kt).not.toContain('coil');
    expect(kt).not.toContain('retrofit');
  });
});

describe('helper emission stays opt-in and scoped', () => {
  it('does not emit MotionHelpers.kt for a project without animation', () => {
    const { project } = projectWithHost('button', []);
    const files = exportKotlinCompose(project);
    const hasMotion = files.some((f) => f.path.endsWith('MotionHelpers.kt'));
    // The fixture elements get default motion (preset 'none'), so no helper file is needed.
    const animated = project.screens[0].elements.some(
      (el: Element) => el.animations?.enter.preset !== 'none',
    );
    expect(hasMotion).toBe(animated);
  });

  it('keeps every widget rendering in the catalog project lint-clean', () => {
    const { project, ids } = (() => {
      const p = fixtureBaseProject();
      const elements = WIDGET_TYPES.map((type, index) =>
        fixtureElement(type, `w_${type}`, {
          name: getWidgetDef(type).label,
          x: 8 + (index % 3) * 40,
          y: 8 + Math.floor(index / 3) * 300,
        }),
      );
      p.screens[0].elements = elements;
      return { project: p, ids: elements.map((e) => e.id) };
    })();

    const files = exportKotlinCompose(project);
    const issues = lintEmittedFiles(files, { elementIds: ids, includeWarnings: true }).filter(
      (i) => i.severity === 'error',
    );
    expect(issues.map((i) => `${i.file}:${i.line} ${i.rule} ${i.message}`)).toEqual([]);
  });

  it('forwards stringRegistry and earlyExitIds into stack container children', () => {
    const project = fixtureBaseProject();
    const col = fixtureElement('column', 'col_1', { name: 'Spalte', x: 10, y: 10, w: 300, h: 300 });
    const field = fixtureElement('textfield', 'tf_1', { name: 'Eingabe', x: 20, y: 20, w: 200, h: 48 });
    const btn = fixtureElement('button', 'btn_1', { name: 'Senden', x: 20, y: 80, w: 200, h: 48 }, { text: 'Absenden' });
    btn.blocks = [
      createBlock('widget', { id: 'auto_widget', kind: 'prefab', auto: true }),
      createBlock('validate_input', { params: { targetEl: 'tf_1', rule: 'required', errorMessage: 'Fehlt' } }),
    ];
    project.screens[0].elements = [col, field, btn];

    const files = androidProjectFiles(project, {});
    const stringsXml = files.find((f) => f.path.endsWith('res/values/strings.xml'))?.code ?? '';
    expect(stringsXml).toContain('Absenden');
    const declaredStrings = [...stringsXml.matchAll(/<string name="([^"]+)"/g)].map((m) => m[1]);
    const issues = lintEmittedFiles(files, {
      elementIds: ['col_1', 'tf_1', 'btn_1'],
      declaredStrings,
    });
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('imports stringResource for show_snackbar even when message is interpolated', () => {
    const block = createBlock('show_snackbar', { params: { message: '${appState.title}' } });
    const { project } = projectWithHost('button', [block]);
    const code = screenCode(exportKotlinCompose(project));
    expect(code).toContain('import androidx.compose.ui.res.stringResource');
  });

  it('sanitizes hyphenated element IDs in visibility toggle blocks', () => {
    const project = fixtureBaseProject();
    const target = fixtureElement('lazy-list', 'w_lazy-list', { name: 'Liste' });
    const btn = fixtureElement('button', 'btn_toggle', { name: 'Toggle' });
    btn.blocks = [
      createBlock('widget', { id: 'auto_widget', kind: 'prefab', auto: true }),
      createBlock('toggle', { params: { targetEl: 'w_lazy-list' } }),
    ];
    project.screens[0].elements = [target, btn];

    const files = exportKotlinCompose(project);
    const code = screenCode(files);
    expect(code).toContain('visible_w_lazy_list = !visible_w_lazy_list');
    expect(code).not.toContain('visible_w_lazy-list');
    const issues = lintEmittedFiles(files, { elementIds: ['w_lazy-list', 'btn_toggle'] });
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('adds INTERNET permission to AndroidManifest.xml when http_get is used', () => {
    const block = createBlock('http_get', {
      params: { url: 'https://api.example.com/status', targetState: 'title', fallback: 'offline' },
    });
    const { project } = projectWithHost('button', [block]);
    const files = androidProjectFiles(project, {});
    const manifest = files.find((f) => f.path.endsWith('AndroidManifest.xml'))?.code ?? '';
    expect(manifest).toContain('android.permission.INTERNET');
  });
});
