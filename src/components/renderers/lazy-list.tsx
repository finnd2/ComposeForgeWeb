/**
 * Lazy list face.
 *
 * The studio renders the *item template* plus a hint about how many rows the bound collection holds,
 * because the designer is designing one row, not a fixed screen of rows. The generated app renders a
 * real `LazyColumn` (see `emitLazyList`), so the canvas is honest about what is variable.
 */
import React from 'react';
import type { WidgetFace } from './types';

export const LazyListFace: WidgetFace = ({
  props,
  text,
  rad,
  fillStyle,
  customBorder,
  customShadow,
  wrapVisual,
  renderComponentById,
}) => {
  const rows = [0, 1, 2, 3];
  const rowComponentId = String(props.itemComponentId ?? '');
  return wrapVisual(
    <div
      className="w-full h-full flex flex-col overflow-hidden select-none"
      style={{
        ...fillStyle,
        borderRadius: `${rad}px`,
        border: customBorder ?? '1px dashed rgba(124,92,255,0.45)',
        boxShadow: customShadow,
        color: props.fg,
      }}
    >
      {rows.map((i) => (
        <div
          key={i}
          className="flex-1 flex items-center px-2 border-b border-black/5 last:border-b-0"
          style={{ opacity: i === 0 ? 1 : 0.55 }}
        >
          {rowComponentId && renderComponentById ? (
            <div className="w-full">
              {renderComponentById(rowComponentId, { text0: text || 'Eintrag' })}
            </div>
          ) : (
            <span className="text-xs truncate" style={{ fontSize: `${props.fontSize}px` }}>
              {text || 'Eintrag'}
            </span>
          )}
        </div>
      ))}
      <div className="px-2 py-0.5 text-[9px] font-mono opacity-60">
        LazyColumn · {props.bind || 'nicht gebunden'}
        {rowComponentId ? ' · Vorlage pro Zeile' : ''}
      </div>
    </div>,
  );
};
