/** Rendered face for the `outlined` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const OutlinedFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    text,
    rad,
    customShadow,
    customBorder,
    wrapVisual,
  } = ctx;

    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-center select-none overflow-hidden px-2 py-1"
        style={{
          border: customBorder ?? `1.5px solid ${props.fg}`,
          color: props.fg,
          borderRadius: `${rad}px`,
          fontSize: `${props.fontSize}px`,
          fontWeight: props.bold ? 700 : 500,
          boxShadow: customShadow,
        }}
      >
        <span className="truncate">{text}</span>
      </div>,
    );
};
