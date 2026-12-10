/** Rendered face for the `button` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const ButtonFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    text,
    rad,
    fillStyle,
    customShadow,
    customBorder,
    wrapVisual,
  } = ctx;

    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-center select-none overflow-hidden px-2 py-1"
        style={{
          ...fillStyle,
          color: props.fg,
          borderRadius: `${rad}px`,
          fontSize: `${props.fontSize}px`,
          fontWeight: props.bold ? 700 : 500,
          boxShadow: customShadow,
          border: customBorder,
        }}
      >
        <span className="truncate">{text}</span>
      </div>,
    );
};
