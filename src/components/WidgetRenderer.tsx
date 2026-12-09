import React, { useEffect, useState } from 'react';
import { getCachedMediaDataUrl } from '../core/mediaStore';
import type { Element } from '../core/model';
import { interpolateAppStateText, type RuntimePrimitive } from '../core/previewRuntime';
import { RENDERERS } from './renderers';
import {
  buildBorderCss,
  buildElevationShadow,
  buildFillStyle,
  clampRadius,
} from './renderers/helpers';

interface WidgetRendererProps {
  element: Element;
  interactiveText?: string;
  interactiveChecked?: boolean;
  interactiveValue?: number;
  onTextChange?: (val: string) => void;
  onSliderChange?: (val: number) => void;
  onSelectIndex?: (idx: number) => void;
  sharedStateValues?: Record<string, RuntimePrimitive>;
  mediaVersion?: number;
  previewMode?: boolean;
}

export const WidgetRenderer: React.FC<WidgetRendererProps> = ({
  element,
  interactiveText,
  interactiveChecked,
  interactiveValue,
  onTextChange,
  onSliderChange,
  onSelectIndex,
  sharedStateValues,
  mediaVersion = 0,
  previewMode = false,
}) => {
  const { type, w, h, props } = element;
  const rawText = interactiveText !== undefined ? interactiveText : props.text;
  const resolveText = (str: string) =>
    sharedStateValues ? interpolateAppStateText(str, sharedStateValues) : str;
  const text = resolveText(rawText);
  const subtitle = resolveText(props.subtitle ?? '');
  const trailing = resolveText(props.trailing ?? '');
  const checked = interactiveChecked !== undefined ? interactiveChecked : props.checked;
  const value = interactiveValue !== undefined ? interactiveValue : props.value;
  const rad = clampRadius(props.radius, w, h);
  const fillStyle = buildFillStyle(props.bg, props.bgEnd, Number(props.gradientAngle ?? 135));
  const customShadow = buildElevationShadow(props.elevation);
  const customBorder = buildBorderCss(props.borderWidth, props.borderColor);
  const baseOpacity = props.opacity !== undefined ? Math.max(0, Math.min(1, Number(props.opacity) / 100)) : 1;
  const baseRotation = Number(props.rotation ?? 0);

  const wrapVisual = (node: React.ReactNode) => {
    if (baseOpacity === 1 && baseRotation === 0) return node;
    return (
      <div
        className="w-full h-full"
        style={{
          opacity: baseOpacity,
          transform: baseRotation !== 0 ? `rotate(${baseRotation}deg)` : undefined,
        }}
      >
        {node}
      </div>
    );
  };

  const resolvedMediaSrc = type === 'image' ? getCachedMediaDataUrl(props.src) : null;
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [resolvedMediaSrc, mediaVersion]);

  // Widget faces live in ./renderers — one file per widget, registered in an explicit map so the
  // renderer-coverage test can prove every catalog type has one. Unknown types fall through to the
  // plugin/custom fallback below, which is a *deliberate* affordance for plugin widgets, not an
  // accident of a forgotten branch.
  const face = RENDERERS[type];
  if (face) {
    return face({
      element,
      type,
      w,
      h,
      props,
      text,
      subtitle,
      trailing,
      interactiveText,
      interactiveChecked,
      interactiveValue,
      onTextChange,
      onSliderChange,
      onSelectIndex,
      previewMode,
      checked,
      value,
      rad,
      fillStyle,
      customShadow,
      customBorder,
      baseOpacity,
      baseRotation,
      wrapVisual,
      resolveText,
      resolvedMediaSrc,
      imgError,
      setImgError,
    });
  }

  // Plugin-contributed or custom widget fallback
  return wrapVisual(
    <div
      className="w-full h-full flex flex-col items-center justify-center px-2 text-center select-none overflow-hidden"
      style={{
        ...fillStyle,
        color: props.fg || '#1C1B1F',
        borderRadius: `${rad}px`,
        border: customBorder ?? '1px solid rgba(103,80,164,0.35)',
        boxShadow: customShadow,
      }}
    >
      <span className="text-xs font-semibold truncate max-w-full">{text || type}</span>
      <span className="text-[9px] font-mono opacity-65 truncate max-w-full">Plugin · {type}</span>
    </div>,
  );
};
