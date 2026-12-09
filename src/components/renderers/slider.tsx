/** Rendered face for the `slider` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const SliderFace: WidgetFace = (ctx) => {
  const {
    type,
    w,
    h,
    props,
    value,
    wrapVisual,
    onSliderChange,
    previewMode,
  } = ctx;

    const pct = Math.max(0, Math.min(100, value));
    if (previewMode && onSliderChange) {
      return wrapVisual(
        <div className="w-full h-full flex items-center" onClick={(e) => e.stopPropagation()}>
          <input
            type="range"
            min={0}
            max={100}
            value={pct}
            onChange={(e) => onSliderChange(Number(e.target.value))}
            className="w-full cursor-pointer"
            style={{ accentColor: props.fg }}
          />
        </div>,
      );
    }
    return wrapVisual(
      <div className="w-full h-full relative flex items-center select-none">
        <div className="w-full h-1 rounded-full" style={{ backgroundColor: `${props.fg}3D` }} />
        <div
          className="absolute left-0 h-1 rounded-full"
          style={{ width: `${pct}%`, backgroundColor: props.fg }}
        />
        <div
          className="absolute rounded-full shadow"
          style={{
            width: '20px',
            height: '20px',
            left: `calc(${pct}% - 10px)`,
            backgroundColor: props.fg,
          }}
        />
      </div>,
    );
};
