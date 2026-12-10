import React, { useCallback, useRef, useState } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { t } from '../i18n';

export interface PromptOptions {
  title: string;
  message?: string;
  label?: string;
  defaultValue?: string;
  confirmLabel?: string;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Third option, e.g. "save first". Resolving counts as a cancel of the destructive action. */
  extraAction?: { label: string; onClick: () => void };
  onConfirm?: () => void;
  onCancel?: () => void;
}

type Resolver = (result: boolean) => void;

/**
 * Promise-based confirmation for destructive document actions.
 *
 * Replaces `window.confirm`, which cannot express "save first" and is suppressed in sandboxed
 * iframes — silent suppression would turn a safety prompt into a silent data loss.
 */
export function useConfirm() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [prompt, setPrompt] = useState<PromptOptions | null>(null);
  const resolverRef = useRef<Resolver | null>(null);
  const promptResolverRef = useRef<((value: string | null) => void) | null>(null);

  /**
   * Promise-based text input.
   *
   * `window.prompt` has the same problem as `window.confirm`: it is suppressed in sandboxed iframes,
   * so it sometimes silently returns nothing. Naming a component must not depend on the embedding
   * context, and the value must be usable in the caller's `await`.
   */
  const promptText = useCallback((next: PromptOptions): Promise<string | null> => {
    setPrompt(next);
    return new Promise<string | null>((resolve) => {
      promptResolverRef.current = resolve;
    });
  }, []);

  const resolvePrompt = useCallback((value: string | null) => {
    const resolver = promptResolverRef.current;
    promptResolverRef.current = null;
    setPrompt(null);
    resolver?.(value);
  }, []);

  const confirm = useCallback((next: ConfirmOptions): Promise<boolean> => {
    setOptions(next);
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  const resolve = useCallback((result: boolean) => {
    const resolver = resolverRef.current;
    resolverRef.current = null;
    setOptions(null);
    resolver?.(result);
  }, []);

  const dialog = options ? (
    <ConfirmDialog options={options} onResolve={resolve} />
  ) : prompt ? (
    <PromptDialog options={prompt} onResolve={resolvePrompt} />
  ) : null;

  return { confirm, promptText, dialog };
}


interface PromptDialogProps {
  options: PromptOptions;
  onResolve: (value: string | null) => void;
}

/** Minimal in-app text prompt; same visual language as `ConfirmDialog`. */
const PromptDialog: React.FC<PromptDialogProps> = ({ options, onResolve }) => {
  const [value, setValue] = useState(options.defaultValue ?? '');
  const inputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onResolve(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onResolve]);

  return (
    <div className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4">
      <form
        className="bg-[#111520] border border-[#262e42] rounded-xl w-full max-w-md shadow-2xl overflow-hidden"
        onSubmit={(e) => {
          e.preventDefault();
          onResolve(value.trim() || null);
        }}
      >
        <div className="px-4 py-3 border-b border-[#202636]">
          <h2 className="text-sm font-semibold text-white">{options.title}</h2>
          {options.message && <p className="mt-1 text-xs text-[#8e96aa]">{options.message}</p>}
        </div>
        <div className="p-4">
          {options.label && <label className="block mb-1 text-xs text-[#b6bccd]">{options.label}</label>}
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="w-full bg-[#0a0d14] border border-[#232a3d] focus:border-[#7c5cff] rounded-md px-2.5 py-1.5 text-xs text-[#e2e6f2] outline-none"
          />
        </div>
        <div className="px-4 py-3 bg-[#0f1219] border-t border-[#202636] flex justify-end gap-2">
          <button
            type="button"
            onClick={() => onResolve(null)}
            className="px-3 py-1.5 rounded-md text-xs text-[#b6bccd] border border-[#2a3146] hover:border-[#4a5165]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            className="px-3 py-1.5 rounded-md text-xs font-medium bg-[#7c5cff] hover:bg-[#8b6bff] text-white"
          >
            {options.confirmLabel ?? t('common.confirm')}
          </button>
        </div>
      </form>
    </div>
  );
};
