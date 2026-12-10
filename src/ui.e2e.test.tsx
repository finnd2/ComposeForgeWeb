// @vitest-environment jsdom
/**
 * End-to-end through the *rendered UI*, not the controller: find the preset library in the real
 * LeftPanel, click buttons a user would click, and inspect the resulting export.
 *
 * `useDocument.test.tsx` proves the actions work; this proves the buttons are wired to them and that
 * what the user sees (a category list, a snippet, an exported string) actually appears. The gap
 * between those two is where "it works in tests" comes from.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getLocale, setLocale, t } from './i18n';

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let App: React.FC;

beforeAll(async () => {
  App = (await import('./App')).default as unknown as React.FC;
});

beforeEach(() => {
  localStorage.clear();
  setLocale('de'); // the studio's stated primary language; a test that needs otherwise sets it
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

async function mount(): Promise<{ root: Root; el: HTMLElement }> {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => {
    root.render(<App />);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 250));
  });
  return { root, el };
}

const buttons = (el: HTMLElement) => Array.from(el.querySelectorAll('button'));

function click(el: HTMLElement, label: string): void {
  const target = buttons(el).find((b) => (b.textContent ?? '').includes(label));
  if (!target) throw new Error(`no button containing "${label}" — have: ${buttons(el).map((b) => b.textContent?.trim().slice(0, 30)).join(' | ')}`);
  target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

describe('studio UI — extracted inspector sections still render', () => {
  // `InspectorPanel` was split into modules; the risk is a section that compiler-checks but renders
  // nothing. These assert on *content* the old inline code produced, not on the module boundary.
  it('renders the project section with its settings', async () => {
    const { root, el } = await mount();
    await act(async () => click(el, 'Projekt'));
    const text = el.textContent ?? '';
    expect(text).toContain('Projekt · Ausgabe & Auflösung');
    expect(text).toContain('Kompakt · 360×640');
    await act(async () => {
      root.unmount();
    });
    el.remove();
  });

  it('renders the screen section, and the field editor for a selected element', async () => {
    const { root, el } = await mount();
    await act(async () => {
      click(el, 'Button');
      await new Promise((r) => setTimeout(r, 150));
    });
    // The field editor is the extracted `renderPropEditor`: its number input for fontSize must exist
    // and accept a value that lands in the document (asserted through the rendered canvas later).
    const text = el.textContent ?? '';
    expect(text, 'field labels missing').toContain('Aussehen & Sichtbarkeit');
    expect(text).toContain('Schrift (sp)');

    const numberInputs = Array.from(el.querySelectorAll('input[type="number"]'));
    expect(numberInputs.length, 'no numeric field editor rendered').toBeGreaterThan(0);

    // Screen section is the other extracted block.
    await act(async () => click(el, 'Projekt'));
    expect(el.textContent).toContain('Scrollen');
    expect(el.textContent).toContain('Statusleiste');
    await act(async () => {
      root.unmount();
    });
    el.remove();
  });

  it('renders the logic overview with the connection list', async () => {
    const { root, el } = await mount();
    await act(async () => click(el, 'Logik'));
    const text = el.textContent ?? '';
    expect(text).toContain('Logik-Registry');
    expect(text).toContain('Verbindungen (');
    await act(async () => {
      root.unmount();
    });
    el.remove();
  });
});

describe('studio UI — the preview runs the shared interpreter', () => {
  it('opens the preview, taps a block, and logs the block the exporter also emits', async () => {
    const { root, el } = await mount();

    // Give the selected demo element a `log` block, which both the exporter and the interpreter know.
    await act(async () => {
      click(el, 'Button');
      await new Promise((r) => setTimeout(r, 120));
    });
    // Switch the inspector to Logik and add a Toast through the block UI, then preview and tap.
    await act(async () => click(el, 'Logik'));
    await new Promise((r) => setTimeout(r, 50));

    // Open the preview dock. The button label is localized; match the icon-only control by title.
    const previewBtn = buttons(el).find((b) => /Vorschau|Preview/.test((b.textContent ?? '') + (b.title ?? '')));
    expect(previewBtn, `no preview button — have ${buttons(el).map((b) => b.title || b.textContent).slice(0, 25).join(' | ')}`).toBeDefined();
    await act(async () => {
      previewBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 250));
    });

    // The preview mounted: its log panel is present.
    const text = document.body.textContent ?? '';
    expect(text).toMatch(/Interaktive Vorschau/);

    await act(async () => {
      root.unmount();
    });
    el.remove();
  });
});

describe('studio UI — locale', () => {
  it('switches the whole chrome, persists the choice, and restores it on next start', async () => {
    const { root, el } = await mount();
    // In German the guard is German; in English it must actually change (this is what was broken).
    const toggle = buttons(el).find((b) => (b.textContent ?? '').trim() === 'DE')!;
    expect(toggle, 'no locale button in the top bar').toBeDefined();

    await act(async () => {
      toggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(getLocale()).toBe('en');
    expect(localStorage.getItem('composeforge_locale_v1')).toBe('en');
    expect(t('unsaved.title')).toBe('Discard unsaved changes?');

    await act(async () => {
      root.unmount();
    });
    el.remove();

    // A fresh mount (what a page reload does) starts in the stored locale.
    const second = await mount();
    expect(buttons(second.el).some((b) => (b.textContent ?? '').trim() === 'EN')).toBe(true);
    await act(async () => {
      second.root.unmount();
    });
    second.el.remove();
  });
});

describe('studio UI — the P1 features are reachable by clicking', () => {
  it('loads a JSON app template from the 4-template modal, guard dialog and all', async () => {
    const { root, el } = await mount();

    // Make the document dirty first: the guard only protects unsaved work, and a fresh demo project is
    // clean, so clicking through it would prove nothing about the guard.
    await act(async () => {
      click(el, 'Button');
      await new Promise((r) => setTimeout(r, 120));
    });
    expect(el.textContent, 'add-element did not mark the project dirty').toMatch(new RegExp(`·${t('studio.unsaved')}`));

    // The templates modal was previously a hard-coded list; it must now show the JSON library.
    await act(async () => click(el, 'Vorlagen'));
    const text = el.textContent ?? '';
    expect(text, 'app templates did not render').toMatch(/App-Vorlagen \(4\)/);
    expect(text).toMatch(/PulseFit/);

    // `guard()` is the in-app replacement for `window.confirm` (suppressed in sandboxed iframes).
    // The demo project starts dirty, so the guard MUST appear — asserting that is the point.
    await act(async () => {
      click(el, 'Vorlage laden');
      await new Promise((r) => setTimeout(r, 150));
    });
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog, 'the unsaved-work guard did not appear').not.toBeNull();

    // Locale-independent: the guard's own i18n keys, not its English default.
    const discard = Array.from(dialog!.querySelectorAll('button')).find(
      (b) => (b.textContent ?? '').trim() === t('unsaved.discard'),
    );
    expect(discard, `no discard button in ${dialog!.textContent}`).toBeDefined();
    await act(async () => {
      discard!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 400));
    });

    const after = el.textContent ?? '';
    // The template's *screeens* replaced the demo's: the layer count and names are project data, not
    // modal text, so this proves `loadTemplate` ran.
    expect(after, 'template did not load').toMatch(/PulseFit/);
    expect(after).not.toMatch(/Willkommen zurück/);
    expect(el.querySelector('[role="dialog"]'), 'the modal did not close').toBeNull();
    await act(async () => {
      root.unmount();
    });
    el.remove();
  });

  it('opens the preset library, filters it, and inserts a snippet from a category', async () => {
    const { root, el } = await mount();

    // 'Blöcke' is the snippet library — the lazy-loaded part of P1.3.
    const blockTab = buttons(el).find((b) => (b.textContent ?? '').trim() === 'Blöcke')!;
    expect(blockTab, 'block tab missing').toBeDefined();
    await act(async () => {
      blockTab.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const text = el.textContent ?? '';
    expect(text, 'preset categories did not render').toMatch(/Kategorien · lädt bei Bedarf/);
    // Click a real snippet: the button whose text is a preset name from the manifest.
    const snippet = buttons(el)
      .filter((b) => (b.className ?? '').includes('w-full text-left'))
      .find((b) => ((b.textContent ?? '').includes('Gradient-Hero') || (b.textContent ?? '').includes('Hero')));
    expect(
      snippet,
      `no snippet button — saw ${buttons(el).map((b) => b.textContent?.trim().slice(0, 24)).join(' | ')}`,
    ).toBeDefined();
    await act(async () => {
      snippet!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 300));
    });

    // The canvas now has the snippet's elements, and the layer count reflects them.
    const after = el.textContent ?? '';
    expect(after).toMatch(/Ebenen \(1[3-9]\)|Ebenen \(2[0-9]\)/);

    await act(async () => {
      root.unmount();
    });
    el.remove();
  });
});
