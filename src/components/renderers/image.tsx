/** Rendered face for the `image` widget. Extracted verbatim from WidgetRenderer. */
import React from 'react';
import type { WidgetFace } from './types';
import { isIdbMediaRef, isSafeImageUrl } from '../../core/mediaStore';

export const ImageFace: WidgetFace = (ctx) => {
  const {
    w,
    h,
    props,
    element,
    text,
    rad,
    fillStyle,
    customShadow,
    customBorder,
    wrapVisual,
    resolvedMediaSrc,
    imgError,
    setImgError,
  } = ctx;

    const canRenderImg =
      Boolean(resolvedMediaSrc) &&
      !isIdbMediaRef(resolvedMediaSrc) &&
      isSafeImageUrl(resolvedMediaSrc) &&
      !imgError;

    if (canRenderImg && resolvedMediaSrc) {
      return wrapVisual(
        <img
          src={resolvedMediaSrc}
          alt={element.name}
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setImgError(true)}
          className="w-full h-full object-cover select-none"
          style={{
            borderRadius: `${rad}px`,
            backgroundColor: props.bg,
            border: customBorder,
            boxShadow: customShadow,
          }}
        />,
      );
    }
    return wrapVisual(
      <div
        className="w-full h-full flex flex-col items-center justify-center gap-1 select-none px-2 text-center"
        style={{
          ...fillStyle,
          borderRadius: `${rad}px`,
          color: props.fg,
          border: customBorder,
          boxShadow: customShadow,
        }}
      >
        <svg width="28" height="24" viewBox="0 0 28 24" fill="none">
          <rect x="2" y="2" width="24" height="20" rx="3" stroke={props.fg} strokeWidth="2" />
          <circle cx="9.5" cy="8.5" r="2" fill={props.fg} />
          <path
            d="M4 18l6-6 4 4 4-4 6 6"
            stroke={props.fg}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {imgError && (
          <span className="text-[10px] opacity-75 leading-tight">Bild nicht ladbar</span>
        )}
      </div>,
    );
};
