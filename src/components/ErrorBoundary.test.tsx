// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import { clearDiagnostics, getErrors } from '../core/diagnostics';
import { t } from '../i18n';

declare global {
  // eslint-disable-next-line no-var
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  clearDiagnostics();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  // React logs the caught error; keep test output readable.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

const Boom: React.FC<{ shouldThrow?: boolean }> = ({ shouldThrow = true }) => {
  if (shouldThrow) throw new Error('Absichtlicher Testfehler');
  return <div id="ok">läuft</div>;
};

describe('ErrorBoundary', () => {
  it('contains a crash and shows a fallback instead of unmounting the tree', async () => {
    await act(async () => {
      root.render(
        <div>
          <ErrorBoundary label="Inspektor">
            <Boom />
          </ErrorBoundary>
          <div id="survivor">Canvas lebt</div>
        </div>,
      );
    });

    // The sibling survives — this is the whole point of panel-level boundaries.
    expect(container.querySelector('#survivor')?.textContent).toBe('Canvas lebt');
    expect(container.textContent).toContain(t('error.panelTitle', { label: 'Inspektor' }));
    expect(container.textContent).toContain('Absichtlicher Testfehler');
  });

  it('records the failure in diagnostics', async () => {
    await act(async () => {
      root.render(
        <ErrorBoundary label="Zeichenfläche">
          <Boom />
        </ErrorBoundary>,
      );
    });

    const errors = getErrors();
    expect(errors).toHaveLength(1);
    expect(errors[0].kind).toBe('boundary');
    expect(errors[0].message).toContain('[Zeichenfläche]');
  });

  it('recovers when resetKeys change', async () => {
    await act(async () => {
      root.render(
        <ErrorBoundary label="Panel" resetKeys={['a']}>
          <Boom />
        </ErrorBoundary>,
      );
    });
    expect(container.textContent).toContain(t('error.panelTitle', { label: 'Panel' }));

    // Selecting a different element changes the reset key → the panel re-renders fresh.
    await act(async () => {
      root.render(
        <ErrorBoundary label="Panel" resetKeys={['b']}>
          <Boom shouldThrow={false} />
        </ErrorBoundary>,
      );
    });
    expect(container.querySelector('#ok')?.textContent).toBe('läuft');
  });

  it('offers a retry that re-renders the children', async () => {
    let shouldThrow = true;
    const Flaky: React.FC = () => {
      if (shouldThrow) throw new Error('einmalig');
      return <div id="recovered">wieder da</div>;
    };

    await act(async () => {
      root.render(
        <ErrorBoundary label="Panel">
          <Flaky />
        </ErrorBoundary>,
      );
    });

    const retry = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes(t('error.retry')),
    );
    expect(retry).toBeTruthy();

    shouldThrow = false;
    await act(async () => {
      retry!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.querySelector('#recovered')?.textContent).toBe('wieder da');
  });

  it('renders a full-screen fallback for the app variant', async () => {
    await act(async () => {
      root.render(
        <ErrorBoundary label="ComposeForge" variant="app">
          <Boom />
        </ErrorBoundary>,
      );
    });
    expect(container.textContent).toContain(t('error.appTitle'));
    expect(container.querySelector('[role="alert"]')?.className).toContain('fixed');
  });

  it('shows technical details on demand', async () => {
    await act(async () => {
      root.render(
        <ErrorBoundary label="Panel">
          <Boom />
        </ErrorBoundary>,
      );
    });
    const details = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes(t('error.details')),
    );
    await act(async () => {
      details!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('pre')?.textContent).toContain('Absichtlicher Testfehler');
  });
});
