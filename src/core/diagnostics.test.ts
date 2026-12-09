import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildReport,
  clearDiagnostics,
  getActions,
  getErrors,
  recordAction,
  recordError,
} from './diagnostics';

beforeEach(() => {
  clearDiagnostics();
});

describe('diagnostics ring buffers', () => {
  it('records errors with timestamps and context', () => {
    recordError({ kind: 'persistence', message: 'Speicher voll', context: { reason: 'quota' } });
    const errors = getErrors();
    expect(errors).toHaveLength(1);
    expect(errors[0].kind).toBe('persistence');
    expect(errors[0].message).toBe('Speicher voll');
    expect(errors[0].context).toEqual({ reason: 'quota' });
    expect(typeof errors[0].at).toBe('number');
  });

  it('caps the buffer at 50 entries, keeping the newest', () => {
    for (let i = 0; i < 60; i += 1) {
      recordError({ kind: 'error', message: `Fehler ${i}` });
    }
    const errors = getErrors();
    expect(errors).toHaveLength(50);
    expect(errors[errors.length - 1].message).toBe('Fehler 59');
    expect(errors[0].message).toBe('Fehler 10');
  });

  it('caps the action trail at 50 entries', () => {
    for (let i = 0; i < 55; i += 1) recordAction(`Aktion ${i}`);
    expect(getActions()).toHaveLength(50);
    expect(getActions()[49].label).toBe('Aktion 54');
  });

  it('clears both buffers', () => {
    recordError({ kind: 'error', message: 'x' });
    recordAction('y');
    clearDiagnostics();
    expect(getErrors()).toHaveLength(0);
    expect(getActions()).toHaveLength(0);
  });
});

describe('report building', () => {
  it('includes environment, errors and actions', () => {
    recordError({ kind: 'boundary', message: 'Inspektor abgestürzt' });
    recordAction('Vorlage geladen');

    const report = buildReport({
      app: 'ComposeForge',
      version: 'schema-2',
      project: { name: 'Demo', screens: 3 },
    });

    expect(report.app).toBe('ComposeForge');
    expect(report.version).toBe('schema-2');
    expect(report.errors.map((e) => e.message)).toContain('Inspektor abgestürzt');
    expect(report.actions).toHaveLength(1);
    expect(report.project).toEqual({ name: 'Demo', screens: 3 });
    expect(new Date(report.generatedAt).toString()).not.toBe('Invalid Date');
  });

  it('omits the project when not provided', () => {
    const report = buildReport({ app: 'ComposeForge', version: '1' });
    expect(report.project).toBeUndefined();
  });
});
