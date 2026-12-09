import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowUpToLine,
  Copy,
  Flag,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { hitTestArea, snapMove, snapToGrid, type Rect } from '../core/geometry';
import {
  buildContainerMembership,
  findScreen,
  isNavAction,
  isStackContainer,
  usesStatusBarsPadding,
  type Element,
} from '../core/model';
import { evaluateElementMotionAtTime, hasAnyAnimation } from '../core/motion';
import { getEnabledPluginWidgets } from '../core/plugins';
import { createInitialSharedStateMap } from '../core/previewRuntime';
import { WIDGET_MAP, getWidgetDef } from '../core/registry';
import type { DocumentController } from '../hooks/useDocument';
import { WidgetRenderer } from './WidgetRenderer';

const CONN_COLORS: Record<string, string> = {
  navigate: '#38bdf8',
  popBackStack: '#fbbf24',
  navigateAndClear: '#f472b6',
  toggle: '#a78bfa',
  show: '#a78bfa',
  hide: '#a78bfa',
  setText: '#34d399',
};

type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const HANDLES: Array<{ dir: HandleDir; fx: number; fy: number; cursor: string }> = [
  { dir: 'nw', fx: 0, fy: 0, cursor: 'nwse-resize' },
  { dir: 'n', fx: 0.5, fy: 0, cursor: 'ns-resize' },
  { dir: 'ne', fx: 1, fy: 0, cursor: 'nesw-resize' },
  { dir: 'e', fx: 1, fy: 0.5, cursor: 'ew-resize' },
  { dir: 'se', fx: 1, fy: 1, cursor: 'nwse-resize' },
  { dir: 's', fx: 0.5, fy: 1, cursor: 'ns-resize' },
  { dir: 'sw', fx: 0, fy: 1, cursor: 'nesw-resize' },
  { dir: 'w', fx: 0, fy: 0.5, cursor: 'ew-resize' },
];

interface DesignCanvasProps {
  doc: DocumentController;
  tool: 'select' | 'connect';
  showGrid: boolean;
  snapGrid: boolean;
  useGuides: boolean;
  zoom: number;
  onZoomChange: (next: number) => void;
  fitTrigger: number;
  motionTimeMs?: number | null;
  onOpenMotion?: () => void;
}

export const DesignCanvas: React.FC<DesignCanvasProps> = ({
  doc,
  tool,
  showGrid,
  snapGrid,
  useGuides,
  zoom,
  onZoomChange,
  fitTrigger,
  motionTimeMs = null,
  onOpenMotion,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);

  const [guides, setGuides] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] });
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [linkDraft, setLinkDraft] = useState<{
    srcId: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    elementId: string;
  } | null>(null);
  const [renamingScreenId, setRenamingScreenId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const { device, grid } = doc.project;
  const screen = doc.activeScreen;
  const hasStatusBarsPadding = usesStatusBarsPadding(doc.project, screen);
  const isScrollable = Boolean(screen.scrollable);

  const canvasH = useMemo(() => {
    if (!isScrollable) return device.h;
    const maxBottom = screen.elements.reduce((acc, el) => Math.max(acc, el.y + el.h + 48), device.h);
    const step = Math.max(1, grid);
    return Math.max(device.h + 160, Math.ceil(maxBottom / step) * step);
  }, [isScrollable, screen.elements, device.h, grid]);

  // Fit to viewport on mount / fitTrigger / device size change
  const fitToView = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const padX = 80;
    const padY = 80;
    const availW = Math.max(200, vp.clientWidth - padX);
    const availH = Math.max(200, vp.clientHeight - padY);
    const nextZoom = Math.max(0.25, Math.min(1.35, Math.min(availW / device.w, availH / device.h)));
    onZoomChange(Number(nextZoom.toFixed(2)));
  }, [device.w, device.h, onZoomChange]);

  useEffect(() => {
    fitToView();
  }, [fitTrigger, fitToView]);

  // Close context menu on click outside
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [contextMenu]);

  const clientToCanvas = useCallback(
    (clientX: number, clientY: number) => {
      const rect = phoneRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left) / zoom,
        y: (clientY - rect.top) / zoom,
      };
    },
    [zoom],
  );

  // Wheel zoom with Ctrl
  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      onZoomChange(Math.max(0.25, Math.min(3, Number((zoom * factor).toFixed(2)))));
    }
  };

  // Drag & drop from widget palette
  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('application/x-composeforge-widget')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    const type = e.dataTransfer.getData('application/x-composeforge-widget');
    if (!type) return;
    e.preventDefault();
    const pluginWidget = !WIDGET_MAP[type]
      ? getEnabledPluginWidgets(doc.project.plugins).find((w) => w.type === type)
      : undefined;
    const wd = WIDGET_MAP[type] ? getWidgetDef(type) : null;
    const w = pluginWidget?.w ?? wd?.w ?? 160;
    const h = pluginWidget?.h ?? wd?.h ?? 64;
    const pos = clientToCanvas(e.clientX, e.clientY);
    const rawX = pos.x - w / 2;
    const rawY = pos.y - h / 2;
    const x = snapGrid ? snapToGrid(rawX, grid) : Math.round(rawX);
    const y = snapGrid ? snapToGrid(rawY, grid) : Math.round(rawY);
    doc.addElement(type, x, y);
  };

  // Start dragging an element or connecting
  const handleElementPointerDown = (e: React.PointerEvent, el: Element) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setContextMenu(null);

    if (tool === 'connect') {
      const wd = getWidgetDef(el.type);
      if (!wd.event) {
        doc.notify(`${el.name} löst kein Ereignis aus`);
        return;
      }
      const startPt = { x: el.x + el.w / 2, y: el.y + el.h / 2 };
      const curPt = clientToCanvas(e.clientX, e.clientY);
      setLinkDraft({ srcId: el.id, x1: startPt.x, y1: startPt.y, x2: curPt.x, y2: curPt.y });

      const onMove = (ev: PointerEvent) => {
        const p = clientToCanvas(ev.clientX, ev.clientY);
        setLinkDraft((prev) => (prev ? { ...prev, x2: p.x, y2: p.y } : null));
      };
      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        const p = clientToCanvas(ev.clientX, ev.clientY);
        setLinkDraft(null);
        // Hit test topmost target element
        const hit = [...screen.elements]
          .reverse()
          .find(
            (cand) =>
              cand.id !== el.id &&
              p.x >= cand.x &&
              p.x <= cand.x + cand.w &&
              p.y >= cand.y &&
              p.y <= cand.y + cand.h,
          );
        if (hit) {
          doc.addConnection(el.id, 'toggle', { targetEl: hit.id });
          doc.notify(`Verbindung erstellt: ${el.name} → ${hit.name} (Sichtbarkeit umschalten)`);
        }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      return;
    }

    // Select mode
    let nextSel = doc.selection;
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      nextSel = doc.selection.includes(el.id)
        ? doc.selection.filter((id) => id !== el.id)
        : [...doc.selection, el.id];
      doc.setSelection(nextSel);
    } else if (!doc.selection.includes(el.id)) {
      nextSel = [el.id];
      doc.setSelection(nextSel);
    }

    const baseMovingIds = nextSel.includes(el.id) ? nextSel : [el.id];
    const movingIdSet = new Set(baseMovingIds);

    // When dragging a Column/Row stack container, carry its spatially contained children along
    const membership = buildContainerMembership(screen);
    for (const mid of baseMovingIds) {
      const mEl = screen.elements.find((item) => item.id === mid);
      if (mEl && isStackContainer(mEl.type)) {
        for (const ch of membership.get(mid) ?? []) {
          movingIdSet.add(ch.id);
        }
      }
    }

    const startClient = { x: e.clientX, y: e.clientY };
    const origPositions = screen.elements
      .filter((item) => movingIdSet.has(item.id))
      .map((item) => ({ id: item.id, x: item.x, y: item.y, w: item.w, h: item.h }));

    const primaryOrig = origPositions.find((o) => o.id === el.id) ?? origPositions[0];

    const others: Rect[] = screen.elements
      .filter((item) => !movingIdSet.has(item.id) && !item.props.hidden)
      .map((item) => ({ x: item.x, y: item.y, w: item.w, h: item.h }));

    let started = false;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClient.x) / zoom;
      const dy = (ev.clientY - startClient.y) / zoom;
      if (!started && Math.hypot(dx, dy) < 1.5) return;
      if (!started) {
        started = true;
        doc.beginGesture();
      }

      if (baseMovingIds.length === 1 && primaryOrig) {
        const snapped = snapMove(
          { x: primaryOrig.x + dx, y: primaryOrig.y + dy, w: primaryOrig.w, h: primaryOrig.h },
          others,
          grid,
          snapGrid,
          useGuides,
          6 / zoom,
        );
        const effDx = snapped.x - primaryOrig.x;
        const effDy = snapped.y - primaryOrig.y;
        setGuides({ v: snapped.guidesV, h: snapped.guidesH });
        doc.updateGeometryLive(
          origPositions.map((o) => ({
            id: o.id,
            x: Math.round(o.x + effDx),
            y: Math.round(o.y + effDy),
          })),
        );
      } else {
        setGuides({ v: [], h: [] });
        const updates = origPositions.map((o) => ({
          id: o.id,
          x: snapGrid ? snapToGrid(o.x + dx, grid) : Math.round(o.x + dx),
          y: snapGrid ? snapToGrid(o.y + dy, grid) : Math.round(o.y + dy),
        }));
        doc.updateGeometryLive(updates);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setGuides({ v: [], h: [] });
      if (started) doc.endGesture();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Resize handle drag
  const handleResizePointerDown = (e: React.PointerEvent, el: Element, dir: HandleDir) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const startClient = { x: e.clientX, y: e.clientY };
    const orig = { x: el.x, y: el.y, w: el.w, h: el.h };
    doc.beginGesture();

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClient.x) / zoom;
      const dy = (ev.clientY - startClient.y) / zoom;
      let left = orig.x;
      let top = orig.y;
      let right = orig.x + orig.w;
      let bottom = orig.y + orig.h;
      const sn = (v: number) => (snapGrid ? snapToGrid(v, grid) : Math.round(v));

      if (dir.includes('e')) right = sn(right + dx);
      if (dir.includes('w')) left = sn(left + dx);
      if (dir.includes('s')) bottom = sn(bottom + dy);
      if (dir.includes('n')) top = sn(top + dy);

      const minSize = 4;
      if (right - left < minSize) {
        if (dir.includes('w')) left = right - minSize;
        else right = left + minSize;
      }
      if (bottom - top < minSize) {
        if (dir.includes('n')) top = bottom - minSize;
        else bottom = top + minSize;
      }
      doc.updateGeometryLive([{ id: el.id, x: left, y: top, w: right - left, h: bottom - top }]);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      doc.endGesture();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Rubber-band selection on background
  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    setContextMenu(null);
    if (tool !== 'select') return;
    const start = clientToCanvas(e.clientX, e.clientY);
    doc.setSelection([]);

    const onMove = (ev: PointerEvent) => {
      const cur = clientToCanvas(ev.clientX, ev.clientY);
      const area: Rect = {
        x: Math.min(start.x, cur.x),
        y: Math.min(start.y, cur.y),
        w: Math.abs(cur.x - start.x),
        h: Math.abs(cur.y - start.y),
      };
      setMarquee(area);
      const rects = screen.elements.map((el) => ({ x: el.x, y: el.y, w: el.w, h: el.h }));
      const indices = hitTestArea(rects, area);
      doc.setSelection(indices.map((idx) => screen.elements[idx].id));
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setMarquee(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Element map for connection lines
  const byId = useMemo(
    () => Object.fromEntries(screen.elements.map((e) => [e.id, e])),
    [screen.elements],
  );

  // Connections originating on this screen
  const screenConns = useMemo(
    () => doc.project.connections.filter((c) => Boolean(byId[c.from])),
    [doc.project.connections, byId],
  );

  // Grid lines
  const gridLines = useMemo(() => {
    if (!showGrid || grid <= 0) return { v: [], h: [] };
    const v: Array<{ pos: number; major: boolean }> = [];
    const h: Array<{ pos: number; major: boolean }> = [];
    for (let x = 0, i = 0; x <= device.w; x += grid, i++) {
      v.push({ pos: x, major: i % 4 === 0 });
    }
    for (let y = 0, i = 0; y <= canvasH; y += grid, i++) {
      h.push({ pos: y, major: i % 4 === 0 });
    }
    return { v, h };
  }, [showGrid, grid, device.w, canvasH]);

  const startRename = (id: string, currentName: string) => {
    setRenamingScreenId(id);
    setRenameValue(currentName);
  };

  const commitRename = () => {
    if (renamingScreenId && renameValue.trim()) {
      doc.renameScreen(renamingScreenId, renameValue.trim());
    }
    setRenamingScreenId(null);
  };

  const initialSharedState = useMemo(
    () => createInitialSharedStateMap(doc.project.sharedState),
    [doc.project.sharedState],
  );

  const selectedBounds = useMemo(() => {
    if (doc.selection.length === 0 || tool !== 'select') return null;
    const items = screen.elements.filter((el) => doc.selection.includes(el.id));
    if (items.length === 0) return null;
    const minX = Math.min(...items.map((el) => el.x));
    const minY = Math.min(...items.map((el) => el.y));
    const maxX = Math.max(...items.map((el) => el.x + el.w));
    const maxY = Math.max(...items.map((el) => el.y + el.h));
    return { minX, minY, maxX, maxY, items };
  }, [doc.selection, screen.elements, tool]);

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#090b10] relative isolate">
      {/* Screen tabs bar */}
      <div className="h-9 bg-[#0f1219] border-b border-[#202636] px-2 flex items-center gap-1 overflow-x-auto shrink-0 select-none">
        {doc.project.screens.map((s) => {
          const active = s.id === screen.id;
          const isStart = s.id === doc.project.startScreen;
          return (
            <div
              key={s.id}
              onClick={() => doc.setActiveScreen(s.id)}
              onDoubleClick={() => startRename(s.id, s.name)}
              className={`group flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#7c5cff]/18 text-white border border-[#7c5cff]/40'
                  : 'text-[#8e96aa] hover:text-white hover:bg-[#171c28] border border-transparent'
              }`}
            >
              {isStart && <Flag className="w-3 h-3 text-[#b5a3ff]" />}
              {renamingScreenId === s.id ? (
                <input
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') setRenamingScreenId(null);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-[#0b0d12] border border-[#8b5cf6] rounded px-1 py-0 text-xs text-white outline-none w-24"
                />
              ) : (
                <span>{s.name}</span>
              )}
              {active && renamingScreenId !== s.id && (
                <span className="flex items-center gap-0.5 ml-1 opacity-60 group-hover:opacity-100">
                  <button
                    type="button"
                    title="Screen duplizieren"
                    onClick={(e) => {
                      e.stopPropagation();
                      doc.duplicateScreen(s.id);
                    }}
                    className="p-0.5 hover:text-white rounded"
                  >
                    <Copy className="w-2.5 h-2.5" />
                  </button>
                  <button
                    type="button"
                    title="Screen umbenennen"
                    onClick={(e) => {
                      e.stopPropagation();
                      startRename(s.id, s.name);
                    }}
                    className="p-0.5 hover:text-white rounded"
                  >
                    <Pencil className="w-2.5 h-2.5" />
                  </button>
                  {doc.project.screens.length > 1 && (
                    <button
                      type="button"
                      title="Screen löschen"
                      onClick={(e) => {
                        e.stopPropagation();
                        doc.deleteScreen(s.id);
                      }}
                      className="p-0.5 hover:text-rose-400 rounded"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  )}
                </span>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={() => doc.addScreen()}
          title="Neuen Screen hinzufügen"
          className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs text-[#8b92a6] hover:text-white hover:bg-[#1c2030] transition-colors whitespace-nowrap shrink-0 ml-1"
        >
          <Plus className="w-3.5 h-3.5" />
          Screen
        </button>

        <div className="ml-auto flex items-center gap-2 text-[11px] text-[#7c8499] font-mono tabular-nums pr-2 shrink-0">
          {motionTimeMs !== null && (
            <>
              <span className="text-[#b5a3ff]">Motion {Math.round(motionTimeMs)} ms</span>
              <span>·</span>
            </>
          )}
          {isScrollable && (
            <>
              <span className="text-[#7dd3fc]">Scrollbar</span>
              <span>·</span>
            </>
          )}
          {hasStatusBarsPadding && (
            <>
              <span className="text-[#b5a3ff]">Statusleiste 24dp</span>
              <span>·</span>
            </>
          )}
          <span>{Math.round(zoom * 100)}%</span>
          <span>·</span>
          <span>
            {device.w}×{isScrollable ? canvasH : device.h} dp
          </span>
        </div>
      </div>

      {/* Main zoomable canvas viewport */}
      <div
        ref={viewportRef}
        onWheel={handleWheel}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onPointerDown={handleCanvasPointerDown}
        className={`flex-1 overflow-auto relative flex items-start justify-center p-14 studio-canvas-bg ${
          tool === 'connect' ? 'cursor-crosshair' : 'cursor-default'
        }`}
      >
        <div
          style={{
            width: `${device.w * zoom}px`,
            height: `${canvasH * zoom}px`,
            position: 'relative',
            flexShrink: 0,
          }}
        >
          {/* Floating Context Bar above current selection (crisp 1x scale) */}
          {selectedBounds && motionTimeMs === null && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                position: 'absolute',
                left: `${Math.max(
                  12,
                  Math.min(
                    device.w * zoom - 12,
                    ((selectedBounds.minX + selectedBounds.maxX) / 2) * zoom,
                  ),
                )}px`,
                top: `${Math.max(-42, selectedBounds.minY * zoom - 40)}px`,
                transform: 'translateX(-50%)',
                zIndex: 35,
              }}
              className="flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-[#111520]/95 backdrop-blur-md border border-[#2a3146] shadow-[0_10px_28px_rgba(0,0,0,0.55)] text-xs text-[#e6e9f2] whitespace-nowrap"
            >
              {selectedBounds.items.length === 1 ? (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenMotion?.()}
                    title="Animation bearbeiten"
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                      hasAnyAnimation(selectedBounds.items[0])
                        ? 'bg-[#7c5cff]/25 text-[#d7ccff] hover:bg-[#7c5cff]/35'
                        : 'text-[#9aa3b8] hover:text-white hover:bg-[#1a2030]'
                    }`}
                  >
                    <Sparkles className="w-3 h-3" />
                    Motion
                  </button>
                  <div className="w-px h-3.5 bg-[#242b3d] mx-0.5" />
                  <button
                    type="button"
                    onClick={() => doc.reorderElement(selectedBounds.items[0].id, 'front')}
                    title="Ganz nach vorne"
                    className="p-1 rounded text-[#9aa3b8] hover:text-white hover:bg-[#1a2030] transition-colors"
                  >
                    <ArrowUpToLine className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => doc.duplicateSelected()}
                    title="Duplizieren (Strg+D)"
                    className="p-1 rounded text-[#9aa3b8] hover:text-white hover:bg-[#1a2030] transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => doc.deleteSelected()}
                    title="Löschen"
                    className="p-1 rounded text-[#9aa3b8] hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <span className="px-1.5 text-[10px] font-mono tabular-nums text-[#8e96aa]">
                    {selectedBounds.items.length}×
                  </span>
                  {(
                    [
                      ['left', 'Links ausrichten', AlignStartVertical],
                      ['center', 'Horizontal zentrieren', AlignCenterVertical],
                      ['right', 'Rechts ausrichten', AlignEndVertical],
                      ['top', 'Oben ausrichten', AlignStartHorizontal],
                      ['middle', 'Vertikal zentrieren', AlignCenterHorizontal],
                      ['bottom', 'Unten ausrichten', AlignEndHorizontal],
                    ] as const
                  ).map(([kind, title, Icon]) => (
                    <button
                      key={kind}
                      type="button"
                      title={title}
                      onClick={() => doc.alignSelected(kind)}
                      className="p-1 rounded text-[#9aa3b8] hover:text-white hover:bg-[#1a2030] transition-colors"
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  ))}
                  {selectedBounds.items.length >= 3 && (
                    <>
                      <div className="w-px h-3.5 bg-[#242b3d] mx-0.5" />
                      <button
                        type="button"
                        title="Horizontal gleichmäßig verteilen"
                        onClick={() => doc.distributeSelected('horizontal')}
                        className="px-1.5 py-0.5 rounded text-[10px] font-mono text-[#9aa3b8] hover:text-white hover:bg-[#1a2030]"
                      >
                        H-Dist
                      </button>
                      <button
                        type="button"
                        title="Vertikal gleichmäßig verteilen"
                        onClick={() => doc.distributeSelected('vertical')}
                        className="px-1.5 py-0.5 rounded text-[10px] font-mono text-[#9aa3b8] hover:text-white hover:bg-[#1a2030]"
                      >
                        V-Dist
                      </button>
                    </>
                  )}
                  <div className="w-px h-3.5 bg-[#242b3d] mx-0.5" />
                  <button
                    type="button"
                    onClick={() => doc.deleteSelected()}
                    title="Auswahl löschen"
                    className="p-1 rounded text-[#9aa3b8] hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          )}

          {/* Phone screen frame */}
          <div
            ref={phoneRef}
            style={{
              width: `${device.w}px`,
              height: `${canvasH}px`,
              transform: `scale(${zoom})`,
              transformOrigin: 'top left',
              backgroundColor: screen.bg,
            }}
            className="relative shadow-[0_24px_70px_rgba(0,0,0,0.72)] ring-1 ring-[#2a3146] rounded-[4px]"
          >
            {/* Grid overlay */}
            {showGrid && (
              <svg
                width={device.w}
                height={canvasH}
                className="absolute inset-0 pointer-events-none"
                style={{ zIndex: 1 }}
              >
                {gridLines.v.map((l) => (
                  <line
                    key={`v-${l.pos}`}
                    x1={l.pos}
                    y1={0}
                    x2={l.pos}
                    y2={canvasH}
                    stroke={l.major ? 'rgba(103,80,164,0.28)' : 'rgba(103,80,164,0.11)'}
                    strokeWidth={1 / zoom}
                  />
                ))}
                {gridLines.h.map((l) => (
                  <line
                    key={`h-${l.pos}`}
                    x1={0}
                    y1={l.pos}
                    x2={device.w}
                    y2={l.pos}
                    stroke={l.major ? 'rgba(103,80,164,0.28)' : 'rgba(103,80,164,0.11)'}
                    strokeWidth={1 / zoom}
                  />
                ))}
              </svg>
            )}

            {/* Status bar 24dp safe-area indicator when statusBarsPadding is active */}
            {hasStatusBarsPadding && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: '24px',
                  zIndex: 4900,
                  background:
                    'repeating-linear-gradient(-45deg, rgba(139,92,246,0.14), rgba(139,92,246,0.14) 5px, rgba(139,92,246,0.05) 5px, rgba(139,92,246,0.05) 10px)',
                  borderBottom: `${1 / zoom}px dashed rgba(139,92,246,0.75)`,
                }}
                className="pointer-events-none flex items-center justify-between px-2 select-none"
              >
                <span className="px-1.5 py-0.5 rounded bg-[#0f1219]/80 text-[#c4b5fd] font-mono text-[9px] leading-none tracking-wide border border-[#8b5cf6]/35">
                  Statusleiste · 24 dp
                </span>
                <span className="px-1.5 py-0.5 rounded bg-[#0f1219]/80 text-[#9aa3b8] font-mono text-[9px] leading-none border border-[#2a3042]/70">
                  statusBarsPadding()
                </span>
              </div>
            )}

            {/* Scroll fold indicator */}
            {isScrollable && (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: `${device.h}px`,
                  left: 0,
                  width: '100%',
                  zIndex: 4800,
                  borderTop: `${1.5 / zoom}px dashed rgba(56,189,248,0.65)`,
                }}
                className="pointer-events-none flex justify-end px-2 pt-0.5 select-none"
              >
                <span className="px-1.5 py-0.5 rounded bg-[#0f1219]/85 text-[#7dd3fc] font-mono text-[9px] leading-none border border-[#38bdf8]/35">
                  Viewport-Ende · {device.h} dp (verticalScroll)
                </span>
              </div>
            )}

            {/* Screen elements */}
            {screen.elements.map((el, idx) => {
              const selected = doc.selection.includes(el.id);
              const singleSelected = selected && doc.selection.length === 1 && tool === 'select';
              const navConns = screenConns.filter((c) => c.from === el.id && isNavAction(c.action));
              const evalMotion =
                motionTimeMs !== null
                  ? evaluateElementMotionAtTime(el.animations, motionTimeMs)
                  : null;
              const motionStyle: React.CSSProperties | undefined = evalMotion
                ? {
                    opacity: evalMotion.opacity,
                    transform: `translate3d(${evalMotion.translateX.toFixed(1)}px, ${evalMotion.translateY.toFixed(1)}px, 0) scale(${evalMotion.scale.toFixed(3)}) rotate(${evalMotion.rotationDeg.toFixed(1)}deg)`,
                    transformOrigin: 'center center',
                  }
                : undefined;

              return (
                <div
                  key={el.id}
                  onPointerDown={(e) => handleElementPointerDown(e, el)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    doc.setSelection([el.id]);
                    setContextMenu({ x: e.clientX, y: e.clientY, elementId: el.id });
                  }}
                  style={{
                    position: 'absolute',
                    left: `${el.x}px`,
                    top: `${el.y}px`,
                    width: `${el.w}px`,
                    height: `${el.h}px`,
                    zIndex: 10 + idx,
                    opacity: el.props.hidden ? 0.35 : 1,
                  }}
                  className={`group ${tool === 'select' ? 'cursor-move' : 'cursor-crosshair'}`}
                >
                  <div className="w-full h-full" style={motionStyle}>
                    <WidgetRenderer
                      element={el}
                      components={doc.project.components}
                      mediaVersion={doc.mediaVersion}
                      sharedStateValues={initialSharedState}
                    />
                  </div>

                  {/* Conditional visibility badge */}
                  {el.visibleWhen && el.visibleWhen.trim() && (
                    <div
                      style={{
                        position: 'absolute',
                        top: '-18px',
                        right: 0,
                        fontSize: '10px',
                      }}
                      className="pointer-events-none whitespace-nowrap bg-[#0f1219]/90 text-emerald-300 border border-emerald-500/40 px-1.5 py-0.5 rounded font-mono leading-none max-w-[160px] truncate"
                    >
                      if {el.visibleWhen}
                    </div>
                  )}

                  {/* Navigation badge */}
                  {navConns.map((nc) => {
                    const targetScreen = findScreen(doc.project, nc.targetScreen || '');
                    const badgeColor = CONN_COLORS[nc.action] ?? CONN_COLORS.navigate;
                    const label =
                      nc.action === 'popBackStack'
                        ? '← Zurück'
                        : nc.action === 'navigateAndClear'
                          ? `⇒ ${targetScreen?.name ?? '?'} (Clear)`
                          : `→ ${targetScreen?.name ?? '?'}`;
                    return (
                      <div
                        key={nc.id}
                        style={{
                          position: 'absolute',
                          top: '-18px',
                          left: 0,
                          color: badgeColor,
                          borderColor: `${badgeColor}66`,
                          fontSize: '11px',
                          fontWeight: 600,
                        }}
                        className="pointer-events-none whitespace-nowrap bg-[#0f1219]/90 px-1.5 py-0.5 rounded text-[10px] leading-none border"
                      >
                        {label}
                      </div>
                    );
                  })}

                  {/* Selection outline */}
                  {selected && (
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        outline: `${1.5 / zoom}px solid #8b5cf6`,
                      }}
                    />
                  )}

                  {/* Resize handles */}
                  {singleSelected &&
                    HANDLES.map((h) => (
                      <div
                        key={h.dir}
                        onPointerDown={(e) => handleResizePointerDown(e, el, h.dir)}
                        style={{
                          position: 'absolute',
                          left: `${el.w * h.fx}px`,
                          top: `${el.h * h.fy}px`,
                          width: `${9 / zoom}px`,
                          height: `${9 / zoom}px`,
                          transform: 'translate(-50%, -50%)',
                          cursor: h.cursor,
                          borderWidth: `${1.2 / zoom}px`,
                          zIndex: 1000,
                        }}
                        className="bg-white border-[#8b5cf6] rounded-[2px]"
                      />
                    ))}
                </div>
              );
            })}

            {/* SVG layer: Connections, Draft Link, Smart Guides, Marquee */}
            <svg
              width={device.w}
              height={canvasH}
              className="absolute inset-0 pointer-events-none overflow-visible"
              style={{ zIndex: 5000 }}
            >
              {/* Element-to-element connections */}
              {screenConns.map((c) => {
                if (isNavAction(c.action) || !c.targetEl) return null;
                const a = byId[c.from];
                const b = byId[c.targetEl];
                if (!a || !b) return null;
                const right = b.x + b.w / 2 >= a.x + a.w / 2;
                const x1 = right ? a.x + a.w : a.x;
                const y1 = a.y + a.h / 2;
                const x2 = right ? b.x : b.x + b.w;
                const y2 = b.y + b.h / 2;
                const dx = Math.max(36, Math.abs(x2 - x1) / 2) * (right ? 1 : -1);
                const s = 7 * (right ? 1 : -1);
                const strokeColor = CONN_COLORS[c.action] ?? '#a78bfa';
                return (
                  <g key={c.id}>
                    <path
                      d={`M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={2}
                      strokeDasharray={c.action === 'setText' ? '6 4' : undefined}
                    />
                    <path
                      d={`M ${x2} ${y2} L ${x2 - s} ${y2 - 4} M ${x2} ${y2} L ${x2 - s} ${y2 + 4}`}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={2}
                      strokeLinecap="round"
                    />
                  </g>
                );
              })}

              {/* Active connect-tool draft line */}
              {linkDraft && (
                <line
                  x1={linkDraft.x1}
                  y1={linkDraft.y1}
                  x2={linkDraft.x2}
                  y2={linkDraft.y2}
                  stroke="#34d399"
                  strokeWidth={2}
                  strokeDasharray="6 4"
                />
              )}

              {/* Smart alignment guides */}
              {guides.v.map((x) => (
                <line
                  key={`gv-${x}`}
                  x1={x}
                  y1={0}
                  x2={x}
                  y2={canvasH}
                  stroke="#f472b6"
                  strokeWidth={1 / zoom}
                />
              ))}
              {guides.h.map((y) => (
                <line
                  key={`gh-${y}`}
                  x1={0}
                  y1={y}
                  x2={device.w}
                  y2={y}
                  stroke="#f472b6"
                  strokeWidth={1 / zoom}
                />
              ))}

              {/* Rubber-band marquee */}
              {marquee && (
                <rect
                  x={marquee.x}
                  y={marquee.y}
                  width={marquee.w}
                  height={marquee.h}
                  fill="rgba(139,92,246,0.14)"
                  stroke="#8b5cf6"
                  strokeWidth={1 / zoom}
                />
              )}
            </svg>
          </div>
        </div>
      </div>

      {/* Right-click context menu */}
      {contextMenu && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          className="fixed z-50 min-w-[190px] bg-[#151924] border border-[#2a3042] rounded-lg shadow-xl py-1 text-xs text-[#d7dae3]"
        >
          <div className="px-2.5 py-1 text-[10px] font-semibold text-[#717990]">
            Navigation …
          </div>
          {doc.project.screens
            .filter((s) => s.id !== screen.id)
            .map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  doc.addConnection(contextMenu.elementId, 'navigate', { targetScreen: s.id });
                  setContextMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#2a2340] hover:text-white transition-colors"
              >
                → {s.name}
              </button>
            ))}
          <button
            type="button"
            onClick={() => {
              doc.addConnection(contextMenu.elementId, 'popBackStack');
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#2a2340] hover:text-white transition-colors text-amber-300"
          >
            ← Zurück (popBackStack)
          </button>
          <div className="my-1 border-t border-[#262b39]" />
          <button
            type="button"
            onClick={() => {
              doc.reorderElement(contextMenu.elementId, 'front');
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#2a2340] hover:text-white transition-colors"
          >
            Ganz nach vorne
          </button>
          <button
            type="button"
            onClick={() => {
              doc.reorderElement(contextMenu.elementId, 'back');
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#2a2340] hover:text-white transition-colors"
          >
            Ganz nach hinten
          </button>
          <div className="my-1 border-t border-[#262b39]" />
          <button
            type="button"
            onClick={() => {
              doc.duplicateSelected();
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[#2a2340] hover:text-white transition-colors"
          >
            Duplizieren
          </button>
          <button
            type="button"
            onClick={() => {
              doc.deleteSelected();
              setContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 text-rose-400 hover:bg-rose-500/15 transition-colors"
          >
            Löschen
          </button>
        </div>
      )}
    </div>
  );
};
