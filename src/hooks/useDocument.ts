import { useCallback, useEffect, useRef, useState } from 'react';
import { createDemoProject } from '../core/demo';
import { runMutation } from '../core/tx';
import {
  BASE_PROPS,
  allElements,
  buildContainerMembership,
  cleanConnections,
  cloneBlocksForCopy,
  cloneProject,
  createEmptyProject,
  ensureElementBlocks,
  ensureProjectBlocks,
  findElement,
  findScreen,
  isNavAction,
  isStackContainer,
  normalizeProject,
  uid,
  type Block,
  type ConnAction,
  type Element,
  type Project,
  type Screen,
  type StateVar,
  type StateVarType,
} from '../core/model';
import {
  deleteMediaAsset,
  isExternalHttpUrl,
  isIdbMediaRef,
  resolveAllMediaDataUrls,
  saveMediaDataUrl,
} from '../core/mediaStore';
import {
  computeStaggeredDelays,
  createDefaultMotion,
  createDefaultScreenTransition,
  type ElementMotion,
  type ScreenTransition,
} from '../core/motion';
import {
  getEnabledPluginWidgets,
  type PluginManifest,
} from '../core/plugins';
import { WIDGET_MAP, getWidgetDef, routeOf } from '../core/registry';
import { loadSnippetPreset } from '../core/presets.index';
import { instantiateSnippet } from '../core/presets.ops';
import { applyThemeToProject, type AppTheme } from '../core/theme';
import {
  downloadText,
  latestJournalEntry,
  loadProjectCache,
  loadProjectHandle,
  persistProjectCache,
  pushJournalEntry,
  saveProjectToDisk,
  storageAvailable,
  supportsFileSystemAccess,
  type PersistFailure,
} from '../core/persistence';
import { describeMigration, CURRENT_SCHEMA_VERSION } from '../core/migrations';
import { t } from '../i18n';
import { recordAction, recordError } from '../core/diagnostics';
import {
  UNDO_COALESCE_MS,
  coalesceKey as undoCoalesceKey,
  nextUndoMarker,
  shouldCoalesceUndo,
  type UndoMarker,
} from '../core/undoCoalesce';

const MAX_HISTORY = 80;
/** Autosave debounce: long enough to coalesce typing, short enough that a crash loses little. */
const AUTOSAVE_DEBOUNCE_MS = 400;

interface LoadResult {
  project: Project;
  /** Non-fatal facts about the load (migration, recovery) to surface in the status bar. */
  notice: string;
  /** Blocking problem the UI must show. */
  problem: PersistFailure | null;
}

/**
 * Loads the working document.
 *
 * Order: autosave cache → recovery journal → demo project. A corrupt cache is not fatal: the
 * journal exists precisely so a damaged document can be stepped back.
 */
function loadInitialProject(): LoadResult {
  const cached = loadProjectCache();
  if (cached) {
    try {
      let notice = '';
      const parsed = JSON.parse(cached.json) as Record<string, unknown>;
      const project = normalizeProject(parsed, {
        onMigration: (result) => {
          notice = describeMigration(result);
          if (result.futureVersion) {
            recordError({
              kind: 'persistence',
              message: describeMigration(result),
              context: { fromVersion: result.fromVersion },
            });
          }
        },
      });
      return { project, notice, problem: null };
    } catch (error) {
      recordError({
        kind: 'persistence',
        message: 'Autosave konnte nicht gelesen werden.',
        stack: error instanceof Error ? error.stack : undefined,
      });
      const journal = latestJournalEntry();
      if (journal) {
        try {
          const project = normalizeProject(JSON.parse(journal.json) as Record<string, unknown>);
          return {
            project,
            notice: t('persist.restoredFrom', {
              date: new Date(journal.at).toLocaleString('de-DE'),
            }),
            problem: null,
          };
        } catch {
          /* fall through to demo */
        }
      }
      return {
        project: createDemoProject(),
        notice: '',
        problem: {
          reason: 'unknown',
          message: t('persist.corrupted'),
        },
      };
    }
  }
  return { project: createDemoProject(), notice: '', problem: null };
}

export function useDocument() {
  // Load exactly once: a second load would advance the deterministic id sequence twice over and
  // (more importantly) parse the project twice on every mount.
  const [initialLoad] = useState<LoadResult>(() => loadInitialProject());
  const [project, setProjectState] = useState<Project>(() => initialLoad.project);
  const [activeScreenId, setActiveScreenId] = useState<string>(
    () => initialLoad.project.startScreen || initialLoad.project.screens[0].id,
  );
  const [selection, setSelection] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [statusLevel, setStatusLevel] = useState<'info' | 'error'>('info');
  /** Blocking persistence problem (quota, unavailable storage). Cleared by a successful save. */
  const [persistProblem, setPersistProblem] = useState<PersistFailure | null>(initialLoad.problem);
  /** Last autosave that actually reached storage, for the honest "saved" indicator. */
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [savedToFile, setSavedToFile] = useState<string | null>(null);

  const projectRef = useRef(project);
  projectRef.current = project;
  const activeScreenIdRef = useRef(activeScreenId);
  activeScreenIdRef.current = activeScreenId;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;

  const undoStackRef = useRef<Project[]>([]);
  const redoStackRef = useRef<Project[]>([]);
  const gestureSnapRef = useRef<Project | null>(null);
  const clipboardRef = useRef<Element[]>([]);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [mediaVersion, setMediaVersion] = useState(0);

  // Hydrate idb:// media assets into memory cache and migrate legacy base64 blobs out of localStorage
  useEffect(() => {
    let cancelled = false;
    const elements = allElements(project);
    const idbRefs = elements
      .map((e) => e.props.src || '')
      .filter((s) => isIdbMediaRef(s));
    const legacyInline = elements.filter(
      (e) => typeof e.props.src === 'string' && e.props.src.startsWith('data:image/'),
    );

    if (idbRefs.length > 0) {
      resolveAllMediaDataUrls(idbRefs).then(() => {
        if (!cancelled) setMediaVersion((v) => v + 1);
      });
    }

    if (legacyInline.length > 0) {
      Promise.all(
        legacyInline.map(async (el) => {
          const { ref } = await saveMediaDataUrl(
            el.props.src,
            el.props.srcName || `${el.name}.png`,
          );
          return { id: el.id, ref };
        }),
      ).then((migrated) => {
        if (cancelled || migrated.length === 0) return;
        const byId = new Map(migrated.map((m) => [m.id, m.ref]));
        setProjectState((prev) => ({
          ...prev,
          screens: prev.screens.map((s) => ({
            ...s,
            elements: s.elements.map((el) => {
              const ref = byId.get(el.id);
              return ref ? { ...el, props: { ...el.props, src: ref } } : el;
            }),
          })),
        }));
        setMediaVersion((v) => v + 1);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [project]);

  /**
   * Autosave.
   *
   * Debounced (typing used to write the whole project on every keystroke) and, critically,
   * **loud on failure**: a quota error now raises a blocking banner instead of being swallowed.
   * Flushes on pagehide/visibilitychange so a closing tab does not lose the last edit.
   */
  const saveTimerRef = useRef<number | null>(null);
  const pendingProjectRef = useRef<Project | null>(null);

  const writeCache = useCallback((value: Project) => {
    if (!storageAvailable()) {
      setPersistProblem({
        reason: 'unavailable',
        message: t('persist.unavailableHint'),
      });
      return false;
    }
    const result = persistProjectCache(value);
    if (!result.ok) {
      const failure = result.failure ?? { reason: 'unknown', message: 'Autosave fehlgeschlagen.' };
      setPersistProblem(failure);
      recordError({ kind: 'persistence', message: failure.message, context: { reason: failure.reason } });
      return false;
    }
    setPersistProblem(null);
    setLastSavedAt(Date.now());
    return true;
  }, []);

  const flushAutosave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingProjectRef.current;
    if (pending) {
      writeCache(pending);
      pendingProjectRef.current = null;
    }
  }, [writeCache]);

  useEffect(() => {
    pendingProjectRef.current = project;
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      const pending = pendingProjectRef.current;
      pendingProjectRef.current = null;
      if (pending) writeCache(pending);
    }, AUTOSAVE_DEBOUNCE_MS);
  }, [project, writeCache]);

  // A closing or backgrounded tab must not lose the pending edit.
  useEffect(() => {
    const onHide = () => flushAutosave();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      flushAutosave();
    };
  }, [flushAutosave]);

  // Surface a load notice (migration / recovery) once, after mount.
  useEffect(() => {
    if (initialLoad.notice) setStatusMessage(initialLoad.notice);
    // Intentionally mount-only: the notice describes the load, not subsequent edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep activeScreenId valid
  const activeScreen: Screen =
    findScreen(project, activeScreenId) ?? project.screens[0];

  const statusTimerRef = useRef<number | null>(null);

  /**
   * Transient status message.
   *
   * Auto-expires (5 s) so the footer returns to the project/saved indicator — a message that stays
   * forever reads as state, not as an event. Pass `level='error'` for failures: those persist until
   * the next successful action, because an expiring error hides that the last action did not happen.
   */
  const notify = useCallback((msg: string, level: 'info' | 'error' = 'info') => {
    setStatusMessage(msg);
    setStatusLevel(level);
    recordAction(msg);
    if (statusTimerRef.current !== null) window.clearTimeout(statusTimerRef.current);
    statusTimerRef.current = null;
    // Errors are state until the user does something that succeeds: expiring them would hide the
    // fact that the last action failed. Info messages are events and must get out of the way.
    if (level === 'error') return;
    statusTimerRef.current = window.setTimeout(() => {
      statusTimerRef.current = null;
      setStatusMessage('');
    }, 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimerRef.current !== null) window.clearTimeout(statusTimerRef.current);
    };
  }, []);

  const pushUndo = useCallback((snapshot: Project) => {
    undoStackRef.current.push(cloneProject(snapshot));
    if (undoStackRef.current.length > MAX_HISTORY) {
      undoStackRef.current.shift();
    }
    redoStackRef.current = [];
    setDirty(true);
    setHistoryVersion((v) => v + 1);
  }, []);

  /**
   * Coalescing key for undo entries.
   *
   * Typing in a text field, dragging a slider or holding an arrow key produced one history entry
   * *per keystroke* — 80 entries of a single sentence. Consecutive edits carrying the same
   * `coalesceKey` inside `UNDO_COALESCE_MS` collapse into the first snapshot, so one gesture is one
   * undo step. A different key (or a pause) starts a new step.
   *
   * The full patch-command model is planned separately; this removes the worst offender without
   * changing the shape of history.
   */
  const lastUndoRef = useRef<UndoMarker | null>(null);

  const mutate = useCallback(
    (fn: (draft: Project) => void, recordUndo = true, coalesceKey = '') => {
      const current = projectRef.current;
      const now = Date.now();
      const coalesce =
        recordUndo
        && shouldCoalesceUndo(lastUndoRef.current, coalesceKey, now, UNDO_COALESCE_MS);

      // Apply to a draft first: a throwing mutation must leave the document, the history and the
      // dirty flag exactly as they were. `runMutation` is pure, so the guarantee is unit-tested.
      const outcome = runMutation(current, cloneProject, fn);
      if (!outcome.ok) {
        recordError({
          kind: 'error',
          message: 'Änderung konnte nicht angewendet werden; das Projekt bleibt unverändert.',
          stack: outcome.error instanceof Error ? outcome.error.stack : undefined,
          context: { coalesceKey },
        });
        notify('Änderung fehlgeschlagen – das Projekt bleibt unverändert.', 'error');
        return;
      }
      const next = outcome.value;

      if (recordUndo) {
        // Only now is there a change worth an undo step. `current` is still the pre-edit state.
        if (!coalesce) pushUndo(current);
        lastUndoRef.current = nextUndoMarker(coalesceKey, now);
      } else {
        lastUndoRef.current = null;
      }

      setProjectState(next);
    },
    [pushUndo, notify],
  );

  const beginGesture = useCallback(() => {
    gestureSnapRef.current = cloneProject(projectRef.current);
  }, []);

  const endGesture = useCallback(() => {
    if (gestureSnapRef.current) {
      const before = JSON.stringify(gestureSnapRef.current);
      const after = JSON.stringify(projectRef.current);
      if (before !== after) {
        pushUndo(gestureSnapRef.current);
      }
      gestureSnapRef.current = null;
    }
  }, [pushUndo]);

  const undo = useCallback(() => {
    lastUndoRef.current = null;
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    redoStackRef.current.push(cloneProject(projectRef.current));
    ensureProjectBlocks(prev);
    setProjectState(prev);
    if (!findScreen(prev, activeScreenIdRef.current)) {
      setActiveScreenId(prev.screens[0].id);
    }
    const screen = findScreen(prev, activeScreenIdRef.current) ?? prev.screens[0];
    const validIds = new Set(screen.elements.map((e) => e.id));
    setSelection((sel) => sel.filter((id) => validIds.has(id)));
    setDirty(true);
    setHistoryVersion((v) => v + 1);
  }, []);

  const redo = useCallback(() => {
    lastUndoRef.current = null;
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current.push(cloneProject(projectRef.current));
    ensureProjectBlocks(next);
    setProjectState(next);
    if (!findScreen(next, activeScreenIdRef.current)) {
      setActiveScreenId(next.screens[0].id);
    }
    const screen = findScreen(next, activeScreenIdRef.current) ?? next.screens[0];
    const validIds = new Set(screen.elements.map((e) => e.id));
    setSelection((sel) => sel.filter((id) => validIds.has(id)));
    setDirty(true);
    setHistoryVersion((v) => v + 1);
  }, []);

  const setActiveScreen = useCallback((screenId: string) => {
    if (findScreen(projectRef.current, screenId)) {
      setActiveScreenId(screenId);
      setSelection([]);
    }
  }, []);

  const addScreen = useCallback(
    (name?: string) => {
      const newId = uid('screen');
      mutate((p) => {
        p.screens.push({
          id: newId,
          name: name || `Screen ${p.screens.length + 1}`,
          bg: p.theme?.background || '#F8FAFC',
          elements: [],
          statusBarsPadding: null,
          scrollable: false,
          transition: createDefaultScreenTransition(),
        });
      });
      setActiveScreenId(newId);
      setSelection([]);
    },
    [mutate],
  );

  const duplicateScreen = useCallback(
    (screenId: string) => {
      const src = findScreen(projectRef.current, screenId);
      if (!src) return;
      const newId = uid('screen');
      mutate((p) => {
        const original = findScreen(p, screenId);
        if (!original) return;
        const clonedElements: Element[] = original.elements.map((el) => {
          const copy: Element = {
            ...JSON.parse(JSON.stringify(el)),
            id: uid(el.type),
            blocks: cloneBlocksForCopy(el.blocks),
          };
          ensureElementBlocks(p, copy);
          return copy;
        });
        p.screens.push({
          id: newId,
          name: `${original.name} Kopie`,
          bg: original.bg,
          elements: clonedElements,
          statusBarsPadding: original.statusBarsPadding,
          scrollable: Boolean(original.scrollable),
        });
      });
      setActiveScreenId(newId);
      setSelection([]);
      notify(`Screen "${src.name}" dupliziert`);
    },
    [mutate, notify],
  );

  const renameScreen = useCallback(
    (screenId: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      mutate((p) => {
        const s = findScreen(p, screenId);
        if (s) s.name = trimmed;
      });
    },
    [mutate],
  );

  const deleteScreen = useCallback(
    (screenId: string) => {
      if (projectRef.current.screens.length < 2) return;
      let fallbackId = '';
      mutate((p) => {
        p.screens = p.screens.filter((s) => s.id !== screenId);
        fallbackId = p.screens[0].id;
        if (p.startScreen === screenId) p.startScreen = fallbackId;
        cleanConnections(p);
        ensureProjectBlocks(p);
      });
      if (activeScreenIdRef.current === screenId && fallbackId) {
        setActiveScreenId(fallbackId);
      }
      setSelection([]);
    },
    [mutate],
  );

  const setScreenField = useCallback(
    <K extends keyof Screen>(screenId: string, key: K, value: Screen[K]) => {
      mutate((p) => {
        const s = findScreen(p, screenId);
        if (s) s[key] = value;
      });
    },
    [mutate],
  );

  const setProjectField = useCallback(
    <K extends keyof Project>(key: K, value: Project[K]) => {
      mutate((p) => {
        p[key] = value;
      });
    },
    [mutate],
  );

  const addElement = useCallback(
    (type: string, x: number, y: number) => {
      const pluginWidget = !WIDGET_MAP[type]
        ? getEnabledPluginWidgets(projectRef.current.plugins).find((w) => w.type === type)
        : undefined;
      const wd = WIDGET_MAP[type] ? getWidgetDef(type) : null;
      const w = pluginWidget?.w ?? wd?.w ?? 160;
      const h = pluginWidget?.h ?? wd?.h ?? 64;
      const label = pluginWidget?.label ?? wd?.label ?? type;
      const event = wd?.event ?? '';
      const id = uid(type);
      mutate((p) => {
        const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
        const count = p.screens.flatMap((s) => s.elements).filter((e) => e.type === type).length + 1;
        const name = `${label} ${count}`;
        const actionId = event ? `${routeOf(name)}_${event}` : '';
        const extraProps = pluginWidget
          ? {
              text: pluginWidget.defaultText ?? pluginWidget.label,
              bg: pluginWidget.bg ?? '#EADDFF',
              fg: pluginWidget.fg ?? '#1C1B1F',
              radius: pluginWidget.radius ?? 12,
            }
          : (wd?.props ?? {});
        const el: Element = {
          id,
          type,
          name,
          x,
          y,
          w,
          h,
          actionId,
          props: { ...BASE_PROPS, ...extraProps },
          scaleMode: 'inherit',
          blocks: [],
          animations: createDefaultMotion(),
        };
        ensureElementBlocks(p, el);
        screen.elements.push(el);
      });
      setSelection([id]);
    },
    [mutate],
  );

  const addElementAtCenter = useCallback(
    (type: string) => {
      const p = projectRef.current;
      const pluginWidget = !WIDGET_MAP[type]
        ? getEnabledPluginWidgets(p.plugins).find((w) => w.type === type)
        : undefined;
      const wd = WIDGET_MAP[type] ? getWidgetDef(type) : null;
      const w = pluginWidget?.w ?? wd?.w ?? 160;
      const h = pluginWidget?.h ?? wd?.h ?? 64;
      const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
      const g = p.grid;
      const off = (screen.elements.length % 6) * g * 2;
      const x = Math.round((p.device.w - w) / 2 / g) * g;
      const y = Math.round((p.device.h / 3 - h / 2 + off) / g) * g;
      addElement(type, x, y);
    },
    [addElement],
  );

  /**
   * Creates a component from the current selection.
   *
   * The selection *moves* into the master (positions rebased to the selection's bounding box) and is
   * replaced on the screen by one instance. Doing it in one transaction matters: a half-done
   * conversion would leave elements in neither the screen nor the component.
   */
  const createComponentFromSelection = useCallback(
    (name: string) => {
      const sel = new Set(selectionRef.current);
      if (sel.size === 0) {
        notify('Wähle zuerst Elemente aus, um eine Komponente zu erstellen.', 'error');
        return;
      }
      const currentScreen = findScreen(projectRef.current, activeScreenIdRef.current) ?? projectRef.current.screens[0];
      const prePicked = currentScreen.elements.filter((e) => sel.has(e.id));
      if (prePicked.some((e) => e.type === 'component')) {
        notify('Verschachtelte Komponenten werden noch nicht unterstützt.', 'error');
        return;
      }
      let instanceId = '';
      let createdId = '';
      mutate((p) => {
        const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
        const picked = screen.elements.filter((e) => sel.has(e.id));
        if (picked.length === 0) return;
        const minX = Math.min(...picked.map((e) => e.x));
        const minY = Math.min(...picked.map((e) => e.y));
        const maxX = Math.max(...picked.map((e) => e.x + e.w));
        const maxY = Math.max(...picked.map((e) => e.y + e.h));

        createdId = uid('cmp');
        // Overridable = the elements that carry text or media; those are the only per-instance edits.
        const overridable = picked
          .filter((e) => e.type === 'text' || e.type === 'button' || e.type === 'image')
          .map((e) => e.id);

        p.components.push({
          id: createdId,
          name: name.trim() || 'Komponente',
          w: Math.max(1, maxX - minX),
          h: Math.max(1, maxY - minY),
          overridable,
          elements: picked.map((e) => ({
            ...JSON.parse(JSON.stringify(e)),
            x: e.x - minX,
            y: e.y - minY,
          })),
        });

        instanceId = uid('component');
        screen.elements = screen.elements.filter((e) => !sel.has(e.id));
        screen.elements.push({
          id: instanceId,
          type: 'component',
          name: name.trim() || 'Komponente',
          x: minX,
          y: minY,
          w: Math.max(1, maxX - minX),
          h: Math.max(1, maxY - minY),
          actionId: '',
          props: { ...BASE_PROPS, componentId: createdId },
          scaleMode: 'inherit',
          blocks: [],
          animations: createDefaultMotion(),
        });
        cleanConnections(p);
        ensureProjectBlocks(p);
      });
      if (instanceId) {
        setSelection([instanceId]);
        notify(`Komponente "${name}" erstellt – Änderungen an der Vorlage gelten für alle Instanzen`);
      }
    },
    [mutate, notify],
  );

  /** Places an instance of an existing component on the active screen. */
  const addComponentInstance = useCallback(
    (componentId: string) => {
      mutate((p) => {
        const def = p.components.find((c) => c.id === componentId);
        if (!def) return;
        const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
        const g = p.grid;
        screen.elements.push({
          id: uid('component'),
          type: 'component',
          name: def.name,
          x: Math.round((p.device.w - def.w) / 2 / g) * g,
          y: 24,
          w: def.w,
          h: def.h,
          actionId: '',
          props: { ...BASE_PROPS, componentId: def.id },
          scaleMode: 'inherit',
          blocks: [],
          animations: createDefaultMotion(),
        });
      });
    },
    [mutate],
  );

  const renameComponent = useCallback(
    (componentId: string, name: string) => {
      mutate((p) => {
        const def = p.components.find((c) => c.id === componentId);
        if (def) def.name = name;
      });
    },
    [mutate],
  );

  /** Deleting a master keeps the instances visible but flags them as orphaned via validation. */
  const deleteComponent = useCallback(
    (componentId: string) => {
      mutate((p) => {
        p.components = p.components.filter((c) => c.id !== componentId);
      });
      notify('Komponenten-Vorlage gelöscht – bestehende Instanzen müssen neu zugewiesen werden', 'error');
    },
    [mutate, notify],
  );

  const deleteSelected = useCallback(() => {
    const sel = new Set(selectionRef.current);
    if (sel.size === 0) return;
    mutate((p) => {
      const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
      screen.elements = screen.elements.filter((e) => !sel.has(e.id));
      cleanConnections(p);
      ensureProjectBlocks(p);
    });
    setSelection([]);
  }, [mutate]);

  const duplicateSelected = useCallback(() => {
    const sel = new Set(selectionRef.current);
    if (sel.size === 0) return;
    const newIds: string[] = [];
    mutate((p) => {
      const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
      const src = screen.elements.filter((e) => sel.has(e.id));
      for (const e of src) {
        const wd = getWidgetDef(e.type);
        const name = `${e.name} Kopie`;
        const copyId = uid(e.type);
        const copy: Element = {
          ...JSON.parse(JSON.stringify(e)),
          id: copyId,
          name,
          x: e.x + p.grid * 2,
          y: e.y + p.grid * 2,
          actionId: wd.event ? `${routeOf(name)}_${wd.event}` : '',
          blocks: cloneBlocksForCopy(e.blocks),
        };
        ensureElementBlocks(p, copy);
        screen.elements.push(copy);
        newIds.push(copyId);
      }
    });
    setSelection(newIds);
  }, [mutate]);

  const copySelected = useCallback(() => {
    const screen = findScreen(projectRef.current, activeScreenIdRef.current) ?? projectRef.current.screens[0];
    const sel = new Set(selectionRef.current);
    clipboardRef.current = screen.elements
      .filter((e) => sel.has(e.id))
      .map((e) => JSON.parse(JSON.stringify(e)) as Element);
    if (clipboardRef.current.length > 0) {
      notify(`${clipboardRef.current.length} Element(e) kopiert`);
    }
  }, [notify]);

  const pasteClipboard = useCallback(() => {
    if (clipboardRef.current.length === 0) return;
    const newIds: string[] = [];
    mutate((p) => {
      const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
      for (const src of clipboardRef.current) {
        const wd = getWidgetDef(src.type);
        const name = `${src.name} Kopie`;
        const copyId = uid(src.type);
        const copy: Element = {
          ...JSON.parse(JSON.stringify(src)),
          id: copyId,
          name,
          x: src.x + p.grid * 2,
          y: src.y + p.grid * 2,
          actionId: wd.event ? `${routeOf(name)}_${wd.event}` : '',
          blocks: cloneBlocksForCopy(src.blocks),
        };
        ensureElementBlocks(p, copy);
        screen.elements.push(copy);
        newIds.push(copyId);
      }
    });
    setSelection(newIds);
  }, [mutate]);

  const nudge = useCallback(
    (dx: number, dy: number) => {
      const sel = new Set(selectionRef.current);
      if (sel.size === 0) return;
      mutate(
        (p) => {
          const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
          for (const e of screen.elements) {
            if (sel.has(e.id)) {
              e.x += dx;
              e.y += dy;
            }
          }
        },
        true,
        // Holding an arrow key is one gesture, not one step per repeat.
        undoCoalesceKey('nudge', [...sel].sort().join(',')),
      );
    },
    [mutate],
  );

  const updateGeometryLive = useCallback(
    (updates: Array<{ id: string; x?: number; y?: number; w?: number; h?: number }>) => {
      setProjectState((prev) => {
        const map = new Map(updates.map((u) => [u.id, u]));
        return {
          ...prev,
          screens: prev.screens.map((s) =>
            s.id !== activeScreenIdRef.current
              ? s
              : {
                  ...s,
                  elements: s.elements.map((el) => {
                    const u = map.get(el.id);
                    if (!u) return el;
                    return {
                      ...el,
                      x: u.x ?? el.x,
                      y: u.y ?? el.y,
                      w: u.w ?? el.w,
                      h: u.h ?? el.h,
                    };
                  }),
                },
          ),
        };
      });
    },
    [],
  );

  const reorderElement = useCallback(
    (elementId: string, where: 'back' | 'backward' | 'forward' | 'front') => {
      mutate((p) => {
        const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
        const idx = screen.elements.findIndex((e) => e.id === elementId);
        if (idx < 0) return;
        let target = idx;
        if (where === 'back') target = 0;
        else if (where === 'backward') target = Math.max(0, idx - 1);
        else if (where === 'forward') target = Math.min(screen.elements.length - 1, idx + 1);
        else if (where === 'front') target = screen.elements.length - 1;
        if (target === idx) return;
        const [item] = screen.elements.splice(idx, 1);
        screen.elements.splice(target, 0, item);
      });
    },
    [mutate],
  );

  const alignSelected = useCallback(
    (kind: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => {
      const sel = new Set(selectionRef.current);
      if (sel.size === 0) return;
      mutate((p) => {
        const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
        const els = screen.elements.filter((e) => sel.has(e.id));
        if (els.length === 0) return;
        const box =
          els.length === 1
            ? { x: 0, y: 0, w: p.device.w, h: p.device.h }
            : {
                x: Math.min(...els.map((e) => e.x)),
                y: Math.min(...els.map((e) => e.y)),
                w: Math.max(...els.map((e) => e.x + e.w)) - Math.min(...els.map((e) => e.x)),
                h: Math.max(...els.map((e) => e.y + e.h)) - Math.min(...els.map((e) => e.y)),
              };
        for (const el of els) {
          if (kind === 'left') el.x = Math.round(box.x);
          else if (kind === 'center') el.x = Math.round(box.x + (box.w - el.w) / 2);
          else if (kind === 'right') el.x = Math.round(box.x + box.w - el.w);
          else if (kind === 'top') el.y = Math.round(box.y);
          else if (kind === 'middle') el.y = Math.round(box.y + (box.h - el.h) / 2);
          else if (kind === 'bottom') el.y = Math.round(box.y + box.h - el.h);
        }
      });
    },
    [mutate],
  );

  const setField = useCallback(
    <K extends keyof Element>(elementId: string, key: K, value: Element[K]) => {
      mutate(
        (p) => {
          const el = findElement(p, elementId);
          if (!el) return;
          el[key] = value;
          if (key === 'actionId') ensureElementBlocks(p, el);
        },
        true,
        // Typing into the same field is one undo step, not one per keystroke.
        undoCoalesceKey('field', elementId, String(key)),
      );
    },
    [mutate],
  );

  const setProp = useCallback(
    (elementId: string, key: string, value: unknown) => {
      mutate(
        (p) => {
          const el = findElement(p, elementId);
          if (!el) return;
          el.props[key] = value;
        },
        true,
        undoCoalesceKey('prop', elementId, key),
      );
    },
    [mutate],
  );

  const uploadMedia = useCallback(
    async (elementId: string, dataUrl: string, fileName: string) => {
      const { ref } = await saveMediaDataUrl(dataUrl, fileName);
      mutate((p) => {
        const el = findElement(p, elementId);
        if (!el) return;
        el.props.src = ref;
        el.props.srcName = fileName;
      });
      setMediaVersion((v) => v + 1);
      notify(`Bild in IndexedDB gespeichert: ${fileName}`);
    },
    [mutate, notify],
  );

  const setMediaUrl = useCallback(
    (elementId: string, url: string) => {
      const trimmed = url.trim();
      if (!trimmed) {
        mutate((p) => {
          const el = findElement(p, elementId);
          if (!el) return;
          el.props.src = '';
          delete el.props.srcName;
        });
        return;
      }
      if (!isExternalHttpUrl(trimmed)) {
        notify('Bitte eine gültige http:// oder https:// Bild-URL eingeben');
        return;
      }
      mutate((p) => {
        const el = findElement(p, elementId);
        if (!el) return;
        el.props.src = trimmed;
        el.props.srcName = trimmed;
      });
      notify('Externe Bild-URL verknüpft (Projektdatei bleibt schlank)');
    },
    [mutate, notify],
  );

  const clearMedia = useCallback(
    (elementId: string) => {
      const existing = findElement(projectRef.current, elementId)?.props.src;
      if (existing && isIdbMediaRef(existing)) {
        void deleteMediaAsset(existing);
      }
      mutate((p) => {
        const el = findElement(p, elementId);
        if (!el) return;
        el.props.src = '';
        delete el.props.srcName;
      });
      setMediaVersion((v) => v + 1);
    },
    [mutate],
  );

  const arrangeContainerChildren = useCallback(
    (containerId: string) => {
      mutate((p) => {
        const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
        const container = screen.elements.find((e) => e.id === containerId);
        if (!container || !isStackContainer(container.type)) return;
        const membership = buildContainerMembership(screen);
        const children = membership.get(container.id) ?? [];
        if (children.length === 0) return;

        const pad = Math.max(0, Number(container.props.padding ?? 12));
        const gap = Math.max(0, Number(container.props.spacing ?? 8));
        let cursor = container.type === 'column' ? container.y + pad : container.x + pad;

        for (const child of children) {
          if (container.type === 'column') {
            child.x = Math.round(container.x + pad);
            child.y = Math.round(cursor);
            child.w = Math.max(24, Math.min(child.w, Math.round(container.w - pad * 2)));
            cursor += child.h + gap;
          } else {
            child.x = Math.round(cursor);
            child.y = Math.round(container.y + pad);
            child.h = Math.max(24, Math.min(child.h, Math.round(container.h - pad * 2)));
            cursor += child.w + gap;
          }
        }
      });
      notify('Elemente im Container angeordnet');
    },
    [mutate, notify],
  );

  // Plugins
  const togglePlugin = useCallback(
    (pluginId: string) => {
      mutate((p) => {
        const exists = p.plugins.enabled.includes(pluginId);
        p.plugins.enabled = exists
          ? p.plugins.enabled.filter((id) => id !== pluginId)
          : [...p.plugins.enabled, pluginId];
      });
    },
    [mutate],
  );

  const addCustomPlugin = useCallback(
    (manifest: PluginManifest) => {
      mutate((p) => {
        p.plugins.custom = [
          ...p.plugins.custom.filter((c) => c.id !== manifest.id),
          manifest,
        ];
        if (!p.plugins.enabled.includes(manifest.id)) {
          p.plugins.enabled.push(manifest.id);
        }
      });
      notify(`Plugin "${manifest.name}" hinzugefügt und aktiviert`);
    },
    [mutate, notify],
  );

  const removeCustomPlugin = useCallback(
    (pluginId: string) => {
      mutate((p) => {
        p.plugins.custom = p.plugins.custom.filter((c) => c.id !== pluginId);
        p.plugins.enabled = p.plugins.enabled.filter((id) => id !== pluginId);
      });
      notify('Benutzerdefiniertes Plugin entfernt');
    },
    [mutate, notify],
  );

  // Lego Blocks
  const addBlock = useCallback(
    (elementId: string, block: Block) => {
      mutate((p) => {
        const el = findElement(p, elementId);
        if (el) el.blocks.push(block);
      });
    },
    [mutate],
  );

  const updateBlock = useCallback(
    (elementId: string, blockId: string, changes: Partial<Block>) => {
      mutate((p) => {
        const el = findElement(p, elementId);
        const block = el?.blocks.find((b) => b.id === blockId);
        if (block) Object.assign(block, changes);
      });
    },
    [mutate],
  );

  const removeBlock = useCallback(
    (elementId: string, blockId: string) => {
      mutate((p) => {
        const el = findElement(p, elementId);
        if (el) el.blocks = el.blocks.filter((b) => b.id !== blockId);
      });
    },
    [mutate],
  );

  const moveBlock = useCallback(
    (elementId: string, blockId: string, delta: number) => {
      mutate((p) => {
        const el = findElement(p, elementId);
        if (!el) return;
        const i = el.blocks.findIndex((b) => b.id === blockId);
        const j = i + delta;
        if (i < 0 || j < 0 || j >= el.blocks.length) return;
        [el.blocks[i], el.blocks[j]] = [el.blocks[j], el.blocks[i]];
      });
    },
    [mutate],
  );

  // Connections
  const addConnection = useCallback(
    (
      source: string,
      action: ConnAction,
      opts: { targetScreen?: string; targetEl?: string; param?: string } = {},
    ) => {
      mutate((p) => {
        let conns = p.connections;
        if (isNavAction(action)) {
          conns = conns.filter((c) => !(c.from === source && isNavAction(c.action)));
        } else if (
          conns.some((c) => c.from === source && c.action === action && c.targetEl === opts.targetEl)
        ) {
          return;
        }
        p.connections = [
          ...conns,
          {
            id: uid('c'),
            from: source,
            action,
            ...(action !== 'popBackStack' && opts.targetScreen
              ? { targetScreen: opts.targetScreen }
              : {}),
            ...(!isNavAction(action) && opts.targetEl ? { targetEl: opts.targetEl } : {}),
            ...(opts.param !== undefined ? { param: opts.param } : {}),
          },
        ];
        const el = findElement(p, source);
        if (el) ensureElementBlocks(p, el);
      });
    },
    [mutate],
  );

  const updateConnection = useCallback(
    (
      connId: string,
      changes: { action?: ConnAction; targetScreen?: string; targetEl?: string; param?: string },
    ) => {
      mutate((p) => {
        const conn = p.connections.find((c) => c.id === connId);
        if (!conn) return;
        Object.assign(conn, changes);
        if (conn.action === 'popBackStack') {
          delete conn.targetEl;
          delete conn.targetScreen;
        } else if (conn.action === 'navigate' || conn.action === 'navigateAndClear') {
          delete conn.targetEl;
          if (!conn.targetScreen || !findScreen(p, conn.targetScreen)) {
            const other =
              p.screens.find((s) => s.id !== activeScreenIdRef.current) ?? p.screens[0];
            if (other) conn.targetScreen = other.id;
          }
        } else {
          delete conn.targetScreen;
        }
        ensureProjectBlocks(p);
      });
    },
    [mutate],
  );

  const removeConnection = useCallback(
    (connId: string) => {
      mutate((p) => {
        p.connections = p.connections.filter((c) => c.id !== connId);
        ensureProjectBlocks(p);
      });
    },
    [mutate],
  );

  // Shared States
  const replaceSharedStates = useCallback(
    (
      states: Array<{
        id?: string;
        name: string;
        type: StateVarType;
        initial: string;
        persisted?: boolean;
      }>,
    ) => {
      mutate((p) => {
        p.sharedState = states.map(
          (s): StateVar => ({
            id: s.id || uid('state'),
            name: s.name.trim() || 'state',
            type: s.type,
            initial: s.initial,
            persisted: Boolean(s.persisted),
          }),
        );
      });
    },
    [mutate],
  );

  // Theme Studio
  const updateTheme = useCallback(
    (patch: Partial<AppTheme>) => {
      mutate((p) => {
        p.theme = { ...p.theme, ...patch, presetId: patch.presetId ?? 'custom' };
      });
    },
    [mutate],
  );

  const applyTheme = useCallback(
    (theme: AppTheme, remapElements = true) => {
      mutate((p) => {
        if (remapElements) {
          applyThemeToProject(p, theme);
        } else {
          p.theme = { ...theme };
        }
      });
      notify(remapElements ? 'Theme auf alle Screens angewendet' : 'Theme-Tokens aktualisiert');
    },
    [mutate, notify],
  );

  // Motion & Animation Editor
  const updateElementMotion = useCallback(
    (
      elementId: string,
      updater: (motion: ElementMotion) => ElementMotion,
      recordUndo = true,
    ) => {
      mutate((p) => {
        const el = findElement(p, elementId);
        if (!el) return;
        const cur = el.animations ?? createDefaultMotion();
        el.animations = updater(JSON.parse(JSON.stringify(cur)) as ElementMotion);
      }, recordUndo);
    },
    [mutate],
  );

  const updateElementMotionLive = useCallback(
    (elementId: string, updater: (motion: ElementMotion) => ElementMotion) => {
      setProjectState((prev) => ({
        ...prev,
        screens: prev.screens.map((s) =>
          s.id !== activeScreenIdRef.current
            ? s
            : {
                ...s,
                elements: s.elements.map((el) => {
                  if (el.id !== elementId) return el;
                  const cur = el.animations ?? createDefaultMotion();
                  return {
                    ...el,
                    animations: updater(JSON.parse(JSON.stringify(cur)) as ElementMotion),
                  };
                }),
              },
        ),
      }));
    },
    [],
  );

  const staggerScreenAnimations = useCallback(
    (stepMs = 80, ensurePreset: ElementMotion['enter']['preset'] | null = null) => {
      mutate((p) => {
        const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
        const targets = ensurePreset
          ? screen.elements
          : screen.elements.filter((e) => (e.animations?.enter.preset ?? 'none') !== 'none');
        const list = targets.length > 0 ? targets : screen.elements;
        const plan = computeStaggeredDelays(list, stepMs, 0);
        const byId = new Map(plan.map((item) => [item.id, item.delayMs]));
        for (const el of screen.elements) {
          const d = byId.get(el.id);
          if (d === undefined) continue;
          const cur = el.animations ?? createDefaultMotion();
          if (cur.enter.preset === 'none') {
            cur.enter.preset = ensurePreset ?? 'slideUp';
          }
          cur.enter.delayMs = d;
          el.animations = cur;
        }
      });
      notify(`Elemente gestaffelt animiert (+${stepMs} ms)`);
    },
    [mutate, notify],
  );

  const setScreenTransition = useCallback(
    (screenId: string, transition: ScreenTransition) => {
      mutate((p) => {
        const s = findScreen(p, screenId);
        if (s) s.transition = { ...transition };
      });
    },
    [mutate],
  );

  // Distribute multi-selection evenly
  const distributeSelected = useCallback(
    (axis: 'horizontal' | 'vertical') => {
      const sel = new Set(selectionRef.current);
      if (sel.size < 3) return;
      mutate((p) => {
        const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
        const els = screen.elements.filter((e) => sel.has(e.id));
        if (els.length < 3) return;
        if (axis === 'horizontal') {
          els.sort((a, b) => a.x - b.x);
          const minX = els[0].x;
          const maxRight = els[els.length - 1].x + els[els.length - 1].w;
          const totalW = els.reduce((acc, e) => acc + e.w, 0);
          const gap = (maxRight - minX - totalW) / (els.length - 1);
          let cursor = minX;
          for (const el of els) {
            el.x = Math.round(cursor);
            cursor += el.w + gap;
          }
        } else {
          els.sort((a, b) => a.y - b.y);
          const minY = els[0].y;
          const maxBottom = els[els.length - 1].y + els[els.length - 1].h;
          const totalH = els.reduce((acc, e) => acc + e.h, 0);
          const gap = (maxBottom - minY - totalH) / (els.length - 1);
          let cursor = minY;
          for (const el of els) {
            el.y = Math.round(cursor);
            cursor += el.h + gap;
          }
        }
      });
    },
    [mutate],
  );

  // Screen Snippets & App Templates
  /**
   * Snippets come from the lazy preset library (P1.3): the payload is fetched on click, so a bigger
   * library costs nothing until it is used. The legacy `SCREEN_SNIPPETS` factories remain as a
   * fallback during the migration — a snippet that exists in both places must behave identically,
   * which `presets.test.ts` asserts.
   */
  /**
   * Inserts a screen snippet.
   *
   * Two phases, because the payload is a lazy chunk (P1.3):
   *   1. *** load** the preset — a dynamic import, so the click may take a frame.
   *   2. **instantiate inside `mutate`** — the theme tokens have to resolve against the *live* theme at
   *      the moment of insertion, not against a snapshot taken before the await. That is why the
   *      preset, not the finished elements, crosses the await.
   */
  const insertSnippet = useCallback(
    async (snippetId: string) => {
      const preset = await loadSnippetPreset(snippetId);
      if (!preset) return;
      const insertedIds: string[] = [];
      mutate((p) => {
        const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
        const maxBottom = screen.elements.reduce((acc, e) => Math.max(acc, e.y + e.h), 24);
        const startY = Math.min(Math.max(32, maxBottom + 16), Math.max(32, p.device.h - 140));
        for (const el of instantiateSnippet(preset, p.theme, startY)) {
          ensureElementBlocks(p, el);
          screen.elements.push(el);
          insertedIds.push(el.id);
        }
      });
      setSelection(insertedIds);
      notify(`Baustein „${preset.name}“ eingefügt`);
    },
    [mutate, notify],
  );

  // Project lifecycle
  const loadProject = useCallback(
    (next: Project, message?: string) => {
      ensureProjectBlocks(next);
      undoStackRef.current = [];
      redoStackRef.current = [];
      setProjectState(next);
      setActiveScreenId(
        findScreen(next, next.startScreen) ? next.startScreen : next.screens[0].id,
      );
      setSelection([]);
      setDirty(false);
      setHistoryVersion((v) => v + 1);
      // Opening/replacing a document is exactly when a snapshot is worth keeping: the current
      // one is about to be replaced and the undo stack is cleared.
      pushJournalEntry(projectRef.current, message ?? 'Projekt geladen', projectRef.current.name);
      if (message) notify(message);
    },
    [notify],
  );

  const loadTemplate = useCallback(
    (next: Project, templateName: string) => {
      pushJournalEntry(projectRef.current, `Vor Beginn: ${templateName}`, projectRef.current.name);
      pushUndo(projectRef.current);
      ensureProjectBlocks(next);
      setProjectState(next);
      setActiveScreenId(
        findScreen(next, next.startScreen) ? next.startScreen : next.screens[0].id,
      );
      setSelection([]);
      setDirty(true);
      notify(`Vorlage „${templateName}“ geladen`);
    },
    [notify, pushUndo],
  );

  const newProject = useCallback(() => {
    loadProject(createEmptyProject(), 'Neues leeres Projekt erstellt');
  }, [loadProject]);

  const loadDemo = useCallback(() => {
    loadProject(createDemoProject(), 'Demo-Projekt geladen');
  }, [loadProject]);

  const importProjectJson = useCallback(
    (rawText: string) => {
      try {
        const parsed = JSON.parse(rawText) as Record<string, unknown>;
        const proj = normalizeProject(parsed);
        loadProject(proj, `Projekt "${proj.name}" geöffnet`);
      } catch {
        notify('Fehler beim Lesen der Projektdatei (ungültiges JSON)');
      }
    },
    [loadProject, notify],
  );

  const serializeProject = useCallback((p: Project): string => JSON.stringify(p, null, 2), []);

  /**
   * Primary save path: the File System Access handle when available, otherwise a download.
   * Marks the document clean only when the bytes actually reached the destination.
   */
  const saveProjectJson = useCallback(async () => {
    const p = projectRef.current;
    recordAction('Projekt speichern');
    pushJournalEntry(p, 'Manuell gespeichert', p.name);

    const result = await saveProjectToDisk(p, {
      suggestedName: `${p.name || 'ComposeForge'}.composeforge.json`,
    });

    if (result.cancelled) {
      notify(t('persist.saveCancelled'));
      return false;
    }
    if (!result.ok) {
      const failure = result.failure ?? { reason: 'unknown', message: 'Speichern fehlgeschlagen.' };
      setPersistProblem(failure);
      recordError({ kind: 'persistence', message: failure.message, context: { reason: failure.reason } });
      notify(failure.message);
      return false;
    }

    // A successful disk save also refreshes the cache, so the next load starts from the same state.
    writeCache(p);
    setDirty(false);
    setSavedToFile(result.fileName ?? null);
    setPersistProblem(null);
    notify(t('persist.savedToFile', { file: result.fileName ?? `${p.name}.composeforge.json` }));
    return true;
  }, [notify, writeCache]);

  /** Explicit download, independent of any file handle (also the fallback path). */
  const exportProjectJson = useCallback(() => {
    const p = projectRef.current;
    downloadText(serializeProject(p), `${p.name || 'ComposeForge'}.composeforge.json`);
    notify(`Exportiert: ${p.name || 'ComposeForge'}.composeforge.json`);
    return true;
  }, [notify, serializeProject]);

  /** Called by the crash screen: never rely on React state being healthy here. */
  const emergencyExport = useCallback(() => {
    try {
      const p = projectRef.current;
      downloadText(serializeProject(p), `${p.name || 'ComposeForge'}-notfall.json`);
      return true;
    } catch {
      return false;
    }
  }, [serializeProject]);

  const dismissPersistProblem = useCallback(() => setPersistProblem(null), []);

  const canSaveToFile = supportsFileSystemAccess();

  return {
    project,
    activeScreen,
    activeScreenId: activeScreen.id,
    selection,
    dirty,
    statusMessage,
    statusLevel,
    mediaVersion,
    canUndo: undoStackRef.current.length > 0 && historyVersion >= 0,
    canRedo: redoStackRef.current.length > 0 && historyVersion >= 0,
    notify,
    setSelection,
    setActiveScreen,
    addScreen,
    duplicateScreen,
    renameScreen,
    deleteScreen,
    setScreenField,
    setProjectField,
    addElement,
    addElementAtCenter,
    createComponentFromSelection,
    addComponentInstance,
    renameComponent,
    deleteComponent,
    deleteSelected,
    duplicateSelected,
    copySelected,
    pasteClipboard,
    nudge,
    beginGesture,
    endGesture,
    updateGeometryLive,
    reorderElement,
    alignSelected,
    distributeSelected,
    setField,
    setProp,
    uploadMedia,
    setMediaUrl,
    clearMedia,
    arrangeContainerChildren,
    togglePlugin,
    addCustomPlugin,
    removeCustomPlugin,
    addBlock,
    updateBlock,
    removeBlock,
    moveBlock,
    addConnection,
    updateConnection,
    removeConnection,
    replaceSharedStates,
    updateTheme,
    applyTheme,
    updateElementMotion,
    updateElementMotionLive,
    staggerScreenAnimations,
    setScreenTransition,
    insertSnippet,
    loadTemplate,
    undo,
    redo,
    newProject,
    loadDemo,
    importProjectJson,
    saveProjectJson,
    exportProjectJson,
    emergencyExport,
    dismissPersistProblem,
    canSaveToFile,
    persistProblem,
    lastSavedAt,
    savedToFile,
    schemaVersion: project.schemaVersion,
    currentSchemaVersion: CURRENT_SCHEMA_VERSION,
  };
}

export type DocumentController = ReturnType<typeof useDocument>;
