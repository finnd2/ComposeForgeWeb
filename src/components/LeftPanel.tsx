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
  Boxes,
} from 'lucide-react';
import { buildContainerMembership } from '../core/model';
import { hasAnyAnimation } from '../core/motion';
import { getEnabledPluginWidgets } from '../core/plugins';
import { WIDGET_DEFS } from '../core/registry';
import { SCREEN_SNIPPET_META } from '../core/templates';
import { presetCategories } from '../core/presets.index';
import type { DocumentController } from '../hooks/useDocument';

interface LeftPanelProps {
  doc: DocumentController;
  page: 'palette' | 'snippets' | 'layers';
  onPageChange: (page: 'palette' | 'snippets' | 'layers') => void;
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
  /** Set for component instances: the master to instantiate. */
  componentId?: string;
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
    // Components live in the palette next to the primitives — that is what makes a library reusable
    // instead of a search problem.
    const componentItems: PaletteItem[] = doc.project.components.map((c) => ({
      type: 'component',
      label: c.name,
      category: 'Komponenten',
      w: c.w,
      h: c.h,
      componentId: c.id,
    }));
    return [...core, ...componentItems, ...pluginItems];
  }, [doc.project.plugins, doc.project.components]);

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
    <aside className="w-[268px] shrink-0 bg-[#111520] border-r border-[#202636] flex flex-col h-full select-none">
      {/* Segmented Tabs */}
      <div className="flex border-b border-[#202636] bg-[#0e1118] p-1.5 gap-1">
        {(
          [
            { id: 'palette', label: 'Elemente' },
            { id: 'snippets', label: 'Blöcke' },
            { id: 'layers', label: `Ebenen (${doc.activeScreen.elements.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onPageChange(tab.id)}
            className={`flex-1 py-1.5 px-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
              page === tab.id
                ? 'bg-[#1c2336] text-white border border-[#2f3954]'
                : 'text-[#8b94ab] hover:text-white hover:bg-[#171c29] border border-transparent'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {page === 'palette' ? (
        <div className="flex flex-col flex-1 min-h-0">
          <div className="p-2.5 border-b border-[#202636] space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6f7891] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Element suchen …"
                aria-label="Element suchen"
                className="w-full bg-[#0a0d14] border border-[#232a3d] focus:border-[#7c5cff] rounded-md pl-8 pr-2.5 py-1.5 text-xs text-[#e2e6f2] placeholder-[#687189] outline-none transition-colors"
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
                      ? 'bg-[#7c5cff]/20 text-white border border-[#7c5cff]/55'
                      : 'text-[#8b94ab] hover:text-white hover:bg-[#191f2e] border border-transparent'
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
                  <div className="text-[11px] font-semibold text-[#7b849c]">
                    {group.category}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {group.items.map((wd) => {
                      const Icon = wd.isPlugin ? Puzzle : wd.componentId ? Boxes : WIDGET_ICONS[wd.type] ?? Square;
                      return (
                        <button
                          key={wd.componentId ?? wd.type}
                          type="button"
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData('application/x-composeforge-widget', wd.type);
                            e.dataTransfer.effectAllowed = 'copy';
                          }}
                          onClick={() =>
                            wd.componentId
                              ? doc.addComponentInstance(wd.componentId)
                              : doc.addElementAtCenter(wd.type)
                          }
                          title={`${wd.label} auf den Canvas ziehen oder klicken`}
                          className="min-h-[48px] bg-[#161b29] border border-[#242c40] hover:border-[#7c5cff] hover:bg-[#1d2236] hover:text-white rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#dde2ee] transition-colors cursor-grab active:cursor-grabbing flex flex-col justify-between gap-1"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Icon className="w-3.5 h-3.5 text-[#a78bfa] shrink-0" />
                            <span className="truncate">{wd.label}</span>
                          </div>
                          <span className="text-[10px] text-[#6d768e] font-mono tabular-nums">
                            {wd.w}×{wd.h}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : page === 'snippets' ? (
        <div className="flex flex-col flex-1 min-h-0 p-3 space-y-2.5 overflow-y-auto">
          <div className="text-[11px] text-[#8b94ab] leading-relaxed">
            Fertige Abschnitte übernehmen automatisch dein aktives App-Theme.
          </div>
          <div className="text-[10px] uppercase tracking-wide text-[#6d768e] pt-1">
            {presetCategories().length} Kategorien · lädt bei Bedarf
          </div>
          {SCREEN_SNIPPET_META.map((snippet) => (
            <button
              key={snippet.id}
              type="button"
              onClick={() => void doc.insertSnippet(snippet.id)}
              className="w-full text-left p-2.5 rounded-lg bg-[#161b29] border border-[#242c40] hover:border-[#7c5cff] hover:bg-[#1c2135] transition-colors space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white truncate">{snippet.name}</span>
                <span className="text-[10px] text-[#8b94ab] shrink-0">{snippet.category}</span>
              </div>
              <p className="text-[11px] text-[#8b94ab] leading-snug">{snippet.description}</p>
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-col flex-1 min-h-0 p-2.5 gap-2.5">
          <div className="text-[11px] text-[#8b94ab] leading-snug">
            <span className="text-[#e2e6f2] font-medium">{doc.activeScreen.name}</span> · oben = Vordergrund.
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
                const animated = hasAnyAnimation(el);
                const parentContainer = childToContainerName.get(el.id);
                return (
                  <button
                    key={el.id}
                    type="button"
                    onClick={(e) => handleLayerClick(e, el.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-left text-xs transition-colors ${
                      selected
                        ? 'bg-[#7c5cff]/20 text-white border border-[#7c5cff]/50'
                        : 'text-[#dde2ee] hover:bg-[#191f2e] border border-transparent'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className={`truncate font-medium ${hidden ? 'opacity-50 line-through' : ''}`}>
                        {el.name}
                      </div>
                      <div className="text-[10px] text-[#858fa6] truncate">
                        {el.type}
                        {parentContainer ? ` · in ${parentContainer}` : ''}
                        {animated ? ' · Motion' : ''}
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
          <div className="space-y-1.5 pt-2 border-t border-[#202636]">
            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                disabled={doc.selection.length === 0}
                onClick={() => reorderSelected('back')}
                aria-label="Ganz nach hinten"
                title="Ganz hinten"
                className="flex items-center justify-center py-1.5 bg-[#171c2b] border border-[#262e42] hover:border-[#7c5cff] disabled:opacity-40 rounded-md text-[#dde2ee]"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={doc.selection.length === 0}
                onClick={() => reorderSelected('backward')}
                aria-label="Nach hinten"
                title="Nach hinten"
                className="flex items-center justify-center py-1.5 bg-[#171c2b] border border-[#262e42] hover:border-[#7c5cff] disabled:opacity-40 rounded-md text-[#dde2ee]"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={doc.selection.length === 0}
                onClick={() => reorderSelected('forward')}
                aria-label="Nach vorne"
                title="Nach vorne"
                className="flex items-center justify-center py-1.5 bg-[#171c2b] border border-[#262e42] hover:border-[#7c5cff] disabled:opacity-40 rounded-md text-[#dde2ee]"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={doc.selection.length === 0}
                onClick={() => reorderSelected('front')}
                aria-label="Ganz nach vorne"
                title="Ganz vorne"
                className="flex items-center justify-center py-1.5 bg-[#171c2b] border border-[#262e42] hover:border-[#7c5cff] disabled:opacity-40 rounded-md text-[#dde2ee]"
              >
                <ArrowUpToLine className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={doc.selection.length === 0}
                onClick={toggleHiddenSelected}
                className="flex items-center justify-center gap-1.5 py-1.5 px-2 bg-[#171c2b] border border-[#262e42] hover:border-[#7c5cff] disabled:opacity-40 rounded-md text-[11px] text-[#dde2ee] whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5" />
                Sichtbar
              </button>
              <button
                type="button"
                disabled={doc.selection.length === 0}
                onClick={doc.deleteSelected}
                className="flex items-center justify-center gap-1.5 py-1.5 px-2 bg-[#171c2b] border border-[#262e42] hover:border-rose-500/70 hover:text-rose-300 disabled:opacity-40 rounded-md text-[11px] text-[#dde2ee] whitespace-nowrap"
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
