/**
 * Local-only diagnostics.
 *
 * Records the last N errors and the last N document actions in memory so a user can export a
 * bundle when something goes wrong. No network calls, no telemetry, nothing leaves the machine
 * unless the user explicitly downloads the report.
 */

export interface DiagnosticError {
  at: number;
  kind: 'error' | 'unhandledrejection' | 'boundary' | 'persistence' | 'export';
  message: string;
  stack?: string;
  context?: Record<string, unknown>;
}

export interface DiagnosticAction {
  at: number;
  label: string;
}

const ERROR_LIMIT = 50;
const ACTION_LIMIT = 50;

const errors: DiagnosticError[] = [];
const actions: DiagnosticAction[] = [];
let installed = false;

function now(): number {
  return Date.now();
}

export function recordError(input: Omit<DiagnosticError, 'at'> & { at?: number }): void {
  errors.push({ at: input.at ?? now(), ...input });
  if (errors.length > ERROR_LIMIT) errors.splice(0, errors.length - ERROR_LIMIT);
  if (typeof console !== 'undefined') {
    console.warn('[ComposeForge]', input.kind, input.message, input.context ?? '');
  }
}

export function recordAction(label: string): void {
  actions.push({ at: now(), label });
  if (actions.length > ACTION_LIMIT) actions.splice(0, actions.length - ACTION_LIMIT);
}

export function getErrors(): readonly DiagnosticError[] {
  return errors;
}

export function getActions(): readonly DiagnosticAction[] {
  return actions;
}

export function clearDiagnostics(): void {
  errors.length = 0;
  actions.length = 0;
}

export interface DiagnosticsReport {
  generatedAt: string;
  app: string;
  version: string;
  userAgent: string;
  language: string;
  viewport: { w: number; h: number };
  errors: DiagnosticError[];
  actions: DiagnosticAction[];
  project?: Record<string, unknown>;
}

export function buildReport(
  meta: { app: string; version: string; project?: Record<string, unknown> },
): DiagnosticsReport {
  return {
    generatedAt: new Date().toISOString(),
    app: meta.app,
    version: meta.version,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
    language: typeof navigator !== 'undefined' ? navigator.language : 'unknown',
    viewport:
      typeof window !== 'undefined'
        ? { w: window.innerWidth, h: window.innerHeight }
        : { w: 0, h: 0 },
    errors: [...errors],
    actions: [...actions],
    ...(meta.project ? { project: meta.project } : {}),
  };
}

/**
 * Installs global handlers for errors React does not catch (async throws, event handler throw in
 * a plugin, etc.). Idempotent so hot reload cannot stack handlers.
 */
export function installGlobalErrorCapture(): () => void {
  if (typeof window === 'undefined' || installed) return () => undefined;
  installed = true;

  const onError = (event: ErrorEvent) => {
    recordError({
      kind: 'error',
      message: event.message || 'Unbekannter Fehler',
      stack: event.error instanceof Error ? event.error.stack : undefined,
      context: { file: event.filename, line: event.lineno, column: event.colno },
    });
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    recordError({
      kind: 'unhandledrejection',
      message: reason instanceof Error ? reason.message : String(reason),
      stack: reason instanceof Error ? reason.stack : undefined,
    });
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    installed = false;
  };
}
