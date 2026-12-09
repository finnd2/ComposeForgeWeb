import React from 'react';
import { AlertTriangle, Download, RotateCcw } from 'lucide-react';
import { recordError } from '../core/diagnostics';
import { t } from '../i18n';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** Shown in the fallback so a user can say *where* it broke. */
  label: string;
  /** Compact fallback for panels/docks; full fallback for the app root. */
  variant?: 'panel' | 'app' | 'modal';
  /** Changing any of these resets the boundary (e.g. selecting another element). */
  resetKeys?: unknown[];
  /** Extra actions rendered in the fallback (root boundary offers project recovery). */
  actions?: React.ReactNode;
  onError?: (error: Error, info: React.ErrorInfo) => void;
}

interface ErrorBoundaryState {
  error: Error | null;
  info: React.ErrorInfo | null;
}

function keysChanged(a: unknown[] = [], b: unknown[] = []): boolean {
  if (a.length !== b.length) return true;
  return a.some((value, index) => !Object.is(value, b[index]));
}

/**
 * Contains a rendering failure to one region of the studio.
 *
 * A thrown render used to take the whole editor with it — including the document — which on a
 * long editing session means losing work. Panels are wrapped individually so the canvas and the
 * document survive an inspector or dock crash.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, info: null };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    this.setState({ info });
    recordError({
      kind: 'boundary',
      message: `[${this.props.label}] ${error.message}`,
      stack: error.stack,
      context: { componentStack: info.componentStack },
    });
    this.props.onError?.(error, info);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (!this.state.error) return;
    if (keysChanged(prevProps.resetKeys, this.props.resetKeys)) {
      this.reset();
    }
  }

  reset = (): void => {
    this.setState({ error: null, info: null });
  };

  render(): React.ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <Fallback
        label={this.props.label}
        variant={this.props.variant ?? 'panel'}
        error={error}
        info={this.state.info}
        actions={this.props.actions}
        onRetry={this.reset}
      />
    );
  }
}

interface FallbackProps {
  label: string;
  variant: 'panel' | 'app' | 'modal';
  error: Error;
  info: React.ErrorInfo | null;
  actions?: React.ReactNode;
  onRetry: () => void;
}

const Fallback: React.FC<FallbackProps> = ({ label, variant, error, info, actions, onRetry }) => {
  const [showDetails, setShowDetails] = React.useState(false);
  const isRoot = variant === 'app';

  return (
    <div
      role="alert"
      className={
        isRoot
          ? 'fixed inset-0 z-[100] flex items-center justify-center bg-[#0d0f14] p-6'
          : 'flex h-full w-full items-center justify-center p-3'
      }
    >
      <div
        className={`w-full max-w-lg rounded-lg border border-[#7c2d3a] bg-[#16111a] p-4 text-[#e6e9f2] shadow-lg ${
          isRoot ? 'max-w-xl p-6' : ''
        }`}
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#ff8a9b]" />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold">
              {isRoot ? t('error.appTitle') : t('error.panelTitle', { label })}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#9aa3b8]">
              {isRoot ? t('error.appHint') : t('error.panelHint')}
            </p>
            <p className="mt-2 break-words rounded border border-[#2a2233] bg-[#0f0c13] px-2 py-1 font-mono text-[11px] text-[#ffb3c0]">
              {error.message || String(error)}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onRetry}
                className="flex items-center gap-1.5 rounded-md border border-[#2a3146] bg-[#171c28] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:border-[#7c5cff]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t('error.retry')}
              </button>
              {actions}
              <button
                type="button"
                onClick={() => setShowDetails((v) => !v)}
                className="text-[11px] text-[#8e96aa] underline decoration-dotted hover:text-white"
              >
                {showDetails ? t('error.hideDetails') : t('error.details')}
              </button>
            </div>

            {showDetails && (
              <pre className="mt-2 max-h-56 overflow-auto rounded border border-[#2a2233] bg-[#0b0e15] p-2 text-[10px] leading-relaxed text-[#8e96aa]">
                {error.stack ?? error.message}
                {info?.componentStack ? `\n\n${t('error.componentStack')}:${info.componentStack}` : ''}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

/** Button for the root fallback: download the changed project plus current diagnostics. */
export const ExportRecoveryButton: React.FC<{ onExport: () => void }> = ({ onExport }) => (
  <button
    type="button"
    onClick={onExport}
    className="flex items-center gap-1.5 rounded-md bg-[#7c5cff] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#8d70ff]"
  >
    <Download className="h-3.5 w-3.5" />
    {t('error.exportProject')}
  </button>
);

export default ErrorBoundary;
