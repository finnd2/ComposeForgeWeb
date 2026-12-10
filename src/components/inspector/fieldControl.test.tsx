// @vitest-environment jsdom
/**
 * The inspector's controls, asserted per widget.
 *
 * This file exists because the metadata refactor was *visually* unverifiable by types: a field can
 * resolve to the wrong editor and still typecheck. When the ladder in `sections.tsx` was replaced,
 * `progress.value` silently became a number input and `topbar.icon` lost its glyph picker — both
 * compiled, both looked fine in a diff of the code. These tests pin the controls that the old
 * hand-written ladder produced, so the next refactor has to prove it kept them.
 */
import { describe, it, expect } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { FieldControl, itemCount } from './FieldControl';
import { getWidgetDef } from '../../core/registry';
import type { FieldMetaSource } from '../../core/fieldMeta';

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const swatches = [{ label: 'Primär', color: '#6750A4' }];

/**
 * Types into a controlled input the way a user does.
 *
 * React keeps a value tracker on inputs, so a bare `input.value = 'x'` is treated as "nothing
 * changed" and `onChange` never fires. Going through the prototype's native setter defeats the
 * tracker, which is the standard way to test a controlled component.
 */
function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  act(() => {
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function render(type: string, props: Record<string, unknown>, fieldKey: string): HTMLElement {
  const widget = getWidgetDef(type) as FieldMetaSource;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <FieldControl
        widget={widget}
        props={props}
        fieldKey={fieldKey}
        themeSwatches={swatches}
        onChange={() => undefined}
      />,
    );
  });
  const html = host.innerHTML;
  act(() => root.unmount());
  host.remove();
  // Detached copy, so `querySelector` still works after the React root is gone.
  const copy = document.createElement('div');
  copy.innerHTML = html;
  return copy;
}

/** Renders without unmounting first, for assertions that need live elements. */
function mount(type: string, props: Record<string, unknown>, fieldKey: string) {
  const widget = getWidgetDef(type) as FieldMetaSource;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const changes: Array<[string, unknown]> = [];
  act(() => {
    root.render(
      <FieldControl
        widget={widget}
        props={props}
        fieldKey={fieldKey}
        themeSwatches={swatches}
        onChange={(key, value) => changes.push([key, value])}
      />,
    );
  });
  return {
    host,
    changes,
    cleanup: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

const widgetOf = (type: string) => getWidgetDef(type) as FieldMetaSource;

describe('FieldControl · controls the old ladder promised', () => {
  it('progress.value is a 0–100 slider, not a plain number field', () => {
    const html = render('progress', { value: 60 }, 'value').innerHTML;
    expect(html).toContain('type="range"');
    expect(html).toContain('max="100"');
  });

  it('slider.value is a 0–100 slider', () => {
    const html = render('slider', { value: 40 }, 'value').innerHTML;
    expect(html).toContain('type="range"');
    expect(html).toContain('max="100"');
  });

  it.each(['topbar', 'iconbutton'])('%s.icon offers the glyph picker', (type) => {
    const host = render(type, { icon: '★' }, 'icon');
    const glyphs = Array.from(host.querySelectorAll('button')).map((b) => (b.textContent ?? '').trim());
    expect(host.innerHTML).toContain('type="text"');
    expect(glyphs).toContain('★');
    expect(glyphs.length).toBeGreaterThanOrEqual(10);
  });

  it('marks the current glyph as selected', () => {
    const { host, cleanup } = mount('iconbutton', { icon: '★' }, 'icon');
    const selected = Array.from(host.querySelectorAll('button')).filter((b) =>
      b.className.includes('bg-[#8b5cf6]/25'),
    );
    expect(selected.map((b) => b.textContent)).toEqual(['★']);
    cleanup();
  });

  it.each(['bottombar', 'radiogroup'])('%s.value is an index bounded by its own labels', (type) => {
    const html = render(type, { items: 'Start,Suche,Profil', value: 1 }, 'value').innerHTML;
    expect(html).toContain('type="number"');
    expect(html).toContain('max="2"'); // three labels → 0..2
  });

  it('an index cannot exceed the label count when labels shrink', () => {
    // Stored 2, but only one label remains: the control must show 0, not 2.
    const { host, cleanup } = mount('bottombar', { items: 'Start', value: 2 }, 'value');
    expect((host.querySelector('input') as HTMLInputElement).value).toBe('0');
    cleanup();
  });

  it('an index over an empty list is disabled rather than silently zero', () => {
    const html = render('bottombar', { items: '', value: 0 }, 'value').innerHTML;
    expect(html).toContain('disabled');
    expect(html).toContain('keine Einträge');
  });

  it('align is a select with the three alignments', () => {
    const host = render('text', { align: 'center' }, 'align');
    const select = host.querySelector('select') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['left', 'center', 'right']);
  });

  it('bold is a checkbox', () => {
    expect(render('text', { bold: true }, 'bold').innerHTML).toContain('type="checkbox"');
  });

  it('fontSize is clamped at zero', () => {
    const { host, changes, cleanup } = mount('text', { fontSize: 14 }, 'fontSize');
    type(host.querySelector('input') as HTMLInputElement, '-5');
    expect(changes.at(-1)).toEqual(['fontSize', 0]);
    cleanup();
  });

  it('a colour field renders a picker plus theme swatches', () => {
    const host = render('button', { bg: '#6750A4' }, 'bg');
    expect(host.querySelector('input[type="color"]')).not.toBeNull();
    expect(host.querySelectorAll('button').length).toBe(swatches.length);
  });
});

describe('FieldControl · every non-colour field avoids the colour fallback', () => {
  /**
   * The old bug this guards: an unrecognised key fell through to the colour picker. Now an unknown
   * key falls back to text; a known non-colour field must never render a colour picker.
   */
  const widgets = ['button', 'text', 'textfield', 'switch', 'checkbox', 'slider', 'chip', 'bottombar', 'radiogroup', 'topbar', 'iconbutton', 'progress'];

  it.each(widgets)('%s never renders a colour picker for a non-colour field', (type) => {
    const widget = widgetOf(type);
    for (const field of widget.fields) {
      const host = render(type, { items: 'A,B,C' }, field);
      const isColour = ['bg', 'bgEnd', 'fg', 'borderColor'].includes(field);
      const hasColourPicker = host.querySelector('input[type="color"]') !== null;
      expect({ type, field, hasColourPicker }).toEqual({ type, field, hasColourPicker: isColour });
    }
  });
});

describe('itemCount', () => {
  it('counts non-empty comma-separated labels', () => {
    expect(itemCount('Start,Suche,Profil')).toBe(3);
    expect(itemCount(' Start , , Suche ')).toBe(2);
    expect(itemCount('')).toBe(0);
    expect(itemCount(undefined)).toBe(0);
  });
});
