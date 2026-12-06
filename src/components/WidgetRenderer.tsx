import React from 'react';
import type { Element } from '../core/model';

interface WidgetRendererProps {
  element: Element;
  interactiveText?: string;
  interactiveChecked?: boolean;
  interactiveValue?: number;
  onTextChange?: (val: string) => void;
  onSliderChange?: (val: number) => void;
  previewMode?: boolean;
}

function clampRadius(radius: number, w: number, h: number): number {
  return Math.max(0, Math.min(radius, w / 2, h / 2));
}

export const WidgetRenderer: React.FC<WidgetRendererProps> = ({
  element,
  interactiveText,
  interactiveChecked,
  interactiveValue,
  onTextChange,
  onSliderChange,
  previewMode = false,
}) => {
  const { type, w, h, props } = element;
  const text = interactiveText !== undefined ? interactiveText : props.text;
  const checked = interactiveChecked !== undefined ? interactiveChecked : props.checked;
  const value = interactiveValue !== undefined ? interactiveValue : props.value;
  const rad = clampRadius(props.radius, w, h);

  if (type === 'text') {
    const justify =
      props.align === 'center' ? 'center' : props.align === 'right' ? 'flex-end' : 'flex-start';
    return (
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
      </div>
    );
  }

  if (type === 'button') {
    return (
      <div
        className="w-full h-full flex items-center justify-center select-none overflow-hidden px-2 py-1"
        style={{
          backgroundColor: props.bg,
          color: props.fg,
          borderRadius: `${rad}px`,
          fontSize: `${props.fontSize}px`,
          fontWeight: props.bold ? 700 : 500,
        }}
      >
        <span className="truncate">{text}</span>
      </div>
    );
  }

  if (type === 'outlined') {
    return (
      <div
        className="w-full h-full flex items-center justify-center select-none overflow-hidden px-2 py-1"
        style={{
          border: `1.5px solid ${props.fg}`,
          color: props.fg,
          borderRadius: `${rad}px`,
          fontSize: `${props.fontSize}px`,
          fontWeight: props.bold ? 700 : 500,
        }}
      >
        <span className="truncate">{text}</span>
      </div>
    );
  }

  if (type === 'fab') {
    return (
      <div
        className="w-full h-full flex items-center justify-center select-none shadow-md"
        style={{
          backgroundColor: props.bg,
          color: props.fg,
          borderRadius: '16px',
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
      </div>
    );
  }

  if (type === 'textfield') {
    if (previewMode && onTextChange) {
      return (
        <input
          type="text"
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          placeholder={props.placeholder}
          onClick={(e) => e.stopPropagation()}
          className="w-full h-full bg-transparent outline-none px-4 text-[14px]"
          style={{
            border: `1px solid ${props.fg}99`,
            borderRadius: `${rad}px`,
            color: '#1C1B1F',
          }}
        />
      );
    }
    return (
      <div
        className="w-full h-full flex items-center px-4 select-none overflow-hidden"
        style={{
          border: `1px solid ${props.fg}99`,
          borderRadius: `${rad}px`,
          color: `${props.fg}B3`,
          fontSize: '14px',
        }}
      >
        <span className="truncate">{props.placeholder}</span>
      </div>
    );
  }

  if (type === 'card') {
    return (
      <div
        className="w-full h-full select-none"
        style={{
          backgroundColor: props.bg,
          borderRadius: `${rad}px`,
          boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
        }}
      />
    );
  }

  if (type === 'image') {
    if (props.src && (props.src.startsWith('data:') || props.src.startsWith('http'))) {
      return (
        <img
          src={props.src}
          alt={element.name}
          referrerPolicy="no-referrer"
          draggable={false}
          className="w-full h-full object-cover select-none"
          style={{
            borderRadius: `${rad}px`,
            backgroundColor: props.bg,
          }}
        />
      );
    }
    return (
      <div
        className="w-full h-full flex flex-col items-center justify-center gap-1 select-none"
        style={{
          backgroundColor: props.bg,
          borderRadius: `${rad}px`,
          color: props.fg,
        }}
      >
        <svg width="28" height="24" viewBox="0 0 28 24" fill="none">
          <rect x="2" y="2" width="24" height="20" rx="3" stroke={props.fg} strokeWidth="2" />
          <circle cx="9.5" cy="8.5" r="2" fill={props.fg} />
          <path d="M4 18l6-6 4 4 4-4 6 6" stroke={props.fg} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    );
  }

  if (type === 'switch') {
    const knobSize = h * (checked ? 0.75 : 0.5);
    const left = checked ? w - knobSize - h * 0.125 : h * 0.2;
    return (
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
      </div>
    );
  }

  if (type === 'checkbox') {
    return (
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
      </div>
    );
  }

  if (type === 'slider') {
    const pct = Math.max(0, Math.min(100, value));
    if (previewMode && onSliderChange) {
      return (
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
        </div>
      );
    }
    return (
      <div className="w-full h-full relative flex items-center select-none">
        <div
          className="w-full h-1 rounded-full"
          style={{ backgroundColor: `${props.fg}3D` }}
        />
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
      </div>
    );
  }

  if (type === 'divider') {
    return (
      <div
        className="w-full h-full select-none"
        style={{
          backgroundColor: props.bg,
          borderRadius: `${rad}px`,
        }}
      />
    );
  }

  if (type === 'progress') {
    const pct = Math.max(0, Math.min(100, value));
    return (
      <div
        className="w-full h-full relative overflow-hidden select-none"
        style={{
          backgroundColor: props.bg,
          borderRadius: `${rad}px`,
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
      </div>
    );
  }

  return (
    <div className="w-full h-full border border-dashed border-rose-500 flex items-center justify-center text-[11px] text-rose-400">
      {type}
    </div>
  );
};
