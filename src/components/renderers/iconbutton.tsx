/** Rendered face for the `iconbutton` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const IconbuttonFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    rad,
    fillStyle,
    customShadow,
    customBorder,
    wrapVisual,
  } = ctx;

    const glyph = props.icon || '★';
    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-center select-none"
        style={{
          ...fillStyle,
          color: props.fg,
          borderRadius: `${rad}px`,
          fontSize: `${props.fontSize || 20}px`,
          fontWeight: 600,
          boxShadow: customShadow,
          border: customBorder,
        }}
      >
        <span className="leading-none">{glyph}</span>
      </div>,
    );
};
