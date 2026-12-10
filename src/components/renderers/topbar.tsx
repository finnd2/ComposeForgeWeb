/** Rendered face for the `topbar` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';
import { buildElevationShadow } from './helpers';

export const TopbarFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    text,
    subtitle,
    trailing,
    fillStyle,
    wrapVisual,
  } = ctx;

    const leading = (props.icon ?? '').trim();
    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-between gap-2.5 px-3.5 select-none overflow-hidden"
        style={{
          ...fillStyle,
          color: props.fg,
          boxShadow: buildElevationShadow(props.elevation || 2),
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {leading && (
            <span className="text-[18px] leading-none shrink-0 font-medium">{leading}</span>
          )}
          <div className="min-w-0 flex-1">
            <div
              className="truncate leading-tight"
              style={{
                fontSize: `${props.fontSize || 19}px`,
                fontWeight: props.bold ? 700 : 500,
              }}
            >
              {text}
            </div>
            {subtitle && (
              <div className="truncate text-[11px] opacity-75 leading-tight">{subtitle}</div>
            )}
          </div>
        </div>
        {trailing && (
          <span className="text-[13px] leading-none shrink-0 opacity-90 font-medium">{trailing}</span>
        )}
      </div>,
    );
};
