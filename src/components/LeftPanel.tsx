import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  CheckSquare,
  CircleDot,
  Columns2,
  Eye,
  EyeOff,
  Image,
  LayoutList,
  Minus,
  Navigation,
  PanelTop,
  PlusCircle,
  Puzzle,
  RectangleHorizontal,
  Rows2,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Tag,
  ToggleRight,
  Trash2,
  Type,
  TextCursorInput,
} from 'lucide-react';
import { buildContainerMembership } from '../core/model';
import { getEnabledPluginWidgets } from '../core/plugins';
import { WIDGET_DEFS } from '../core/registry';
import type { DocumentController } from '../hooks/useDocument';

interface LeftPanelProps {
  doc: DocumentController;
  page: 'palette' | 'layers';
  onPageChange: (page: 'palette' | 'layers') => void;
}

const WIDGET_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  text: Type,
  button: RectangleHorizontal,
  outlined: RectangleHorizontal,
  fab: PlusCircle,
  iconbutton: Sparkles,
  chip: Tag,
  badge: Tag,
  textfield: TextCursorInput,
  switch: ToggleRight,
  checkbox: CheckSquare,
  radiogroup: CircleDot,
  slider: SlidersHorizontal,
  card: Square,
  column: Rows2,
  row: Columns2,
  listitem: LayoutList,
  topbar: PanelTop,
  bottombar: Navigation,
  image: Image,
  divider: Minus,
  progress: Activity,
};

const CATEGORY_SHORT_LABELS: Record<string, string> = {
  Alle: 'Alle',
  'Text & Eingabe': 'Text',
  Aktionen: 'Aktionen',
  Auswahl: 'Auswahl',
  'Container & Medien': 'Medien',
  'Layout-Container': 'Layout',
  'Navigation & Struktur': 'Navigation',
};

interface PaletteItem {
  type: string;
  label: string;
  category: string;
  w: number;
  h: number;
  isPlugin?: boolean;
}

export const LeftPanel: React.FC<LeftPanelProps> = ({ doc, page, onPageChange }) => {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('Alle');

  const allItems = useMemo<PaletteItem[]>(() => {
    const core: PaletteItem[] = WIDGET_DEFS.map((w) => ({
      type: w.type,
      label: w.label,
      category: w.category,
      w: w.w,
      h: w.h,
    }));
    const pluginItems: PaletteItem[] = getEnabledPluginWidgets(doc.project.plugins).map((pw) => ({
      type: pw.type,
      label: pw.label,
      category: pw.category || 'Plugins',
      w: pw.w,
      h: pw.h,
      isPlugin: true,
    }));
    return [...core, ...pluginItems];
  }, [doc.project.plugins]);

  const categories = useMemo(
    () => ['Alle', ...Array.from(new Set(allItems.map((w) => w.category)))],
    [allItems],
  );

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const visibleCats =
      activeCategory === 'Alle'
        ? Array.from(new Set(allItems.map((w) => w.category)))
        : [activeCategory];

    return visibleCats
      .map((cat) => ({
        category: cat,
        items: allItems.filter(
          (w) =>
            w.category === cat &&
            (!q ||
              w.label.toLowerCase().includes(q) ||
              w.type.toLowerCase().includes(q) ||
              w.category.toLowerCase().includes(q)),
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [allItems, query, activeCategory]);

  const reversedLayers = useMemo(
    () => [...doc.activeScreen.elements].reverse(),
    [doc.activeScreen.elements],
  );

  const childToContainerName = useMemo(() => {
    const map = new Map<string, string>();
    const membership = buildContainerMembership(doc.activeScreen);
    const byId = new Map(doc.activeScreen.elements.map((e) => [e.id, e]));
    for (const [containerId, children] of membership.entries()) {
      const container = byId.get(containerId);
      if (!container) continue;
      for (const ch of children) {
        map.set(ch.id, container.name);
      }
    }
    return map;
  }, [doc.activeScreen]);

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
          Ebenen ({doc.activeScreen.elements.length})
        </button>
      </div>

      {page === 'palette' ? (
        <div className="flex flex-col flex-1 min-h-0">
          <div className="p-2.5 border-b border-[#1d212c] space-y-2">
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

            {/* Category Filter Strip */}
            <div className="flex flex-wrap gap-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  title={cat}
                  onClick={() => setActiveCategory(cat)}
                  className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                    activeCategory === cat
                      ? 'bg-[#8b5cf6]/25 text-white border border-[#8b5cf6]/50'
                      : 'text-[#8b92a6] hover:text-white hover:bg-[#1c2030] border border-transparent'
                  }`}
                >
                  {CATEGORY_SHORT_LABELS[cat] ?? cat}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-4">
            {grouped.length === 0 ? (
              <div className="text-xs text-[#717990] text-center py-6">
                Kein Element für „{query}“ gefunden.
              </div>
            ) : (
              grouped.map((group) => (
                <div key={group.category} className="space-y-2">
                  <div className="text-[11px] font-semibold text-[#717990] tracking-wide">
                    {group.category}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {group.items.map((wd) => {
                      const Icon = wd.isPlugin ? Puzzle : WIDGET_ICONS[wd.type] ?? Square;
                      return (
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
                          className="min-h-[50px] bg-[#171c28] border border-[#272e40] hover:border-[#8b5cf6] hover:bg-[#211d35] hover:text-white rounded-lg px-2 py-1.5 text-left text-xs font-medium text-[#d7dae3] transition-colors cursor-grab active:cursor-grabbing flex flex-col justify-between gap-1"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Icon className="w-3.5 h-3.5 text-[#c4b5fd] shrink-0" />
                            <span className="truncate">{wd.label}</span>
                          </div>
                          <span className="text-[10px] text-[#717990] font-mono tabular-nums">
                            {wd.w}×{wd.h}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}

            <div className="bg-[#151a25] border border-dashed border-[#30374a] rounded-lg p-2.5 text-[11px] text-[#8b92a6] leading-relaxed">
              Tipp: Klicken fügt ein Element mittig ein. Elemente in einen <span className="text-[#c4b5fd]">Column</span>- oder <span className="text-[#7dd3fc]">Row</span>-Container ziehen, um Compose-Stacks zu bilden.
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
                const parentContainer = childToContainerName.get(el.id);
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
                        {parentContainer ? ` · in ${parentContainer}` : ''}
                        {el.visibleWhen ? ` · if ${el.visibleWhen}` : ''}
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
