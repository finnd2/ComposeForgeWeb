import { describe, it, expect } from 'vitest';
import {
  checkDelimiters,
  checkDuplicateDeclarations,
  checkEmptyHandlers,
  checkGeneratedSymbols,
  checkReturnLabels,
  formatLintIssues,
  lintEmittedFiles,
} from './emitterLint';

describe('emitterLint: delimiter balance', () => {
  it('ignores braces and quotes inside strings, templates and comments', () => {
    const code = [
      'package com.example',
      '// a stray { in a comment',
      '/* block comment with } */',
      'val a = "${x}"',
      'val b = "}"',
      'val c = """',
      'unclosed { raw',
      '"""',
      'fun f() {',
      '    Text("hi")',
      '}',
    ].join('\n');
    expect(checkDelimiters('A.kt', code)).toEqual([]);
  });

  it('reports unclosed and unexpected delimiters with line numbers', () => {
    const issues = checkDelimiters('B.kt', 'fun f() {\n    Text("x")\n');
    expect(issues).toHaveLength(1);
    expect(issues[0].rule).toBe('unbalanced-delimiter');
    expect(issues[0].line).toBe(1);
    expect(issues[0].message).toContain("Unclosed '{'");

    const extra = checkDelimiters('C.kt', 'fun f() {\n}\n}\n');
    expect(extra.some((i) => i.message.includes("Unexpected '}'"))).toBe(true);
  });
});

describe('emitterLint: return labels', () => {
  it('accepts return@run and a return to a real enclosing lambda', () => {
    const ok = [
      'onClick = { run {',
      '    if (bad) return@run',
      '} }',
      'OutlinedButton(onClick = {',
      '    if (x) return@OutlinedButton',
      '})',
    ].join('\n');
    expect(checkReturnLabels('Ok.kt', ok)).toEqual([]);
  });

  it('flags the historical return@Button inside Modifier.clickable', () => {
    const bad = [
      'Box(',
      '    modifier = Modifier.clickable {',
      '        if (blank) return@Button',
      '    },',
      ')',
    ].join('\n');
    const issues = checkReturnLabels('Bad.kt', bad);
    expect(issues).toHaveLength(1);
    expect(issues[0].rule).toBe('return-label');
    expect(issues[0].severity).toBe('error');
    expect(issues[0].message).toContain('return@Button');
  });
});

describe('emitterLint: generated symbols', () => {
  it('accepts a symbol that is declared and flags one that is not', () => {
    const good = [
      'var visible_a1 by remember { mutableStateOf(true) }',
      'onClick = { visible_a1 = !visible_a1 }',
    ].join('\n');
    expect(checkGeneratedSymbols('Good.kt', good, ['a1'])).toEqual([]);

    const bad = 'onClick = { visible_ghost = !visible_ghost }';
    const issues = checkGeneratedSymbols('Bad.kt', bad, ['ghost']);
    expect(issues).toHaveLength(1);
    expect(issues[0].rule).toBe('unknown-symbol');
    expect(issues[0].message).toContain('visible_ghost');
  });

  it('does not treat a longer identifier as a match', () => {
    const code = 'onClick = { visible_a1_extra = true }';
    expect(checkGeneratedSymbols('Partial.kt', code, ['a1'])).toEqual([]);
  });
});

describe('emitterLint: duplicates and empty handlers', () => {
  it('flags a state variable emitted twice', () => {
    const code = [
      'var input_x by remember { mutableStateOf("") }',
      'var input_x by remember { mutableStateOf("") }',
    ].join('\n');
    const issues = checkDuplicateDeclarations('Dup.kt', code);
    expect(issues).toHaveLength(1);
    expect(issues[0].rule).toBe('duplicate-declaration');
  });

  it('warns (not errors) on empty event handlers', () => {
    const issues = checkEmptyHandlers('Empty.kt', 'Button(onClick = { })');
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe('warning');
  });
});

describe('emitterLint: file selection and reporting', () => {
  it('skips binary assets and non-Kotlin files', () => {
    const issues = lintEmittedFiles([
      { path: 'app/src/main/res/drawable-nodpi/x.png', code: '', binaryBase64: 'AAAA' },
      { path: 'settings.gradle.kts', code: 'pluginManagement { }' },
      { path: 'build.gradle.kts', code: 'plugins { }' },
    ]);
    // .kts files are checked but balanced, so nothing should be reported.
    expect(issues).toEqual([]);
  });

  it('formats a bounded report', () => {
    const issues = Array.from({ length: 25 }, (_, i) => ({
      file: 'F.kt',
      line: i + 1,
      rule: 'unknown-symbol' as const,
      severity: 'error' as const,
      message: `problem ${i}`,
    }));
    const report = formatLintIssues(issues, 10);
    expect(report.split('\n')).toHaveLength(11);
    expect(report).toContain('and 15 more');
  });
});
