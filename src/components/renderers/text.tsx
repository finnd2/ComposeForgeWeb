/** Rendered face for the `text` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';

export const TextFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    text,
    wrapVisual,
  } = ctx;

    const justify =
      props.align === 'center' ? 'center' : props.align === 'right' ? 'flex-end' : 'flex-start';
    return wrapVisual(
      <div
        className="w-full h-full flex items-center select-none overflow-hidden"
        style={{
          justifyContent: justify,
          color: props.fg,
          fontSize: `${props.fontSize}px`,
          fontWeight: props.bold ? 700 : 400,
          textAlign: props.align,
          lineHeight: 1.25,
        }}
      >
        <span className="w-full break-words">{text}</span>
      </div>,
    );
};
