/** Rendered face for the `switch` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const SwitchFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    checked,
    wrapVisual,
  } = ctx;

    const knobSize = h * (checked ? 0.75 : 0.5);
    const left = checked ? w - knobSize - h * 0.125 : h * 0.2;
    return wrapVisual(
      <div
        className="w-full h-full relative select-none transition-colors"
        style={{
          backgroundColor: checked ? props.fg : '#E6E0E9',
          borderRadius: `${h / 2}px`,
        }}
      >
        <div
          className="absolute rounded-full transition-all"
          style={{
            width: `${knobSize}px`,
            height: `${knobSize}px`,
            left: `${left}px`,
            top: `${(h - knobSize) / 2}px`,
            backgroundColor: checked ? '#FFFFFF' : '#79747E',
          }}
        />
      </div>,
    );
};
