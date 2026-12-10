/** Rendered face for the `textfield` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const TextfieldFace: WidgetFace = (ctx) => {
  const {
    type,
    w,
    h,
    props,
    text,
    value,
    rad,
    customBorder,
    wrapVisual,
    onTextChange,
    previewMode,
  } = ctx;

    if (previewMode && onTextChange) {
      return wrapVisual(
        <input
          type="text"
          value={props.text}
          onChange={(e) => onTextChange(e.target.value)}
          placeholder={props.placeholder}
          onClick={(e) => e.stopPropagation()}
          className="w-full h-full bg-transparent outline-none px-4 text-[14px]"
          style={{
            border: customBorder ?? `1px solid ${props.fg}99`,
            borderRadius: `${rad}px`,
            color: '#1C1B1F',
          }}
        />,
      );
    }
    return wrapVisual(
      <div
        className="w-full h-full flex items-center px-4 select-none overflow-hidden"
        style={{
          border: customBorder ?? `1px solid ${props.fg}99`,
          borderRadius: `${rad}px`,
          color: `${props.fg}B3`,
          fontSize: '14px',
        }}
      >
        <span className="truncate">{props.placeholder}</span>
      </div>,
    );
};
