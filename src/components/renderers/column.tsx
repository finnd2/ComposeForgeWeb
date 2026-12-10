/** Rendered face for the `column/row` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const ColumnFace: WidgetFace = (ctx) => {
  const {
    type,
    w,
    h,
    props,
    text,
    rad,
    fillStyle,
    customShadow,
    customBorder,
    wrapVisual,
    previewMode,
  } = ctx;

    const isRow = type === 'row';
    const gap = Math.max(0, Number(props.spacing ?? 8));
    return wrapVisual(
      <div
        className="w-full h-full relative select-none"
        style={{
          ...fillStyle,
          borderRadius: `${rad}px`,
          boxShadow: customShadow,
          border: previewMode
            ? customBorder ?? 'none'
            : customBorder ??
              `1.5px dashed ${isRow ? 'rgba(56,189,248,0.55)' : 'rgba(124,92,255,0.55)'}`,
        }}
      >
        {!previewMode && (
          <span
            className="absolute top-1 left-1.5 font-mono text-[9px] leading-none px-1.5 py-0.5 rounded bg-[#0f1219]/85 pointer-events-none"
            style={{ color: isRow ? '#7dd3fc' : '#c4b5fd' }}
          >
            {isRow ? 'Row' : 'Column'} · {gap}dp
          </span>
        )}
      </div>,
    );
};
