// @vitest-environment node
/**
 * Renderer coverage — the guard that was missing.
 *
 * Before the renderer seam, `WidgetRenderer` was one 705-line `if`-chain. Forgetting the branch for a
 * new widget type produced the grey "Plugin · type" fallback **silently**: no type error, no test, no
 * runtime warning. You found out when a user sent a screenshot.
 *
 * This test closes that hole: every catalog type must resolve to a face. The failure message names
 * the missing types and the file to edit.
 */
import { describe, expect, it } from 'vitest';
import { WIDGET_DEFS } from '../../core/registry';
import { RENDERERS, STRUCTURAL_RENDERERS } from './index';

describe('renderer registry', () => {
  it('has a face for every widget in the catalog', () => {
    const registered = new Set(Object.keys(RENDERERS));
    const missing = WIDGET_DEFS.map((w) => w.type).filter((type) => !registered.has(type));

    expect(
      missing,
      missing.length > 0
        ? [
            `No renderer for: ${missing.join(', ')}.`,
            '',
            'Each of these renders as the grey plugin fallback on the canvas.',
            'Add a face in src/components/renderers/<type>.tsx and register it in',
            'src/components/renderers/index.ts — or run `node scripts/run.mjs new-widget <type>`.',
          ].join('\n')
        : undefined,
    ).toEqual([]);
  });

  it('does not register types that are not in the catalog', () => {
    // A leftover key is harmless at runtime but it means the registry and the catalog drifted, which
    // is exactly what makes the completeness report untrustworthy.
    //
    // Structural types are exempt by name: `component` is an instance of a component master, not a
    // palette primitive, so it must have a face without appearing in WIDGET_DEFS.
    const catalogTypes = new Set(WIDGET_DEFS.map((w) => w.type));
    const orphans = Object.keys(RENDERERS).filter(
      (type) => !catalogTypes.has(type) && !STRUCTURAL_RENDERERS.includes(type),
    );
    expect(orphans, `Stale renderer entries: ${orphans.join(', ')}`).toEqual([]);
  });

  it('declares every structural renderer, and no structural type shadows a widget', () => {
    const catalogTypes = new Set(WIDGET_DEFS.map((w) => w.type));
    for (const type of STRUCTURAL_RENDERERS) {
      expect(RENDERERS[type], `structural renderer ${type} has no face`).toBeDefined();
      expect(catalogTypes.has(type), `${type} is both structural and a palette widget`).toBe(false);
    }
  });

  it('every face is a function', () => {
    for (const [type, face] of Object.entries(RENDERERS)) {
      expect(typeof face, `renderer for ${type} is not a function`).toBe('function');
    }
  });
});
