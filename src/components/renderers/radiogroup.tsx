/** Rendered face for the `radiogroup` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';
import { parseItemList } from './helpers';

export const RadiogroupFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    text,
    value,
    wrapVisual,
    resolveText,
    onSelectIndex,
    previewMode,
  } = ctx;

    const items = parseItemList(props.items, ['Option A', 'Option B', 'Option C']);
    const activeIdx = Math.max(0, Math.min(items.length - 1, Math.round(value)));
    return wrapVisual(
      <div
        className="w-full h-full flex flex-col justify-center gap-2 px-1 select-none overflow-hidden"
        style={{ color: props.fg, fontSize: `${props.fontSize || 14}px` }}
      >
        {items.map((label: string, idx: number) => {
          const isSelected = idx === activeIdx;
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
              className={`flex items-center gap-2.5 min-w-0 ${
                previewMode ? 'cursor-pointer' : ''
              }`}
            >
              <span
                className="w-[18px] h-[18px] rounded-full flex items-center justify-center shrink-0"
                style={{
                  border: `2px solid ${isSelected ? props.fg : '#79747E'}`,
                }}
              >
                {isSelected && (
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: props.fg }}
                  />
                )}
              </span>
              <span className="truncate text-[#1C1B1F]">{resolveText(label)}</span>
            </div>
          );
        })}
      </div>,
    );
};
