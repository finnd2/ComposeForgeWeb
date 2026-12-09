// @vitest-environment node
/**
 * The transaction primitive's contract, in isolation.
 *
 * This is the guarantee the whole edit path leans on: a mutator that throws halfway through must not
 * leak its partial work, and it must not mutate the caller's value either.
 */
import { describe, expect, it } from 'vitest';
import { runMutation } from './tx';
import { cloneProject, createEmptyProject, type Project } from './model';

const clone = (p: Project) => cloneProject(p);

describe('runMutation', () => {
  it('returns the mutated draft on success', () => {
    const project = createEmptyProject();
    const outcome = runMutation(project, clone, (draft) => {
      draft.name = 'Neu';
      draft.grid = 16;
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.value.name).toBe('Neu');
    expect(outcome.value.grid).toBe(16);
  });

  it('never mutates the value it was given', () => {
    const project = createEmptyProject();
    const before = JSON.stringify(project);
    runMutation(project, clone, (draft) => {
      draft.name = 'Geändert';
      draft.screens[0].elements.push({} as never);
    });
    expect(JSON.stringify(project)).toBe(before);
  });

  it('discards a half-applied edit when the mutator throws', () => {
    const project = createEmptyProject();
    const outcome = runMutation(project, clone, (draft) => {
      draft.name = 'Halbfertig';
      draft.screens.push({ ...draft.screens[0], id: 'screen_ghost' });
      throw new Error('boom');
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error).toBeInstanceOf(Error);
    // The live project is untouched — this is the property that matters.
    expect(project.name).toBe('Neues Projekt');
    expect(project.screens.some((s) => s.id === 'screen_ghost')).toBe(false);
  });

  it('treats a non-Error throw as a failure rather than crashing', () => {
    const outcome = runMutation({ n: 1 }, (v) => ({ ...v }), () => {
      throw 'plain string';
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error).toBe('plain string');
  });

  it('propagates a successful no-op as success', () => {
    const outcome = runMutation({ n: 1 }, (v) => ({ ...v }), () => undefined);
    expect(outcome).toEqual({ ok: true, value: { n: 1 } });
  });
});
