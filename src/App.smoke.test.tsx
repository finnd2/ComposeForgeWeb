// @vitest-environment jsdom
/**
 * Smoke test: the studio must mount.
 *
 * Unit tests can all pass while the app crashes on first render (a bad import, a hook called
 * conditionally, a boundary that catches everything). This test renders the real `App` and asserts
 * that the chrome is there and the crash screen is not.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let App: React.FC;

beforeAll(async () => {
  // Imported lazily so the jsdom environment is installed before the module graph initialises.
  App = (await import('./App')).default as unknown as React.FC;
});

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('App smoke test', () => {
  it('mounts the full studio without hitting a crash boundary', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<App />);
    });
    // Effects (autosave, media hydration) settle on the next ticks.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });

    const text = container.textContent ?? '';
    expect(text).not.toContain('abgestürzt');
    expect(text).not.toContain('konnte nicht gerendert werden');

    // The three zones of the studio are present.
    expect(text).toContain('ComposeForge');
    expect(text).toContain('Elemente');
    expect(text).toContain('Vorschau');
    expect(text.length).toBeGreaterThan(300);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
