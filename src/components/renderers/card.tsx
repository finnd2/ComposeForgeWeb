/** Rendered face for the `card` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const CardFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    rad,
    fillStyle,
    customShadow,
    customBorder,
    wrapVisual,
  } = ctx;

    return wrapVisual(
      <div
        className="w-full h-full select-none"
        style={{
          ...fillStyle,
          borderRadius: `${rad}px`,
          border: customBorder,
          boxShadow: customShadow ?? '0 1px 3px rgba(0,0,0,0.08)',
        }}
      />,
    );
};
