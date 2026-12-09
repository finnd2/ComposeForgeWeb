import React, { useCallback, useRef, useState } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';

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
  const resolverRef = useRef<Resolver | null>(null);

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

  const dialog = options ? <ConfirmDialog options={options} onResolve={resolve} /> : null;

  return { confirm, dialog };
}
