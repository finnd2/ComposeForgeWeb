/** Rendered face for the `chip` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const ChipFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    text,
    checked,
    rad,
    customBorder,
    wrapVisual,
  } = ctx;

    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-center gap-1.5 px-2.5 select-none overflow-hidden transition-colors"
        style={{
          backgroundColor: checked ? props.bg : 'transparent',
          color: props.fg,
          border: checked ? customBorder ?? '1px solid transparent' : `1px solid ${props.fg}66`,
          borderRadius: `${rad}px`,
          fontSize: `${props.fontSize || 13}px`,
          fontWeight: 500,
        }}
      >
        {checked && (
          <svg width="13" height="13" viewBox="0 0 18 18" fill="none" className="shrink-0">
            <path
              d="M3.5 9.2L7.2 12.8L14.5 5.2"
              stroke={props.fg}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
        <span className="truncate">{text}</span>
      </div>,
    );
};
