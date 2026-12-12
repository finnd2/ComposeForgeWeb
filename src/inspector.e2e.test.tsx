// @vitest-environment jsdom
/**
 * Every widget's fields, as the real application renders them.
 *
 * `fieldControl.test.tsx` checks the controls in isolation; this checks the wiring the user actually
 * touches — pick a widget from the palette, and the inspector must show a labelled row with an
 * editor for every field the widget declares, and nothing for fields it does not.
 *
 * It is deliberately driven through the palette buttons rather than by mounting `InspectorPanel`
 * directly: the point is that registration in `catalog.ts` is enough, with no per-widget edits
 * anywhere in the inspector.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FIELD_LABELS } from './components/inspector/fieldLabels';
import { FIELD_DEFS, editorFor } from './core/fieldMeta';
import type { WidgetDef } from './core/widgets/shared';

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let App: React.FC;
let WIDGET_DEFS: WidgetDef[];
let host: HTMLElement;
let root: Root;

beforeAll(async () => {
  App = (await import('./App')).default as unknown as React.FC;
  WIDGET_DEFS = (await import('./core/widgets/catalog')).WIDGET_DEFS;
});

/**
 * The palette button for one widget, matched exactly.
 *
 * `startsWith` is not good enough: labels are prefixes of each other ("Badge" and "Badge / Tag"),
 * so a prefix match silently opened the *wrong* widget and the field assertions below then looked
 * like a bug in the inspector.
 */
const paletteButton = (label: string) =>
  Array.from(host.querySelectorAll<HTMLButtonElement>('button[title]')).find(
    (b) => b.draggable && b.title === `${label} auf den Canvas ziehen oder klicken`,
  );

/**
 * The inspector's root element.
 *
 * There are two `<aside>`s — palette (left) and inspector (right) — and they share several strings,
 * so tests must be explicit about which one they mean.
 */
const inspectorPanel = () => document.querySelector<HTMLElement>('aside.w-\\[316px\\]');

/** Every row label in the inspector, in order. */
const rowLabels = () =>
  Array.from(document.querySelectorAll('aside label')).map((l) => (l.textContent ?? '').trim());

async function withApp(run: () => Promise<void>) {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(<App />);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 150));
  });
  try {
    await run();
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
}

/** Clicks a palette button and returns the inspector's rendered markup. */
async function open(label: string): Promise<string> {
  const button = paletteButton(label);
  expect(button, `palette button for "${label}"`).toBeDefined();
  await act(async () => {
    button!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
  });
  return Array.from(document.querySelectorAll('aside'))
    .map((a) => a.innerHTML)
    .join('');
}

/**
 * Properties every element has, rendered by the universal "Effekte & Verlauf" / visibility sections
 * rather than from `WidgetDef.fields`. Listed here so the "no undeclared rows" check below means
 * *no widget-specific* row that the widget did not declare.
 */
const UNIVERSAL_FIELDS = new Set([
  'bgEnd',
  'gradientAngle',
  'elevation',
  'opacity',
  'rotation',
  'hidden',
]);

/**
 * Clicks an inspector tab.
 *
 * Scoped to the right-hand `<aside>`, because the palette's category chips use the same words —
 * "Motion" is a widget category *and* a tab, and an unscoped text match silently clicked the chip
 * (leaving the panel on Style, which made this test's own failures misleading).
 */
const clickTab = (label: string) => {
  const panel = inspectorPanel();
  const button = Array.from(panel?.querySelectorAll<HTMLButtonElement>('button') ?? []).find(
    (b) => (b.textContent ?? '').trim() === label,
  );
  expect(button, `tab "${label}"`).toBeDefined();
  button!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
};

/** The four tabs, and a fragment the panel must contain when that tab is open. */
const TABS = [
  ['Style', 'Aussehen & Sichtbarkeit'],
  ['Motion', 'Tap / Klick-Feedback'],
  ['Logik', 'Lego-Bausteine'],
  ['Projekt', 'Screen'],
] as const;

describe('inspector · every widget is editable from its registration alone', () => {
  it('renders a labelled row for each declared field, and only for those', async () => {
    await withApp(async () => {
      const missingLabels: string[] = [];
      const missingRows: string[] = [];
      const unexpectedRows: string[] = [];

      for (const widget of WIDGET_DEFS) {
        const html = await open(widget.label);
        const labels = rowLabels();

        for (const field of widget.fields) {
          const label = FIELD_LABELS[field];
          if (!label) {
            missingLabels.push(`${widget.type}.${field}`);
            continue;
          }
          if (!labels.includes(label)) missingRows.push(`${widget.type}.${field} (label "${label}")`);
        }

        // A widget only gets fields it declares: a stray label means the ladder is guessing again.
        for (const field of Object.keys(FIELD_DEFS)) {
          if (widget.fields.includes(field) || UNIVERSAL_FIELDS.has(field)) continue;
          const label = FIELD_LABELS[field];
          if (label && labels.includes(label)) unexpectedRows.push(`${widget.type}.${field}`);
        }

        expect(html.length, `${widget.type} rendered nothing`).toBeGreaterThan(0);
      }

      expect({ missingLabels, missingRows, unexpectedRows }).toEqual({
        missingLabels: [],
        missingRows: [],
        unexpectedRows: [],
      });
    });
  }, 120_000);

  it('gives each field the control its metadata asks for', async () => {
    await withApp(async () => {
      // Only widgets whose editor is not the kind default are interesting here: those are the three
      // that used to need a branch in the inspector.
      const interesting = WIDGET_DEFS.filter((w) => w.fieldEditors);
      expect(interesting.map((w) => w.type).sort()).toEqual([
        'bottombar',
        'iconbutton',
        'progress',
        'radiogroup',
        'slider',
        'topbar',
      ]);

      const seen: Record<string, string> = {};
      for (const widget of interesting) {
        const html = await open(widget.label);
        for (const [field, decl] of Object.entries(widget.fieldEditors ?? {})) {
          const editor = editorFor(widget, field);
          expect(editor, `${widget.type}.${field} declared ${String(decl)}`).not.toBe(
            FIELD_DEFS[field as keyof typeof FIELD_DEFS] && 'text',
          );
          seen[`${widget.type}.${field}`] = editor;
          // The rendered control must match the editor, not merely exist.
          const expected: Record<string, string> = {
            range: 'type="range"',
            index: 'type="number"',
            icon: 'Symbol / Glyph',
            list: 'type="text"',
          };
          expect(html, `${widget.type}.${field}`).toContain(expected[editor]);
        }
      }

      expect(seen).toEqual({
        'slider.value': 'range',
        'progress.value': 'range',
        'topbar.icon': 'icon',
        'iconbutton.icon': 'icon',
        'bottombar.items': 'list',
        'bottombar.value': 'index',
        'radiogroup.items': 'list',
        'radiogroup.value': 'index',
      });
    });
  }, 120_000);

});

/**
 * The panel's four regions were extracted from a single 2038-line component into
 * `inspector/Element{Properties,Logic,Motion}.tsx` + `inspector/blockCard.tsx`. That is a pure
 * rearrangement — the point of this test is that it stayed one. A region that silently renders
 * nothing, or a tab that routes to the wrong place, would still compile and still pass every
 * assertion above (those only look at the Style tab).
 */
describe('inspector · every tab keeps its content after the split', () => {
  it('renders each region for every widget', async () => {
    await withApp(async () => {
      const blanks: string[] = [];
      for (const widget of WIDGET_DEFS) {
        await open(widget.label);
        for (const [tab, marker] of TABS) {
          await act(async () => {
            clickTab(tab);
            await new Promise((r) => setTimeout(r, 40));
          });
          // `innerHTML`, not `textContent`: some section bodies sit in elements whose textContent
          // the DOM does not expose (textarea default values). Markers containing `&` therefore
          // arrive escaped, so decode the two entities that appear in German UI copy.
          const text = Array.from(document.querySelectorAll('aside'))
            .map((a) => a.innerHTML)
            .join('')
            .replace(/&amp;/g, '&')
            .replace(/&quot;/g, '"');
          if (!text.includes(marker)) blanks.push(`${widget.type}/${tab}`);
        }
      }
      expect(blanks).toEqual([]);
    });
  }, 180_000);
});
