import React, { useEffect, useRef, useState } from 'react';
import {
  Code2,
  Copy,
  Download,
  FilePlus2,
  FolderOpen,
  GitBranch,
  Grid3X3,
  Layers,
  LayoutGrid,
  Magnet,
  Maximize2,
  MousePointer2,
  Package,
  Play,
  Puzzle,
  Redo2,
  Ruler,
  Save,
  Settings2,
  Smartphone,
  Sparkles,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { downloadExportZip, prepareKotlinComposeFiles } from './core/androidTemplate';
import { AndroidExportDock } from './components/AndroidExportDock';
import { CodePreviewDock } from './components/CodePreviewDock';
import { DesignCanvas } from './components/DesignCanvas';
import { InspectorPanel } from './components/InspectorPanel';
import { LeftPanel } from './components/LeftPanel';
import { PluginsModal } from './components/PluginsModal';
import { PreviewModal } from './components/PreviewModal';
import { useDocument } from './hooks/useDocument';

export const App: React.FC = () => {
  const doc = useDocument();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [leftPage, setLeftPage] = useState<'palette' | 'layers'>('palette');
  const [inspectorPage, setInspectorPage] = useState<'props' | 'logic' | 'project'>('props');
  const [bottomDock, setBottomDock] = useState<'none' | 'code' | 'android'>('none');
  const [showPreview, setShowPreview] = useState(false);
  const [showPlugins, setShowPlugins] = useState(false);

  const [tool, setTool] = useState<'select' | 'connect'>('select');
  const [showGrid, setShowGrid] = useState(true);
  const [snapGrid, setSnapGrid] = useState(true);
  const [useGuides, setUseGuides] = useState(true);
  const [zoom, setZoom] = useState(0.95);
  const [fitTrigger, setFitTrigger] = useState(0);

  // Sync window title with project name + dirty flag
  useEffect(() => {
    document.title = `ComposeForge – ${doc.project.name}${doc.dirty ? ' *' : ''}`;
  }, [doc.project.name, doc.dirty]);

  // Global keyboard shortcuts matching ComposeForge desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        doc.saveProjectJson();
        return;
      }
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setBottomDock((d) => (d === 'code' ? 'none' : 'code'));
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        setFitTrigger((n) => n + 1);
        return;
      }

      if (inInput) return;

      if (mod && e.key.toLowerCase() === 'z' && e.shiftKey) {
        e.preventDefault();
        doc.redo();
      } else if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        doc.undo();
      } else if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        doc.duplicateSelected();
      } else if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        doc.copySelected();
      } else if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        doc.pasteClipboard();
      } else if (!mod && e.key.toLowerCase() === 'v') {
        setTool('select');
      } else if (!mod && e.key.toLowerCase() === 'c') {
        setTool('connect');
      } else if (!mod && e.key.toLowerCase() === 'g') {
        setShowGrid((v) => !v);
      } else if (!mod && e.key.toLowerCase() === 's') {
        setSnapGrid((v) => !v);
      } else if (!mod && e.key.toLowerCase() === 'h') {
        setUseGuides((v) => !v);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        doc.deleteSelected();
      } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? doc.project.grid : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        doc.nudge(dx, dy);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc]);

  const handleOpenFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        doc.importProjectJson(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleQuickKotlinExport = async () => {
    const files = await prepareKotlinComposeFiles(doc.project);
    const slug = (doc.project.name || 'ComposeForge').replace(/[^A-Za-z0-9._-]+/g, '-');
    await downloadExportZip(files, `${slug}-kotlin-compose.zip`);
    doc.notify(`${files.length} Kotlin-Dateien exportiert`);
  };

  const totalElements = doc.project.screens.reduce((acc, s) => acc + s.elements.length, 0);
  const activePluginCount = doc.project.plugins.enabled.length;

  const toolBtnCls = (active = false) =>
    `flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 ${
      active
        ? 'bg-[#8b5cf6]/25 text-white border border-[#8b5cf6]/60'
        : 'text-[#d7dae3] hover:bg-[#232836] border border-transparent'
    }`;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0d0f14] text-[#d7dae3] overflow-hidden">
      {/* Hidden file picker for opening .composeforge.json */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleOpenFile}
      />

      {/* Top Toolbar */}
      <header className="h-11 bg-[#0f1219] border-b border-[#1d212c] px-2.5 flex items-center gap-1 overflow-x-auto shrink-0 select-none">
        {/* Brand */}
        <div className="flex items-center gap-2 pr-2 mr-1 border-r border-[#1d212c] shrink-0">
          <span className="text-sm font-bold tracking-tight text-[#c4b5fd] whitespace-nowrap">
            ◆ ComposeForge
          </span>
        </div>

        {/* Project File Controls */}
        <button type="button" onClick={doc.newProject} className={toolBtnCls()} title="Neues leeres Projekt">
          <FilePlus2 className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">Neu</span>
        </button>
        <button type="button" onClick={doc.loadDemo} className={toolBtnCls()} title="Demo-App laden">
          <Sparkles className="w-3.5 h-3.5 text-[#c4b5fd]" />
          <span className="hidden 2xl:inline">Demo</span>
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className={toolBtnCls()}
          title="ComposeForge JSON-Projekt öffnen"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">Öffnen</span>
        </button>
        <button
          type="button"
          onClick={doc.saveProjectJson}
          className={toolBtnCls()}
          title="Projekt als JSON speichern (Strg+S)"
        >
          <Save className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">Speichern</span>
        </button>

        <div className="w-px h-5 bg-[#1d212c] mx-1 shrink-0" />

        {/* Undo / Redo */}
        <button
          type="button"
          onClick={doc.undo}
          disabled={!doc.canUndo}
          className={`${toolBtnCls()} disabled:opacity-35`}
          title="Rückgängig (Strg+Z)"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={doc.redo}
          disabled={!doc.canRedo}
          className={`${toolBtnCls()} disabled:opacity-35`}
          title="Wiederholen (Strg+Shift+Z)"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-[#1d212c] mx-1 shrink-0" />

        {/* Tools: Select / Connect */}
        <button
          type="button"
          onClick={() => setTool('select')}
          className={toolBtnCls(tool === 'select')}
          title="Auswahl (V)"
        >
          <MousePointer2 className="w-3.5 h-3.5" />
          <span>Auswahl</span>
        </button>
        <button
          type="button"
          onClick={() => setTool('connect')}
          className={toolBtnCls(tool === 'connect')}
          title="Verbinden: Von Element zu Element ziehen (C)"
        >
          <GitBranch className="w-3.5 h-3.5" />
          <span>Verbinden</span>
        </button>

        <div className="w-px h-5 bg-[#1d212c] mx-1 shrink-0" />

        {/* Grid / Snap / Guides */}
        <button
          type="button"
          onClick={() => setShowGrid((v) => !v)}
          className={toolBtnCls(showGrid)}
          title="Raster anzeigen (G)"
        >
          <Grid3X3 className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">Raster</span>
        </button>
        <button
          type="button"
          onClick={() => setSnapGrid((v) => !v)}
          className={toolBtnCls(snapGrid)}
          title="Am Raster einrasten (S)"
        >
          <Magnet className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">Einrasten</span>
        </button>
        <button
          type="button"
          onClick={() => setUseGuides((v) => !v)}
          className={toolBtnCls(useGuides)}
          title="Hilfslinien (H)"
        >
          <Ruler className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">Hilfslinien</span>
        </button>

        <div className="w-px h-5 bg-[#1d212c] mx-1 shrink-0" />

        {/* Zoom */}
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.25, Number((z / 1.15).toFixed(2))))}
          className={toolBtnCls()}
          title="Verkleinern"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(3, Number((z * 1.15).toFixed(2))))}
          className={toolBtnCls()}
          title="Vergrößern"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setFitTrigger((n) => n + 1)}
          className={toolBtnCls()}
          title="Einpassen (Strg+0)"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-[#1d212c] mx-1 shrink-0" />

        {/* Element Edit */}
        <button
          type="button"
          onClick={doc.duplicateSelected}
          disabled={doc.selection.length === 0}
          className={`${toolBtnCls()} disabled:opacity-35`}
          title="Duplizieren (Strg+D)"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={doc.deleteSelected}
          disabled={doc.selection.length === 0}
          className={`${toolBtnCls()} hover:text-rose-300 disabled:opacity-35`}
          title="Löschen (Entf)"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>

        {/* Right Actions */}
        <div className="ml-auto flex items-center gap-1.5 pl-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowPreview(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] text-white transition-colors whitespace-nowrap shrink-0"
            title="Interaktive Vorschau starten"
          >
            <Play className="w-3.5 h-3.5 text-emerald-400" />
            Vorschau
          </button>
          <button
            type="button"
            onClick={() => setBottomDock((d) => (d === 'code' ? 'none' : 'code'))}
            className={toolBtnCls(bottomDock === 'code')}
            title="Kotlin-Vorschau ein-/ausblenden (Strg+K)"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Code</span>
          </button>
          <button
            type="button"
            onClick={() => setBottomDock((d) => (d === 'android' ? 'none' : 'android'))}
            className={toolBtnCls(bottomDock === 'android')}
            title="Android-Projekt, Diff & APK vorbereiten"
          >
            <Package className="w-3.5 h-3.5" />
            <span>Android / APK</span>
          </button>
          <button
            type="button"
            onClick={handleQuickKotlinExport}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold bg-[#7c3aed] hover:bg-[#8b5cf6] text-white transition-colors whitespace-nowrap shrink-0"
            title="Generierte Kotlin-Quellen als ZIP herunterladen"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Kotlin Export</span>
          </button>
        </div>
      </header>

      {/* Main Studio Area */}
      <div className="flex-1 min-h-0 flex">
        {/* Left Navigation Rail */}
        <nav className="w-[74px] shrink-0 bg-[#0f1219] border-r border-[#1d212c] py-2 px-1.5 flex flex-col gap-1 select-none">
          {(
            [
              {
                label: 'Elemente',
                icon: LayoutGrid,
                active: leftPage === 'palette',
                onClick: () => setLeftPage('palette'),
              },
              {
                label: 'Ebenen',
                icon: Layers,
                active: leftPage === 'layers',
                onClick: () => setLeftPage('layers'),
              },
              {
                label: 'Logik',
                icon: GitBranch,
                active: inspectorPage === 'logic',
                onClick: () => setInspectorPage('logic'),
              },
              {
                label: 'Projekt',
                icon: Settings2,
                active: inspectorPage === 'project',
                onClick: () => setInspectorPage('project'),
              },
              {
                label: activePluginCount > 0 ? `Plugins (${activePluginCount})` : 'Plugins',
                icon: Puzzle,
                active: showPlugins,
                onClick: () => setShowPlugins(true),
              },
              {
                label: 'Code',
                icon: Code2,
                active: bottomDock === 'code',
                onClick: () => setBottomDock((d) => (d === 'code' ? 'none' : 'code')),
              },
              {
                label: 'APK',
                icon: Smartphone,
                active: bottomDock === 'android',
                onClick: () => setBottomDock((d) => (d === 'android' ? 'none' : 'android')),
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-md text-[11px] font-medium transition-colors ${
                  item.active
                    ? 'bg-[#8b5cf6]/20 text-white'
                    : 'text-[#8b92a6] hover:text-white hover:bg-[#1c2030]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Left Panel (Palette / Layers) */}
        <LeftPanel doc={doc} page={leftPage} onPageChange={setLeftPage} />

        {/* Center Stack (Canvas + Optional Bottom Dock) */}
        <div className="flex-1 min-w-0 flex flex-col h-full">
          <DesignCanvas
            doc={doc}
            tool={tool}
            showGrid={showGrid}
            snapGrid={snapGrid}
            useGuides={useGuides}
            zoom={zoom}
            onZoomChange={setZoom}
            fitTrigger={fitTrigger}
          />
          {bottomDock === 'code' && (
            <CodePreviewDock doc={doc} onClose={() => setBottomDock('none')} />
          )}
          {bottomDock === 'android' && (
            <AndroidExportDock
              doc={doc}
              onOpenPlugins={() => setShowPlugins(true)}
              onClose={() => setBottomDock('none')}
            />
          )}
        </div>

        {/* Right Inspector */}
        <InspectorPanel
          doc={doc}
          page={inspectorPage}
          onPageChange={setInspectorPage}
          onOpenPlugins={() => setShowPlugins(true)}
        />
      </div>

      {/* Quiet Footer Summary Bar */}
      <footer className="h-7 px-3 bg-[#0f1219] border-t border-[#1d212c] flex items-center justify-between text-[11px] text-[#8b92a6] shrink-0 select-none">
        <div className="truncate text-[#9aa3b8]">
          {doc.statusMessage || `${doc.project.name}${doc.dirty ? ' · ungespeichert' : ''}`}
        </div>
        <div className="flex items-center gap-2 font-mono tabular-nums whitespace-nowrap shrink-0">
          <span>{doc.project.screens.length} Screens</span>
          <span>·</span>
          <span>{totalElements} Elemente</span>
          <span>·</span>
          <span>{doc.project.connections.length} Verbindungen</span>
          {activePluginCount > 0 && (
            <>
              <span>·</span>
              <span className="text-[#c4b5fd]">{activePluginCount} Plugins</span>
            </>
          )}
          {doc.selection.length > 0 && (
            <>
              <span>·</span>
              <span className="text-[#c4b5fd]">{doc.selection.length} ausgewählt</span>
            </>
          )}
          <span>·</span>
          <span>Raster {doc.project.grid} dp</span>
          <span>·</span>
          <span className="hidden md:inline">{doc.project.packageName}</span>
        </div>
      </footer>

      {/* Interactive Preview Simulator */}
      {showPreview && (
        <PreviewModal
          project={doc.project}
          mediaVersion={doc.mediaVersion}
          onClose={() => setShowPreview(false)}
        />
      )}

      {/* Plugins & Dependencies Modal */}
      {showPlugins && <PluginsModal doc={doc} onClose={() => setShowPlugins(false)} />}
    </div>
  );
};

export default App;
