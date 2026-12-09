/** Rendered face for the `bottombar` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';
import { parseItemList } from './helpers';

export const BottombarFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    value,
    fillStyle,
    customShadow,
    customBorder,
    wrapVisual,
    resolveText,
    onSelectIndex,
    previewMode,
  } = ctx;

    const items = parseItemList(props.items, ['Start', 'Suche', 'Profil']);
    const activeIdx = Math.max(0, Math.min(items.length - 1, Math.round(value)));
    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-around px-1 select-none"
        style={{
          ...fillStyle,
          color: props.fg,
          borderTop: customBorder ?? '1px solid rgba(0,0,0,0.08)',
          boxShadow: customShadow,
        }}
      >
        {items.map((label: string, idx: number) => {
          const isActive = idx === activeIdx;
          return (
            <div
              key={`${label}-${idx}`}
              onClick={
                previewMode && onSelectIndex
                  ? (e) => {
                      e.stopPropagation();
                      onSelectIndex(idx);
                    }
                  : undefined
              }
              className={`flex-1 flex flex-col items-center justify-center gap-1 py-1 min-w-0 ${
                previewMode ? 'cursor-pointer' : ''
              }`}
            >
              <div
                className="w-12 h-6 rounded-full flex items-center justify-center transition-colors"
                style={{
                  backgroundColor: isActive ? `${props.fg}26` : 'transparent',
                }}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{
                    backgroundColor: isActive ? props.fg : `${props.fg}66`,
                  }}
                />
              </div>
              <span
                className="truncate max-w-full px-1 leading-none"
                style={{
                  fontSize: `${Math.max(10, Math.min(13, props.fontSize || 11))}px`,
                  fontWeight: isActive ? 700 : 500,
                  opacity: isActive ? 1 : 0.72,
                }}
              >
                {resolveText(label)}
              </span>
            </div>
          );
        })}
      </div>,
    );
};
