/** Rendered face for the `progress` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const ProgressFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    value,
    rad,
    fillStyle,
    customBorder,
    wrapVisual,
  } = ctx;

    const pct = Math.max(0, Math.min(100, value));
    return wrapVisual(
      <div
        className="w-full h-full relative overflow-hidden select-none"
        style={{
          ...fillStyle,
          borderRadius: `${rad}px`,
          border: customBorder,
        }}
      >
        <div
          className="h-full"
          style={{
            width: `${pct}%`,
            backgroundColor: props.fg,
            borderRadius: `${rad}px`,
          }}
        />
      </div>,
    );
};
