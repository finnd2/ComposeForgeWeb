/** Rendered face for the `listitem` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const ListitemFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    text,
    subtitle,
    trailing,
    rad,
    fillStyle,
    customShadow,
    customBorder,
    wrapVisual,
  } = ctx;

    const leading = (props.icon ?? '').trim();
    return wrapVisual(
      <div
        className="w-full h-full flex items-center gap-3 px-3.5 select-none overflow-hidden"
        style={{
          ...fillStyle,
          color: props.fg,
          borderRadius: `${rad}px`,
          border: customBorder,
          boxShadow: customShadow,
        }}
      >
        {leading && (
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-sm font-semibold"
            style={{
              backgroundColor: `${props.fg}18`,
              color: props.fg,
            }}
          >
            {leading}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div
            className="truncate leading-snug"
            style={{
              fontSize: `${props.fontSize || 15}px`,
              fontWeight: props.bold ? 700 : 500,
            }}
          >
            {text}
          </div>
          {subtitle && (
            <div className="truncate text-[12px] opacity-65 leading-snug">{subtitle}</div>
          )}
        </div>
        {trailing && (
          <span className="text-sm opacity-70 shrink-0 font-medium">{trailing}</span>
        )}
      </div>,
    );
};
