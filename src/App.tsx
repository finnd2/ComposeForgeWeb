import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  Blocks,
  Code2,
  Download,
  FilePlus2,
  Film,
  FolderOpen,
  GitBranch,
  Grid3X3,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Magnet,
  Maximize2,
  MousePointer2,
  Package,
  Languages,
  Palette,
  Play,
  Puzzle,
  Redo2,
  Ruler,
  Save,
  Settings2,
  Smartphone,
  Sparkles,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { downloadExportZip, prepareKotlinComposeFiles } from './core/androidTemplate';
import { AndroidExportDock } from './components/AndroidExportDock';
import { AnimationTimelineDock } from './components/AnimationTimelineDock';
import { CodePreviewDock } from './components/CodePreviewDock';
import { DesignCanvas } from './components/DesignCanvas';
import { InspectorPanel } from './components/InspectorPanel';
import { LeftPanel } from './components/LeftPanel';
import { PluginsModal } from './components/PluginsModal';
/**
 * The preview is a modal that most sessions never open, and it pulls in the whole runtime interpreter
 * (`previewExecutor`, `previewRuntime`, `visibility`) plus every renderer's interactive behaviour.
 * Loading it on demand keeps that out of the startup path; the `<Suspense>` boundary below covers the
 * one-frame gap so the click never looks like it did nothing.
 */
const PreviewModal = lazy(() =>
  import('./components/PreviewModal').then((m) => ({ default: m.PreviewModal })),
);
import { TemplatesModal } from './components/TemplatesModal';
import { ThemeStudioModal } from './components/ThemeStudioModal';
import { useDocument } from './hooks/useDocument';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PersistenceBanner } from './components/PersistenceBanner';
import { CrashRecoveryActions } from './components/CrashRecoveryActions';
import { installGlobalErrorCapture } from './core/diagnostics';
import { useUnsavedGuard } from './hooks/useUnsavedGuard';
import { useConfirm } from './hooks/useConfirm';
import { SaveStatus } from './components/SaveStatus';
import { useLocale } from './hooks/useLocale';
import { LOCALE_LABELS } from './i18n';

/**
 * Shown for the frame or two while the preview chunk loads.
 *
 * Deliberately the same shape as the modal itself (dark scrim, centred panel) so the transition does
 * not flash the editor behind it. The preview is local, so this is usually not visible at all.
 */
const PreviewLoading: React.FC = () => (
  <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
    <div className="w-full max-w-md bg-[#161b29] border border-[#242c40] rounded-xl p-6 text-center space-y-2">
      <div className="text-sm font-medium text-white">Interaktive Vorschau</div>
      <div className="text-xs text-[#8e96aa]">wird geladen …</div>
    </div>
  </div>
);

export const App: React.FC = () => {
  const doc = useDocument();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Async throws outside React's tree would otherwise vanish. Mounted once.
  useEffect(() => installGlobalErrorCapture(), []);

  const { locale, setLocale } = useLocale();
  const { guard, dialog: unsavedDialog } = useUnsavedGuard(doc);
  const { promptText, dialog: promptDialog } = useConfirm();

  /** Replaces the document only after the unsaved-work guard has been satisfied. */
  const guardedAction = async (description: string, run: () => void) => {
    if (await guard(description)) run();
  };

  const [leftPage, setLeftPage] = useState<'palette' | 'snippets' | 'layers'>('palette');
  const [inspectorPage, setInspectorPage] = useState<'props' | 'motion' | 'logic' | 'project'>(
    'props',
  );
  const [bottomDock, setBottomDock] = useState<'none' | 'motion' | 'code' | 'android'>('none');
  const [motionTimeMs, setMotionTimeMs] = useState<number | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [showPlugins, setShowPlugins] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showThemeStudio, setShowThemeStudio] = useState(false);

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

  // Reset motion scrub when closing the timeline dock
  useEffect(() => {
    if (bottomDock !== 'motion') {
      setMotionTimeMs(null);
    }
  }, [bottomDock]);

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
        void doc.saveProjectJson();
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
      } else if (!mod && e.key.toLowerCase() === 'm') {
        setBottomDock((d) => (d === 'motion' ? 'none' : 'motion'));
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
    const input = e.currentTarget;
    void guardedAction(`Öffnen: ${file.name}`, () => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          doc.importProjectJson(reader.result);
        }
      };
      reader.readAsText(file);
    });
    input.value = '';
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
        ? 'bg-[#7c5cff]/22 text-white border border-[#7c5cff]/55'
        : 'text-[#c3c8d6] hover:text-white hover:bg-[#1a2030] border border-transparent'
    }`;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#090b10] text-[#e6e9f2] overflow-hidden">
      {/* Unsaved-work confirmation for destructive document actions */}
      {unsavedDialog}
      {/* In-app text prompt (component naming); window.prompt is suppressed in iframes */}
      {promptDialog}

      {/* Hidden file picker for opening .composeforge.json */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleOpenFile}
      />

      {/* Storage failure = blocking, honest, actionable */}
      <PersistenceBanner doc={doc} />

      {/* Modern Studio Dark 3-Zone Top Toolbar */}
      <header className="h-11 bg-[#0f1219] border-b border-[#202636] px-2.5 flex items-center gap-1 shrink-0 select-none">
        {/* Zone 1: Brand + Project File Controls */}
        <div className="flex items-center gap-2 pr-2.5 mr-1 border-r border-[#202636] shrink-0">
          <span className="text-sm font-bold tracking-tight text-[#c4b5fd] whitespace-nowrap">
            ◆ ComposeForge
          </span>
        </div>

        <button
          type="button"
          onClick={() => void guardedAction('Neues Projekt', doc.newProject)}
          className={toolBtnCls()}
          title="Neues leeres Projekt"
        >
          <FilePlus2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setShowTemplates(true)}
          className={toolBtnCls(showTemplates)}
          title="App-Vorlagen & Screen-Bausteine"
        >
          <LayoutTemplate className="w-3.5 h-3.5 text-[#b5a3ff]" />
          <span>Vorlagen</span>
        </button>
        <button
          type="button"
          onClick={() => setShowThemeStudio(true)}
          className={toolBtnCls(showThemeStudio)}
          title="Material 3 Theme-Studio öffnen"
        >
          <Palette className="w-3.5 h-3.5 text-[#b5a3ff]" />
          <span>Theme</span>
        </button>
        {/* Before this button existed, `de.ts` was unreachable: the confirm dialogs and status line
            rendered in English next to a German header, and nothing could change that. */}
        <button
          type="button"
          onClick={() => setLocale(locale === 'de' ? 'en' : 'de')}
          className={toolBtnCls()}
          title={`Studio-Sprache: ${LOCALE_LABELS[locale]}`}
          aria-label={`Studio language: ${LOCALE_LABELS[locale]}`}
        >
          <Languages className="w-3.5 h-3.5 text-[#b5a3ff]" />
          <span>{locale.toUpperCase()}</span>
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className={toolBtnCls()}
          title="ComposeForge JSON-Projekt öffnen"
        >
          <FolderOpen className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void doc.saveProjectJson()}
          className={toolBtnCls(Boolean(doc.persistProblem))}
          title="Projekt speichern (Strg+S) – schreibt direkt in die gewählte Datei"
        >
          <Save className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-[#202636] mx-1 shrink-0" />

        {/* Zone 2: History, Canvas Tools, Snap & Zoom */}
        <button
          type="button"
          onClick={doc.undo}
          disabled={!doc.canUndo}
          className={`${toolBtnCls()} disabled:opacity-30`}
          title="Rückgängig (Strg+Z)"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={doc.redo}
          disabled={!doc.canRedo}
          className={`${toolBtnCls()} disabled:opacity-30`}
          title="Wiederholen (Strg+Shift+Z)"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-[#202636] mx-1 shrink-0" />

        <button
          type="button"
          onClick={() => setTool('select')}
          className={toolBtnCls(tool === 'select')}
          title="Auswahl (V)"
        >
          <MousePointer2 className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Auswahl</span>
        </button>
        <button
          type="button"
          onClick={() => setTool('connect')}
          className={toolBtnCls(tool === 'connect')}
          title="Verbinden: Von Element zu Element ziehen (C)"
        >
          <GitBranch className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Verbinden</span>
        </button>

        <div className="w-px h-5 bg-[#202636] mx-1 shrink-0" />

        <button
          type="button"
          onClick={() => setShowGrid((v) => !v)}
          className={toolBtnCls(showGrid)}
          title="Raster anzeigen (G)"
        >
          <Grid3X3 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setSnapGrid((v) => !v)}
          className={toolBtnCls(snapGrid)}
          title="Am Raster einrasten (S)"
        >
          <Magnet className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setUseGuides((v) => !v)}
          className={toolBtnCls(useGuides)}
          title="Hilfslinien (H)"
        >
          <Ruler className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-[#202636] mx-1 shrink-0" />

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

        {/* Zone 3: Motion, Preview, Docks & Primary Export CTA */}
        <div className="ml-auto flex items-center gap-1.5 pl-2 shrink-0">
          <button
            type="button"
            onClick={() => setBottomDock((d) => (d === 'motion' ? 'none' : 'motion'))}
            className={toolBtnCls(bottomDock === 'motion')}
            title="Animation Timeline öffnen/schließen (M)"
          >
            <Film className="w-3.5 h-3.5 text-[#b5a3ff]" />
            <span>Motion</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPreview(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-[#171c28] border border-[#2a3146] hover:border-[#7c5cff] text-white transition-colors whitespace-nowrap shrink-0"
            title="Interaktive Vorschau starten"
          >
            <Play className="w-3.5 h-3.5 text-emerald-400" />
            <span>Vorschau</span>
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
            title="Android-Projekt exportieren, Diff ansehen, Build vorbereiten"
          >
            <Package className="w-3.5 h-3.5" />
            <span>Android</span>
          </button>
          <button
            type="button"
            onClick={handleQuickKotlinExport}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#7c5cff] hover:bg-[#8d70ff] text-white transition-colors whitespace-nowrap shrink-0"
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
        <nav className="w-[70px] shrink-0 bg-[#0f1219] border-r border-[#202636] py-2 px-1.5 flex flex-col gap-1 select-none overflow-y-auto">
          {(
            [
              {
                label: 'Elemente',
                icon: LayoutGrid,
                active: leftPage === 'palette',
                onClick: () => setLeftPage('palette'),
              },
              {
                label: 'Blöcke',
                icon: Blocks,
                active: leftPage === 'snippets',
                onClick: () => setLeftPage('snippets'),
              },
              {
                label: 'Ebenen',
                icon: Layers,
                active: leftPage === 'layers',
                onClick: () => setLeftPage('layers'),
              },
              {
                label: 'Vorlagen',
                icon: LayoutTemplate,
                active: showTemplates,
                onClick: () => setShowTemplates(true),
              },
              {
                label: 'Theme',
                icon: Palette,
                active: showThemeStudio,
                onClick: () => setShowThemeStudio(true),
              },
              {
                label: 'Motion',
                icon: Sparkles,
                active: bottomDock === 'motion' || inspectorPage === 'motion',
                onClick: () => {
                  setInspectorPage('motion');
                  setBottomDock((d) => (d === 'motion' ? 'none' : 'motion'));
                },
              },
              {
                label: 'Logik',
                icon: GitBranch,
                active: inspectorPage === 'logic',
                onClick: () => setInspectorPage('logic'),
              },
              {
                label: activePluginCount > 0 ? `Plugins (${activePluginCount})` : 'Plugins',
                icon: Puzzle,
                active: showPlugins,
                onClick: () => setShowPlugins(true),
              },
              {
                label: 'Projekt',
                icon: Settings2,
                active: inspectorPage === 'project',
                onClick: () => setInspectorPage('project'),
              },
              {
                label: 'Android',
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
                className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-md text-[10px] font-medium transition-colors ${
                  item.active
                    ? 'bg-[#7c5cff]/20 text-white'
                    : 'text-[#8e96aa] hover:text-white hover:bg-[#171c28]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Left Panel (Palette / Snippets / Layers) */}
        <ErrorBoundary label="Elementleiste" resetKeys={[leftPage]}>
          <LeftPanel doc={doc} page={leftPage} onPageChange={setLeftPage} />
        </ErrorBoundary>

        {/* Center Stack (Canvas + Optional Bottom Dock) */}
        <div className="flex-1 min-w-0 flex flex-col h-full">
          <ErrorBoundary
            label="Zeichenfläche"
            resetKeys={[doc.activeScreenId, zoom]}
            variant="panel"
          >
          <DesignCanvas
            doc={doc}
            tool={tool}
            showGrid={showGrid}
            snapGrid={snapGrid}
            useGuides={useGuides}
            zoom={zoom}
            onZoomChange={setZoom}
            fitTrigger={fitTrigger}
            motionTimeMs={motionTimeMs}
            onOpenMotion={() => {
              setInspectorPage('motion');
              setBottomDock('motion');
            }}
          />
          </ErrorBoundary>
          {bottomDock === 'motion' && (
            <ErrorBoundary label="Animations-Timeline" resetKeys={[bottomDock]}>
              <AnimationTimelineDock
                doc={doc}
                motionTimeMs={motionTimeMs}
                onMotionTimeChange={setMotionTimeMs}
                onSelectElementMotion={() => setInspectorPage('motion')}
                onClose={() => setBottomDock('none')}
              />
            </ErrorBoundary>
          )}
          {bottomDock === 'code' && (
            <ErrorBoundary label="Code-Vorschau" resetKeys={[bottomDock]}>
              <CodePreviewDock doc={doc} onClose={() => setBottomDock('none')} />
            </ErrorBoundary>
          )}
          {bottomDock === 'android' && (
            <ErrorBoundary label="Android-Export" resetKeys={[bottomDock]}>
              <AndroidExportDock
                doc={doc}
                onOpenPlugins={() => setShowPlugins(true)}
                onClose={() => setBottomDock('none')}
              />
            </ErrorBoundary>
          )}
        </div>

        {/* Right Inspector — resets when the selection changes, so a broken element does not
            lock the panel for the rest of the session. */}
        <ErrorBoundary
          label="Inspektor"
          resetKeys={[inspectorPage, doc.selection.join(','), doc.activeScreenId]}
        >
          <InspectorPanel
            doc={doc}
            page={inspectorPage}
            onPageChange={setInspectorPage}
            onOpenPlugins={() => setShowPlugins(true)}
            onOpenTheme={() => setShowThemeStudio(true)}
            onOpenTimeline={() => setBottomDock('motion')}
            promptText={promptText}
          />
        </ErrorBoundary>
      </div>

      {/* Quiet Footer Summary Bar */}
      <footer className="h-7 px-3 bg-[#0f1219] border-t border-[#202636] flex items-center justify-between text-[11px] text-[#8e96aa] shrink-0 select-none">
        <div className="flex min-w-0 items-center gap-2 truncate text-[#9aa3b8]">
          <span
            className={
              doc.statusMessage
                ? doc.statusLevel === 'error'
                  ? 'truncate text-[#ff8f8f]'
                  : 'truncate text-[#c8b6ff]'
                : 'truncate'
            }
            title={doc.statusMessage || undefined}
          >
            {doc.statusMessage || doc.project.name}
          </span>
          {!doc.statusMessage && (
            <>
              <span className="text-[#4a5165]">·</span>
              <SaveStatus doc={doc} />
            </>
          )}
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
              <span className="text-[#b5a3ff]">{activePluginCount} Plugins</span>
            </>
          )}
          {doc.selection.length > 0 && (
            <>
              <span>·</span>
              <span className="text-[#b5a3ff]">{doc.selection.length} ausgewählt</span>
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
        <ErrorBoundary label="Vorschau" variant="modal" resetKeys={[showPreview]}>
          <Suspense fallback={<PreviewLoading />}>
            <PreviewModal
              project={doc.project}
              mediaVersion={doc.mediaVersion}
              onClose={() => setShowPreview(false)}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Templates & Snippets Modal */}
      {showTemplates && (
        <ErrorBoundary label="Vorlagen" variant="modal" resetKeys={[showTemplates]}>
          <TemplatesModal doc={doc} onClose={() => setShowTemplates(false)} />
        </ErrorBoundary>
      )}

      {/* Material 3 Theme Studio Modal */}
      {showThemeStudio && (
        <ErrorBoundary label="Theme-Studio" variant="modal" resetKeys={[showThemeStudio]}>
          <ThemeStudioModal doc={doc} onClose={() => setShowThemeStudio(false)} />
        </ErrorBoundary>
      )}

      {/* Plugins & Dependencies Modal */}
      {showPlugins && (
        <ErrorBoundary label="Plugins" variant="modal" resetKeys={[showPlugins]}>
          <PluginsModal doc={doc} onClose={() => setShowPlugins(false)} />
        </ErrorBoundary>
      )}
    </div>
  );
};

export default App;
