import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { t } from '../i18n';
import type { ConfirmOptions } from '../hooks/useConfirm';

interface ConfirmDialogProps {
  options: ConfirmOptions;
  onResolve: (result: boolean) => void;
}

/**
 * Small in-app confirmation dialog.
 *
 * `window.confirm` is blocked in some embedding contexts (iframes with restricted permissions) and
 * cannot offer a third option such as "save first". Destructive document actions — new project,
 * load template, open file — need that third option, so they use this instead.
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({ options, onResolve }) => {
  const {
    title,
    message,
    confirmLabel = t('common.confirm'),
    cancelLabel = t('common.cancel'),
    destructive = false,
    onConfirm,
    onCancel,
    extraAction,
  } = options;

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel?.();
        onResolve(false);
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        onConfirm?.();
        onResolve(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel, onConfirm, onResolve]);

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-md rounded-lg border border-[#2a3146] bg-[#12151c] p-4 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle
            className={`mt-0.5 h-5 w-5 shrink-0 ${
              destructive ? 'text-[#ff8a9b]' : 'text-[#b5a3ff]'
            }`}
          />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-white">{title}</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#9aa3b8]">{message}</p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          {extraAction && (
            <button
              type="button"
              onClick={() => {
                extraAction.onClick();
                onResolve(false);
              }}
              className="mr-auto rounded-md border border-[#2a3146] bg-[#171c28] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:border-[#7c5cff]"
            >
              {extraAction.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onCancel?.();
              onResolve(false);
            }}
            className="rounded-md border border-[#2a3146] bg-[#171c28] px-2.5 py-1.5 text-xs font-medium text-[#c3c8d6] transition-colors hover:text-white"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => {
              onConfirm?.();
              onResolve(true);
            }}
            className={`rounded-md px-2.5 py-1.5 text-xs font-semibold text-white transition-colors ${
              destructive
                ? 'bg-[#b3233a] hover:bg-[#c9304a]'
                : 'bg-[#7c5cff] hover:bg-[#8d70ff]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmDialog;
