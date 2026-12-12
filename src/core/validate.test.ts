import { describe, it, expect } from 'vitest';
import { validateProject, validationErrors, formatValidationIssues } from './validate';
import { createDemoProject } from './demo';
import { APP_TEMPLATES } from './templates';
import { createBlock, createEmptyProject, type Project } from './model';
import { isValidVisibleWhen } from './previewRuntime';

const codes = (project: Project) => validateProject(project).map((i) => i.code);

describe('validator: clean projects stay clean', () => {
  it('accepts the demo project', () => {
    expect(codes(createDemoProject())).toEqual([]);
  });

  it.each(APP_TEMPLATES.map((t) => [t.id, t] as const))('accepts template %s', (_id, tpl) => {
    const issues = validateProject(tpl.create());
    expect(issues.map((i) => `${i.code}: ${i.message}`)).toEqual([]);
  });

  it('accepts a fresh empty project', () => {
    expect(codes(createEmptyProject())).toEqual([]);
  });
});

describe('validator: identity', () => {
  it('detects duplicate element ids', () => {
    const project = createEmptyProject();
    const el = {
      id: 'dup',
      type: 'text',
      name: 'A',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      actionId: '',
      props: {},
      scaleMode: 'inherit' as const,
      blocks: [],
    };
    project.screens[0].elements = [
      { ...el, props: {} } as never,
      { ...el, name: 'B', props: {} } as never,
    ];
    const issues = validateProject(project);
    expect(issues.some((i) => i.code === 'duplicate-id')).toBe(true);
    expect(issues.find((i) => i.code === 'duplicate-id')?.severity).toBe('error');
  });

  it('detects duplicate state names and invalid initials', () => {
    const project = createEmptyProject();
    project.sharedState = [
      { id: 's1', name: 'count', type: 'Int', initial: '1' },
      { id: 's2', name: 'count', type: 'Int', initial: '2' },
      { id: 's3', name: 'broken', type: 'Int', initial: 'abc' },
      { id: 's4', name: 'flag', type: 'Boolean', initial: 'maybe' },
      { id: 's5', name: 'ratio', type: 'Float', initial: '1.5f' },
      { id: 's6', name: '', type: 'String', initial: '""' },
    ];
    const result = validateProject(project);
    expect(result.filter((i) => i.code === 'duplicate-state-name')).toHaveLength(1);
    expect(result.some((i) => i.message.includes('"broken"'))).toBe(true);
    expect(result.some((i) => i.message.includes('"flag"'))).toBe(true);
    expect(result.some((i) => i.code === 'empty-state-name')).toBe(true);
    // valid float initial does not raise
    expect(result.some((i) => i.message.includes('"ratio"'))).toBe(false);
  });
});

describe('validator: project level', () => {
  it('rejects a missing start screen', () => {
    const project = createEmptyProject();
    project.startScreen = 'nope';
    expect(codes(project)).toContain('start-screen-missing');
  });

  it('rejects an invalid package name', () => {
    const project = createEmptyProject();
    project.packageName = 'Not A Package';
    expect(codes(project)).toContain('invalid-package-name');

    project.packageName = 'singleword';
    expect(codes(project)).toContain('invalid-package-name');

    project.packageName = 'com.example.ok';
    expect(codes(project)).not.toContain('invalid-package-name');
  });
});

describe('validator: blocks and connections', () => {
  function projectWithBlock(blockFactory: () => ReturnType<typeof createBlock>): Project {
    const project = createEmptyProject();
    const host = {
      id: 'host',
      type: 'button',
      name: 'Host',
      x: 10,
      y: 10,
      w: 100,
      h: 40,
      actionId: '',
      props: {},
      scaleMode: 'inherit' as const,
      blocks: [createBlock('widget', { id: 'auto_widget', auto: true }), blockFactory()],
    };
    project.screens[0].elements = [host as never];
    return project;
  }

  it('flags a block whose element target is gone', () => {
    const project = projectWithBlock(() =>
      createBlock('toggle', { params: { targetEl: 'deleted_element' } }),
    );
    const issues = validateProject(project);
    expect(issues.some((i) => i.code === 'block-target-missing')).toBe(true);
  });

  it('accepts a block whose target exists', () => {
    const project = projectWithBlock(() =>
      createBlock('toggle', { params: { targetEl: 'host' } }),
    );
    expect(codes(project)).not.toContain('block-target-missing');
  });

  it('warns (not errors) on an undeclared state target', () => {
    const project = projectWithBlock(() =>
      createBlock('set_state', { params: { name: 'ghost', value: '"x"' } }),
    );
    const issue = validateProject(project).find((i) => i.code === 'block-unknown-state');
    expect(issue?.severity).toBe('warning');
  });

  it('flags an unknown block type', () => {
    const project = projectWithBlock(() => createBlock('does_not_exist', {}));
    expect(codes(project)).toContain('block-unknown-type');
  });

  it('ignores disabled blocks', () => {
    const block = createBlock('toggle', { params: { targetEl: 'gone' } });
    block.enabled = false;
    const project = projectWithBlock(() => block);
    expect(codes(project)).not.toContain('block-target-missing');
  });

  it('flags dangling and target-less connections', () => {
    const project = createEmptyProject();
    project.connections = [
      { id: 'c1', from: 'ghost', action: 'toggle', targetEl: 'x' },
      { id: 'c2', from: 'nothing', action: 'navigate', targetScreen: 'missing' },
    ];
    const issues = validateProject(project);
    expect(issues.filter((i) => i.code === 'dangling-connection')).toHaveLength(2);
    expect(issues.filter((i) => i.severity === 'error').length).toBeGreaterThanOrEqual(2);
  });

  it('accepts a valid navigation connection', () => {
    const project = createEmptyProject();
    project.screens.push({
      id: 'scr_b',
      name: 'B',
      bg: '#fff',
      elements: [],
      statusBarsPadding: null,
      scrollable: false,
    });
    project.connections = [
      { id: 'c1', from: 'host', action: 'navigate', targetScreen: 'scr_b' },
    ];
    project.screens[0].elements = [
      {
        id: 'host',
        type: 'button',
        name: 'Host',
        x: 10,
        y: 10,
        w: 100,
        h: 40,
        actionId: '',
        props: {},
        scaleMode: 'inherit',
        blocks: [],
      } as never,
    ];
    const issues = validateProject(project);
    expect(issues.filter((i) => i.code.startsWith('connection'))).toEqual([]);
  });
});

describe('validator: visibility expressions and geometry', () => {
  it('flags an unparseable visibility condition', () => {
    const project = createEmptyProject();
    project.screens[0].elements = [
      {
        id: 'e1',
        type: 'text',
        name: 'T',
        x: 10,
        y: 10,
        w: 50,
        h: 20,
        actionId: '',
        props: {},
        scaleMode: 'inherit',
        blocks: [],
        visibleWhen: 'status ==',
      } as never,
    ];
    expect(codes(project)).toContain('invalid-visible-when');
  });

  it('warns when an element sits outside the device', () => {
    const project = createEmptyProject();
    project.screens[0].elements = [
      {
        id: 'e1',
        type: 'text',
        name: 'Offscreen',
        x: 5000,
        y: 10,
        w: 50,
        h: 20,
        actionId: '',
        props: {},
        scaleMode: 'inherit',
        blocks: [],
      } as never,
    ];
    const issue = validateProject(project).find((i) => i.code === 'element-out-of-bounds');
    expect(issue?.severity).toBe('warning');
    expect(issue?.elementId).toBe('e1');
  });
});

describe('visibility expression grammar', () => {
  it.each([
    '',
    'isOn',
    '!isOn',
    'isOn == true',
    'isOn == false',
    'count > 3',
    'count >= 3 && isOn',
    'status == "aktiv"',
    'a == "x" || b == "y"',
    '(count > 1) && isOn',
  ])('accepts %s', (expr) => {
    expect(isValidVisibleWhen(expr)).toBe(true);
  });

  it.each([
    'count ==',
    '== count',
    'status == "unclosed',
    '(count > 1',
    'count > 1)',
    'a && &&b',
  ])('rejects %s', (expr) => {
    expect(isValidVisibleWhen(expr)).toBe(false);
  });
});

describe('reporting', () => {
  it('splits errors from warnings and formats bounded output', () => {
    const project = createEmptyProject();
    project.packageName = 'bad';
    const issues = validateProject(project);
    expect(validationErrors(issues)).toHaveLength(1);
    expect(formatValidationIssues(issues)).toContain('invalid-package-name');

    const many = Array.from({ length: 20 }, () => issues[0]);
    expect(formatValidationIssues(many, 5).split('\n')).toHaveLength(6);
    expect(formatValidationIssues([])).toBe('');
  });
});
