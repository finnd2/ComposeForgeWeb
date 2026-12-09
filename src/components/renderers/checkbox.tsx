/** Rendered face for the `checkbox` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const CheckboxFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    checked,
    wrapVisual,
  } = ctx;

    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-center select-none"
        style={{
          border: `2px solid ${checked ? props.fg : '#49454F'}`,
          backgroundColor: checked ? props.fg : 'transparent',
          borderRadius: '5px',
        }}
      >
        {checked && (
          <svg width={w * 0.7} height={h * 0.7} viewBox="0 0 18 18" fill="none">
            <path
              d="M3.5 9.2L7.2 12.8L14.5 5.2"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>,
    );
};
