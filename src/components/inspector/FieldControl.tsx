/**
 * One inspector field, rendered from metadata.
 *
 * This component is the *only* place that knows which React control corresponds to a
 * `FieldEditor`. It has no knowledge of widget types — that is the whole point: adding a widget used
 * to require editing an `element.type === …` ladder in `InspectorPanel`, and forgetting produced a
 * field that silently rendered as the wrong control.
 *
 * Everything it needs comes from `core/fieldMeta.ts` (kind, bounds, options) and from the widget's
 * own `fieldEditors`/`fieldOptions` declarations.
 */
import React from 'react';
import { editorFor, fieldDef, optionsFor, type FieldMetaSource } from '../../core/fieldMeta';
import { inputCls } from './sections';

/**
 * Glyphs offered by the icon editor. A fixed palette, not a free-text picker, because an icon is
 * emitted into Kotlin as a string literal and arbitrary glyphs render inconsistently across fonts.
 */
const QUICK_ICONS = ['←', '☰', '+', '★', '♥', '✓', '✕', '⚙', '⋮', '›'];

const MAX_NUMBER = 200;

export interface FieldControlProps {
  /** The widget whose declaration decides the control. */
  widget: FieldMetaSource;
  /** The element being edited (also carries the current value). */
  props: Record<string, unknown>;
  fieldKey: string;
  themeSwatches: Array<{ label: string; color: string }>;
  onChange: (key: string, value: unknown) => void;
  /** Rendered above the control for the `asset` editor (image picker lives in the panel). */
  renderAsset?: (key: string) => React.ReactNode;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/** The number of labels in an `items` value — the bound for an index editor. */
export function itemCount(items: string | undefined): number {
  const parts = String(items ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length;
}

export const FieldControl: React.FC<FieldControlProps> = ({
  widget,
  props,
  fieldKey,
  themeSwatches,
  onChange,
  renderAsset,
}) => {
  const value = props[fieldKey];
  const editor = editorFor(widget, fieldKey);
  const bounds = optionsFor(widget, fieldKey);
  const def = fieldDef(fieldKey);

  switch (editor) {
    case 'text':
    case 'multiline':
      return (
        <input
          type="text"
          value={String(value ?? '')}
          placeholder={def?.hint ?? ''}
          onChange={(e) => onChange(fieldKey, e.target.value)}
          className={inputCls}
        />
      );

    case 'list':
      return (
        <input
          type="text"
          value={String(value ?? '')}
          placeholder={def?.hint ?? 'A,B,C'}
          onChange={(e) => onChange(fieldKey, e.target.value)}
          className={inputCls}
        />
      );

    case 'number': {
      const min = bounds.min ?? 0;
      const max = bounds.max ?? MAX_NUMBER;
      return (
        <input
          type="number"
          min={min}
          max={max}
          value={Number(value ?? 0)}
          onChange={(e) => onChange(fieldKey, clamp(Number(e.target.value) || 0, min, max))}
          className={`${inputCls} font-mono tabular-nums`}
        />
      );
    }

    case 'boolean':
      return (
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(fieldKey, e.target.checked)}
          className="accent-[#8b5cf6]"
        />
      );

    case 'range': {
      const min = bounds.min ?? 0;
      const max = bounds.max ?? 100;
      return (
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={min}
            max={max}
            value={Number(value ?? min)}
            onChange={(e) => onChange(fieldKey, Number(e.target.value))}
            className="flex-1 accent-[#8b5cf6]"
          />
          <span className="text-[11px] font-mono tabular-nums text-[#8b92a6] w-7 text-right">
            {Number(value ?? min)}
          </span>
        </div>
      );
    }

    case 'index': {
      // An index is bounded by the widget's own label count, so the two fields cannot disagree:
      // edit `items` and the bound moves with it. With no labels there is no index to pick.
      const count = itemCount(props.items as string | undefined);
      const maxIdx = Math.max(0, count - 1);
      if (count === 0) {
        return (
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              value={0}
              disabled
              className={`${inputCls} font-mono tabular-nums opacity-50`}
            />
            <span className="text-[10px] text-[#717990] shrink-0">keine Einträge</span>
          </div>
        );
      }
      return (
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            min={0}
            max={maxIdx}
            value={clamp(Number(value ?? 0), 0, maxIdx)}
            onChange={(e) => onChange(fieldKey, clamp(Number(e.target.value) || 0, 0, maxIdx))}
            className={`${inputCls} font-mono tabular-nums`}
          />
          <span className="text-[10px] text-[#717990] shrink-0">
            von {count} {count === 1 ? 'Eintrag' : 'Einträgen'}
          </span>
        </div>
      );
    }

    case 'select': {
      const options = bounds.options ?? [];
      return (
        <select
          value={String(value ?? options[0]?.value ?? '')}
          onChange={(e) => onChange(fieldKey, e.target.value)}
          className={inputCls}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    }

    case 'icon':
      return (
        <div className="space-y-1.5">
          <input
            type="text"
            value={String(value ?? '')}
            onChange={(e) => onChange(fieldKey, e.target.value)}
            className={inputCls}
          />
          <div className="flex flex-wrap gap-1">
            {QUICK_ICONS.map((glyph) => (
              <button
                key={glyph}
                type="button"
                onClick={() => onChange(fieldKey, glyph)}
                className={`w-6 h-6 rounded text-xs flex items-center justify-center border transition-colors ${
                  String(value ?? '') === glyph
                    ? 'bg-[#8b5cf6]/25 border-[#8b5cf6] text-white'
                    : 'bg-[#0b0d12] border-[#262b39] text-[#9aa3b8] hover:text-white'
                }`}
              >
                {glyph}
              </button>
            ))}
          </div>
        </div>
      );

    case 'asset':
      return <>{renderAsset ? renderAsset(fieldKey) : null}</>;

    case 'color':
    default: {
      const hex = String(value ?? '#4F46E5');
      return (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={/^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#4F46E5'}
              onChange={(e) => onChange(fieldKey, e.target.value.toUpperCase())}
              className="w-7 h-7 rounded bg-transparent border border-[#242b3d] cursor-pointer shrink-0"
            />
            <input
              type="text"
              value={hex}
              onChange={(e) => onChange(fieldKey, e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            {themeSwatches.map((swatch) => (
              <button
                key={swatch.label}
                type="button"
                title={`Theme: ${swatch.label} (${swatch.color})`}
                onClick={() => onChange(fieldKey, swatch.color.toUpperCase())}
                className="w-4 h-4 rounded-sm border border-white/20 hover:scale-110 transition-transform"
                style={{ backgroundColor: swatch.color }}
              />
            ))}
          </div>
        </div>
      );
    }
  }
};
