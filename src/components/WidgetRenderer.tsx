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
  /** Component library, needed to render instances. */
  components?: import('../core/model').ComponentDef[];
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
  components,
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

  /**
   * A component instance renders its master's subtree with this instance's overrides.
   *
   * This has to happen here rather than inside a face, because a face deliberately has no access to
   * the project (that keeps faces pure and testable). The instance is the one case that needs the
   * document, so the interception lives at the boundary.
   */
  const renderComponentById = (componentId: string, overrides: Record<string, string>): React.ReactNode => {
    const def = components?.find((c) => c.id === componentId);
    if (!def) return null;
    return (
      <div className="relative w-full h-full" style={{ border: '1px dashed rgba(124,92,255,0.4)' }}>
        {def.elements.map((child) => {
          // Overrides win over the master's baked value — this is exactly what the generated app does
          // with `prop_<elementId>`, so preview and export agree. `overrides` carries the list row's
          // value for the first overridable element.
          const ovIdx = def.overridable.indexOf(child.id);
          const overrideValue =
            overrides[child.id] ??
            (ovIdx >= 0 ? overrides[`${child.type === 'image' ? 'image' : 'text'}${ovIdx}`] : undefined) ??
            (typeof props[`prop_${child.id}`] === 'string' && props[`prop_${child.id}`]
              ? String(props[`prop_${child.id}`])
              : undefined);
          const overridePatch = overrideValue
            ? child.type === 'image'
              ? { src: overrideValue }
              : { text: overrideValue }
            : {};
          return (
            <div
              key={child.id}
              style={{
                position: 'absolute',
                left: `${child.x}px`,
                top: `${child.y}px`,
                width: `${child.w}px`,
                height: `${child.h}px`,
              }}
            >
              <WidgetRenderer
                element={{
                  ...child,
                  props: { ...child.props, ...overridePatch },
                }}
                previewMode={previewMode}
                mediaVersion={mediaVersion}
                sharedStateValues={sharedStateValues}
                onTextChange={onTextChange}
                onSliderChange={onSliderChange}
                onSelectIndex={onSelectIndex}
                components={components}
              />
            </div>
          );
        })}
      </div>
    );
  };

  if (type === 'component') {
    const def = components?.find((c) => c.id === String(props.componentId ?? ''));
    if (def) return wrapVisual(renderComponentById(def.id, {}));
  }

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
      renderComponentById,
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
