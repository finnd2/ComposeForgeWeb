import React, { useCallback } from 'react';
import { useConfirm } from './useConfirm';
import { t } from '../i18n';
import type { DocumentController } from './useDocument';

/**
 * Guards destructive document actions (new project, load template, open file).
 *
 * Each of these replaces the working document. Before this guard they happened silently: a user who
 * had been editing for an hour could lose everything by opening the templates modal and clicking a
 * card. The prompt offers the third option that matters — *save first* — which is why it is an
 * in-app dialog rather than `window.confirm`.
 */
export function useUnsavedGuard(doc: DocumentController) {
  const { confirm, dialog } = useConfirm();

  const guard = useCallback(
    async (actionDescription: string): Promise<boolean> => {
      if (!doc.dirty) return true;

      let savedBefore = false;
      const proceed = await confirm({
        title: t('unsaved.title'),
        message: `${t('unsaved.message')} (${actionDescription})`,
        confirmLabel: t('unsaved.discard'),
        cancelLabel: t('common.cancel'),
        destructive: true,
        extraAction: {
          label: t('unsaved.saveFirst'),
          onClick: () => {
            // Fire-and-forget: the save dialog needs the user's gesture, and the destructive action
            // is aborted either way, so the user can simply act again afterwards.
            void doc.saveProjectJson();
            savedBefore = true;
          },
        },
      });
      return proceed && !savedBefore;
    },
    [confirm, doc],
  );

  return { guard, dialog };
}
