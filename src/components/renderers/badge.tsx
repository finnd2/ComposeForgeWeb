/** Rendered face for the `badge` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const BadgeFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    text,
    rad,
    fillStyle,
    customBorder,
    wrapVisual,
  } = ctx;

    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-center px-2 select-none overflow-hidden"
        style={{
          ...fillStyle,
          color: props.fg,
          borderRadius: `${rad}px`,
          fontSize: `${props.fontSize || 11}px`,
          fontWeight: props.bold ? 700 : 600,
          border: customBorder,
        }}
      >
        <span className="truncate">{text}</span>
      </div>,
    );
};
