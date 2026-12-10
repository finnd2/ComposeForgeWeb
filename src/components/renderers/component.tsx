/**
 * Component instance face.
 *
 * An instance is not a widget — it renders its master's subtree with this instance's overrides. The
 * studio could not resolve that from a face alone (no access to the project), so `WidgetRenderer`
 * intercepts `type === 'component'` and renders this component around the recursive children. This
 * face is the *fallback*: an instance whose template is missing must say so instead of showing an
 * empty rectangle that looks like a styling bug.
 */
import React from 'react';
import type { WidgetFace } from './types';

export const ComponentFace: WidgetFace = ({ element, wrapVisual }) => {
  const componentId = String(element.props.componentId ?? '');
  return wrapVisual(
    <div
      className="w-full h-full flex flex-col items-center justify-center gap-1 select-none px-2 text-center"
      style={{
        border: componentId
          ? '1px dashed rgba(124,92,255,0.6)'
          : '1px dashed rgba(255,107,107,0.8)',
        borderRadius: 6,
        background: componentId ? 'rgba(124,92,255,0.08)' : 'rgba(255,107,107,0.08)',
      }}
    >
      <span className="text-[10px] font-mono uppercase tracking-wide opacity-70">Komponente</span>
      <span className="text-xs font-semibold truncate max-w-full">{element.name}</span>
      {!componentId && (
        <span className="text-[9px] text-[#ff8f8f] leading-tight">Vorlage fehlt</span>
      )}
    </div>,
  );
};
