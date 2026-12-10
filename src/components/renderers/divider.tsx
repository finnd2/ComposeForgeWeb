/** Rendered face for the `divider` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const DividerFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    rad,
    fillStyle,
    wrapVisual,
  } = ctx;

    return wrapVisual(
      <div
        className="w-full h-full select-none"
        style={{
          ...fillStyle,
          borderRadius: `${rad}px`,
        }}
      />,
    );
};
