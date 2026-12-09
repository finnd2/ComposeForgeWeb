import React, { useEffect, useState } from 'react';
import { getCachedMediaDataUrl, isIdbMediaRef, isSafeImageUrl } from '../core/mediaStore';
import type { Element } from '../core/model';
import { interpolateAppStateText, type RuntimePrimitive } from '../core/previewRuntime';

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

function clampRadius(radius: number, w: number, h: number): number {
  return Math.max(0, Math.min(radius, w / 2, h / 2));
}

function parseItemList(raw: string | undefined, fallback: string[]): string[] {
  const list = (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list : fallback;
}

function buildFillStyle(bg: string, bgEnd?: string, angle = 135): React.CSSProperties {
  if (bgEnd && /^#[0-9a-fA-F]{6}$/.test(bgEnd.trim())) {
    return { background: `linear-gradient(${angle}deg, ${bg}, ${bgEnd.trim()})` };
  }
  return { backgroundColor: bg };
}

function buildElevationShadow(elevation?: number, fallback?: string): string | undefined {
  const e = Number(elevation ?? 0);
  if (e <= 0) return fallback;
  const blur = Math.round(e * 2.4);
  const y = Math.max(1, Math.round(e * 0.75));
  const alpha = Math.min(0.32, 0.08 + e * 0.014).toFixed(2);
  return `0 ${y}px ${blur}px rgba(15, 23, 42, ${alpha})`;
}

function buildBorderCss(width?: number, color?: string): string | undefined {
  const w = Number(width ?? 0);
  if (w <= 0) return undefined;
  return `${w}px solid ${color && color.trim() ? color : '#CBD5E1'}`;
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

  if (type === 'text') {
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
  }

  if (type === 'button') {
    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-center select-none overflow-hidden px-2 py-1"
        style={{
          ...fillStyle,
          color: props.fg,
          borderRadius: `${rad}px`,
          fontSize: `${props.fontSize}px`,
          fontWeight: props.bold ? 700 : 500,
          boxShadow: customShadow,
          border: customBorder,
        }}
      >
        <span className="truncate">{text}</span>
      </div>,
    );
  }

  if (type === 'outlined') {
    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-center select-none overflow-hidden px-2 py-1"
        style={{
          border: customBorder ?? `1.5px solid ${props.fg}`,
          color: props.fg,
          borderRadius: `${rad}px`,
          fontSize: `${props.fontSize}px`,
          fontWeight: props.bold ? 700 : 500,
          boxShadow: customShadow,
        }}
      >
        <span className="truncate">{text}</span>
      </div>,
    );
  }

  if (type === 'fab') {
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
  }

  if (type === 'iconbutton') {
    const glyph = props.icon || '★';
    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-center select-none"
        style={{
          ...fillStyle,
          color: props.fg,
          borderRadius: `${rad}px`,
          fontSize: `${props.fontSize || 20}px`,
          fontWeight: 600,
          boxShadow: customShadow,
          border: customBorder,
        }}
      >
        <span className="leading-none">{glyph}</span>
      </div>,
    );
  }

  if (type === 'chip') {
    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-center gap-1.5 px-2.5 select-none overflow-hidden transition-colors"
        style={{
          backgroundColor: checked ? props.bg : 'transparent',
          color: props.fg,
          border: checked ? customBorder ?? '1px solid transparent' : `1px solid ${props.fg}66`,
          borderRadius: `${rad}px`,
          fontSize: `${props.fontSize || 13}px`,
          fontWeight: 500,
        }}
      >
        {checked && (
          <svg width="13" height="13" viewBox="0 0 18 18" fill="none" className="shrink-0">
            <path
              d="M3.5 9.2L7.2 12.8L14.5 5.2"
              stroke={props.fg}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
        <span className="truncate">{text}</span>
      </div>,
    );
  }

  if (type === 'badge') {
    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-center px-2 select-none overflow-hidden"
        style={{
          ...fillStyle,
          color: props.fg,
          borderRadius: `${rad}px`,
          fontSize: `${props.fontSize || 11}px`,
          fontWeight: props.bold ? 700 : 600,
          border: customBorder,
        }}
      >
        <span className="truncate">{text}</span>
      </div>,
    );
  }

  if (type === 'topbar') {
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
  }

  if (type === 'bottombar') {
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
        {items.map((label, idx) => {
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
  }

  if (type === 'radiogroup') {
    const items = parseItemList(props.items, ['Option A', 'Option B', 'Option C']);
    const activeIdx = Math.max(0, Math.min(items.length - 1, Math.round(value)));
    return wrapVisual(
      <div
        className="w-full h-full flex flex-col justify-center gap-2 px-1 select-none overflow-hidden"
        style={{ color: props.fg, fontSize: `${props.fontSize || 14}px` }}
      >
        {items.map((label, idx) => {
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
  }

  if (type === 'listitem') {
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
  }

  if (type === 'column' || type === 'row') {
    const isRow = type === 'row';
    const gap = Math.max(0, Number(props.spacing ?? 8));
    return wrapVisual(
      <div
        className="w-full h-full relative select-none"
        style={{
          ...fillStyle,
          borderRadius: `${rad}px`,
          boxShadow: customShadow,
          border: previewMode
            ? customBorder ?? 'none'
            : customBorder ??
              `1.5px dashed ${isRow ? 'rgba(56,189,248,0.55)' : 'rgba(124,92,255,0.55)'}`,
        }}
      >
        {!previewMode && (
          <span
            className="absolute top-1 left-1.5 font-mono text-[9px] leading-none px-1.5 py-0.5 rounded bg-[#0f1219]/85 pointer-events-none"
            style={{ color: isRow ? '#7dd3fc' : '#c4b5fd' }}
          >
            {isRow ? 'Row' : 'Column'} · {gap}dp
          </span>
        )}
      </div>,
    );
  }

  if (type === 'textfield') {
    if (previewMode && onTextChange) {
      return wrapVisual(
        <input
          type="text"
          value={rawText}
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
  }

  if (type === 'card') {
    return wrapVisual(
      <div
        className="w-full h-full select-none"
        style={{
          ...fillStyle,
          borderRadius: `${rad}px`,
          border: customBorder,
          boxShadow: customShadow ?? '0 1px 3px rgba(0,0,0,0.08)',
        }}
      />,
    );
  }

  if (type === 'image') {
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
  }

  if (type === 'switch') {
    const knobSize = h * (checked ? 0.75 : 0.5);
    const left = checked ? w - knobSize - h * 0.125 : h * 0.2;
    return wrapVisual(
      <div
        className="w-full h-full relative select-none transition-colors"
        style={{
          backgroundColor: checked ? props.fg : '#E6E0E9',
          borderRadius: `${h / 2}px`,
        }}
      >
        <div
          className="absolute rounded-full transition-all"
          style={{
            width: `${knobSize}px`,
            height: `${knobSize}px`,
            left: `${left}px`,
            top: `${(h - knobSize) / 2}px`,
            backgroundColor: checked ? '#FFFFFF' : '#79747E',
          }}
        />
      </div>,
    );
  }

  if (type === 'checkbox') {
    return wrapVisual(
      <div
        className="w-full h-full flex items-center justify-center select-none"
        style={{
          border: `2px solid ${checked ? props.fg : '#49454F'}`,
          backgroundColor: checked ? props.fg : 'transparent',
          borderRadius: '5px',
        }}
      >
        {checked && (
          <svg width={w * 0.7} height={h * 0.7} viewBox="0 0 18 18" fill="none">
            <path
              d="M3.5 9.2L7.2 12.8L14.5 5.2"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>,
    );
  }

  if (type === 'slider') {
    const pct = Math.max(0, Math.min(100, value));
    if (previewMode && onSliderChange) {
      return wrapVisual(
        <div className="w-full h-full flex items-center" onClick={(e) => e.stopPropagation()}>
          <input
            type="range"
            min={0}
            max={100}
            value={pct}
            onChange={(e) => onSliderChange(Number(e.target.value))}
            className="w-full cursor-pointer"
            style={{ accentColor: props.fg }}
          />
        </div>,
      );
    }
    return wrapVisual(
      <div className="w-full h-full relative flex items-center select-none">
        <div className="w-full h-1 rounded-full" style={{ backgroundColor: `${props.fg}3D` }} />
        <div
          className="absolute left-0 h-1 rounded-full"
          style={{ width: `${pct}%`, backgroundColor: props.fg }}
        />
        <div
          className="absolute rounded-full shadow"
          style={{
            width: '20px',
            height: '20px',
            left: `calc(${pct}% - 10px)`,
            backgroundColor: props.fg,
          }}
        />
      </div>,
    );
  }

  if (type === 'divider') {
    return wrapVisual(
      <div
        className="w-full h-full select-none"
        style={{
          ...fillStyle,
          borderRadius: `${rad}px`,
        }}
      />,
    );
  }

  if (type === 'progress') {
    const pct = Math.max(0, Math.min(100, value));
    return wrapVisual(
      <div
        className="w-full h-full relative overflow-hidden select-none"
        style={{
          ...fillStyle,
          borderRadius: `${rad}px`,
          border: customBorder,
        }}
      >
        <div
          className="h-full"
          style={{
            width: `${pct}%`,
            backgroundColor: props.fg,
            borderRadius: `${rad}px`,
          }}
        />
      </div>,
    );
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
