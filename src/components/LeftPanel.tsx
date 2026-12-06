import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Eye,
  EyeOff,
  Search,
  Trash2,
} from 'lucide-react';
import { WIDGET_DEFS } from '../core/registry';
import type { DocumentController } from '../hooks/useDocument';

interface LeftPanelProps {
  doc: DocumentController;
  page: 'palette' | 'layers';
  onPageChange: (page: 'palette' | 'layers') => void;
}

export const LeftPanel: React.FC<LeftPanelProps> = ({ doc, page, onPageChange }) => {
  const [query, setQuery] = useState('');

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const categories = Array.from(new Set(WIDGET_DEFS.map((w) => w.category)));
    return categories
      .map((cat) => ({
        category: cat,
        items: WIDGET_DEFS.filter(
          (w) => w.category === cat && (!q || w.label.toLowerCase().includes(q) || w.type.includes(q)),
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [query]);

  const reversedLayers = useMemo(
    () => [...doc.activeScreen.elements].reverse(),
    [doc.activeScreen.elements],
  );

  const handleLayerClick = (e: React.MouseEvent, id: string) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      if (doc.selection.includes(id)) {
        doc.setSelection(doc.selection.filter((s) => s !== id));
      } else {
        doc.setSelection([...doc.selection, id]);
      }
    } else {
      doc.setSelection([id]);
    }
  };

  const reorderSelected = (where: 'back' | 'backward' | 'forward' | 'front') => {
    for (const id of doc.selection) {
      doc.reorderElement(id, where);
    }
  };

  const toggleHiddenSelected = () => {
    for (const id of doc.selection) {
      const el = doc.activeScreen.elements.find((e) => e.id === id);
      if (el) doc.setProp(id, 'hidden', !el.props.hidden);
    }
  };

  return (
    <aside className="w-[264px] shrink-0 bg-[#12151c] border-r border-[#1d212c] flex flex-col h-full select-none">
      {/* Tabs */}
      <div className="flex border-b border-[#1d212c] bg-[#0f1219] p-1 gap-1">
        <button
          type="button"
          onClick={() => onPageChange('palette')}
          className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            page === 'palette'
              ? 'bg-[#8b5cf6]/20 text-white'
              : 'text-[#8b92a6] hover:text-white hover:bg-[#1c2030]'
          }`}
        >
          Elemente
        </button>
        <button
          type="button"
          onClick={() => onPageChange('layers')}
          className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            page === 'layers'
              ? 'bg-[#8b5cf6]/20 text-white'
              : 'text-[#8b92a6] hover:text-white hover:bg-[#1c2030]'
          }`}
        >
          Ebenen
        </button>
      </div>

      {page === 'palette' ? (
        <div className="flex flex-col flex-1 min-h-0">
          <div className="p-2.5 border-b border-[#1d212c]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#717990] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Element suchen …"
                className="w-full bg-[#0b0d12] border border-[#262b39] focus:border-[#8b5cf6] rounded-md pl-8 pr-2.5 py-1.5 text-xs text-[#d7dae3] placeholder-[#717990] outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-4">
            {grouped.map((group) => (
              <div key={group.category} className="space-y-2">
                <div className="text-[11px] font-semibold text-[#717990] tracking-wide">
                  {group.category}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {group.items.map((wd) => (
                    <button
                      key={wd.type}
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/x-composeforge-widget', wd.type);
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onClick={() => doc.addElementAtCenter(wd.type)}
                      title={`${wd.label} auf den Canvas ziehen oder klicken`}
                      className="min-h-[48px] bg-[#171c28] border border-[#272e40] hover:border-[#8b5cf6] hover:bg-[#211d35] hover:text-white rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#d7dae3] transition-colors cursor-grab active:cursor-grabbing flex flex-col justify-between"
                    >
                      <span className="truncate">{wd.label}</span>
                      <span className="text-[10px] text-[#717990] font-mono tabular-nums">
                        {wd.w}×{wd.h}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}

            <div className="bg-[#151a25] border border-dashed border-[#30374a] rounded-lg p-2.5 text-[11px] text-[#8b92a6] leading-relaxed">
              Tipp: Klicken fügt ein Element in der Mitte ein. Ziehen positioniert es direkt auf dem Canvas.
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col flex-1 min-h-0 p-2.5 gap-2.5">
          <div className="text-[11px] text-[#8b92a6] leading-snug">
            <span className="text-[#d7dae3] font-medium">{doc.activeScreen.name}</span> · oben = Vordergrund. Strg/Shift für Mehrfachauswahl.
          </div>

          <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
            {reversedLayers.length === 0 ? (
              <div className="text-xs text-[#717990] py-6 text-center">
                Noch keine Elemente auf diesem Screen.
              </div>
            ) : (
              reversedLayers.map((el) => {
                const selected = doc.selection.includes(el.id);
                const hidden = Boolean(el.props.hidden);
                return (
                  <button
                    key={el.id}
                    type="button"
                    onClick={(e) => handleLayerClick(e, el.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-left text-xs transition-colors ${
                      selected
                        ? 'bg-[#8b5cf6]/25 text-white border border-[#8b5cf6]/50'
                        : 'text-[#d7dae3] hover:bg-[#1c2030] border border-transparent'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className={`truncate font-medium ${hidden ? 'opacity-50 line-through' : ''}`}>
                        {el.name}
                      </div>
                      <div className="text-[10px] text-[#8b92a6] truncate">
                        {el.type}
                        {hidden ? ' · versteckt' : ''}
                      </div>
                    </div>
                    {hidden && <EyeOff className="w-3.5 h-3.5 text-[#717990] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          {/* Layer reorder controls */}
          <div className="space-y-1.5 pt-2 border-t border-[#1d212c]">
            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                disabled={doc.selection.length === 0}
                onClick={() => reorderSelected('back')}
                title="Ganz hinten"
                className="flex items-center justify-center py-1.5 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] disabled:opacity-40 rounded-md text-[#d7dae3]"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={doc.selection.length === 0}
                onClick={() => reorderSelected('backward')}
                title="Nach hinten"
                className="flex items-center justify-center py-1.5 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] disabled:opacity-40 rounded-md text-[#d7dae3]"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={doc.selection.length === 0}
                onClick={() => reorderSelected('forward')}
                title="Nach vorne"
                className="flex items-center justify-center py-1.5 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] disabled:opacity-40 rounded-md text-[#d7dae3]"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={doc.selection.length === 0}
                onClick={() => reorderSelected('front')}
                title="Ganz vorne"
                className="flex items-center justify-center py-1.5 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] disabled:opacity-40 rounded-md text-[#d7dae3]"
              >
                <ArrowUpToLine className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={doc.selection.length === 0}
                onClick={toggleHiddenSelected}
                className="flex items-center justify-center gap-1.5 py-1.5 px-2 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] disabled:opacity-40 rounded-md text-[11px] text-[#d7dae3] whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5" />
                Sichtbar
              </button>
              <button
                type="button"
                disabled={doc.selection.length === 0}
                onClick={doc.deleteSelected}
                className="flex items-center justify-center gap-1.5 py-1.5 px-2 bg-[#1c2030] border border-[#2a3042] hover:border-rose-500/70 hover:text-rose-300 disabled:opacity-40 rounded-md text-[11px] text-[#d7dae3] whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Löschen
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
