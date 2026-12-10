/** Rendered face for the `fab` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';
import { buildElevationShadow } from './helpers';

export const FabFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    fillStyle,
    wrapVisual,
  } = ctx;

    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-center select-none"
        style={{
          ...fillStyle,
          color: props.fg,
          borderRadius: '16px',
          boxShadow: buildElevationShadow(props.elevation || 5),
        }}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 5v14M5 12h14"
            stroke={props.fg}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      </div>,
    );
};
