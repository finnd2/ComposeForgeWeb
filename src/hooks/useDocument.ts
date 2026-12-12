import { useCallback, useEffect, useRef, useState } from 'react';
import { createDemoProject } from '../core/demo';
import { runMutation } from '../core/tx';
import {
  BASE_PROPS,
  allElements,
  buildContainerMembership,
  cloneProject,
  createEmptyProject,
  ensureElementBlocks,
  ensureProjectBlocks,
  findElement,
  findScreen,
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
  type ElementMotion,
  type ScreenTransition,
} from '../core/motion';
import {
  getEnabledPluginWidgets,
  type PluginManifest,
} from '../core/plugins';
import { WIDGET_MAP, getWidgetDef, routeOf } from '../core/registry';
import { loadSnippetPreset } from '../core/presets.index';
import {
  appendScreen,
  assignScreenField,
  duplicateScreenInto,
  removeScreen,
} from './documentScreens';
import {
  addConnectionTo,
  removeConnectionFrom,
  updateConnectionIn,
} from './documentConnections';
import {
  alignElements,
  distributeElements,
  reorderElements,
  type AlignKind,
  type ZOrder,
} from './documentLayout';
import {
  addInstance,
  createComponentFromElements,
  removeComponentFrom,
  renameComponentIn,
  type CreateComponentResult,
} from './documentComponents';
import { instantiateSnippet } from '../core/presets.ops';
import { applyThemeToProject, type AppTheme } from '../core/theme';
import {
  downloadText,
  pushJournalEntry,
  saveProjectToDisk,
  supportsFileSystemAccess,
  type PersistFailure,
} from '../core/persistence';
import { describeMigration, CURRENT_SCHEMA_VERSION } from '../core/migrations';
import { t } from '../i18n';
import { recordAction, recordError } from '../core/diagnostics';
import { useAutosave } from './useAutosave';
import { useUndoHistory } from './useUndoHistory';
import { loadInitialProject, type LoadResult } from './loadInitialProject';
import {
  removeCustomPluginFrom,
  setPluginEnabled,
  upsertCustomPlugin,
} from './documentPlugins';
import {
  copyElements,
  deleteElements,
  duplicateElements,
  nudgeElements,
  pasteElements,
} from './documentElements';
import {
  coalesceKey as undoCoalesceKey,
} from '../core/undoCoalesce';

const MAX_HISTORY = 80;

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

  const clipboardRef = useRef<Element[]>([]);
  const history = useUndoHistory(() => setDirty(true));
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

  // Autosave lives in its own hook: debouncing, loud failures, flush-on-close.
  const { flush: flushAutosave, writeNow: writeCache } = useAutosave({
    project,
    onProblem: setPersistProblem,
    onSaved: setLastSavedAt,
  });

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

  /**
   * Applies a mutation to a draft and commits it only if nothing threw.
   *
   * Coalescing (one undo step per gesture rather than per keystroke) is decided by the history hook;
   * this function only orders the steps, which are not interchangeable: the snapshot has to be pushed
   * *after* the mutation succeeded, or the history could hold a state that was never applied.
   */
  const mutate = useCallback(
    (fn: (draft: Project) => void, recordUndo = true, coalesceKey = '') => {
      const current = projectRef.current;
      const now = Date.now();
      const coalesce = recordUndo && history.shouldCoalesce(coalesceKey);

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
        if (!coalesce) history.push(current);
        history.markApplied(coalesceKey, now);
      } else {
        history.resetCoalesce();
      }

      setProjectState(next);
    },
    [history, notify],
  );

  const beginGesture = useCallback(() => {
    history.begin(projectRef.current);
  }, [history]);

  const endGesture = useCallback(() => {
    history.end(projectRef.current);
  }, [history]);

  const undo = useCallback(() => {
    const prev = history.undo(projectRef.current);
    if (!prev) return;
    ensureProjectBlocks(prev);
    setProjectState(prev);
    if (!findScreen(prev, activeScreenIdRef.current)) {
      setActiveScreenId(prev.screens[0].id);
    }
    const screen = findScreen(prev, activeScreenIdRef.current) ?? prev.screens[0];
    const validIds = new Set(screen.elements.map((e) => e.id));
    setSelection((sel) => sel.filter((id) => validIds.has(id)));
    setDirty(true);
  }, [history]);

  const redo = useCallback(() => {
    const next = history.redo(projectRef.current);
    if (!next) return;
    ensureProjectBlocks(next);
    setProjectState(next);
    if (!findScreen(next, activeScreenIdRef.current)) {
      setActiveScreenId(next.screens[0].id);
    }
    const screen = findScreen(next, activeScreenIdRef.current) ?? next.screens[0];
    const validIds = new Set(screen.elements.map((e) => e.id));
    setSelection((sel) => sel.filter((id) => validIds.has(id)));
    setDirty(true);
  }, [history]);

  const setActiveScreen = useCallback((screenId: string) => {
    if (findScreen(projectRef.current, screenId)) {
      setActiveScreenId(screenId);
      setSelection([]);
    }
  }, []);

  const addScreen = useCallback(
    (name?: string) => {
      let newId = '';
      mutate((p) => {
        newId = appendScreen(p, name);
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
      let newId: string | null = null;
      mutate((p) => {
        newId = duplicateScreenInto(p, screenId);
      });
      if (!newId) return;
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
      let fallbackId: string | null = null;
      mutate((p) => {
        fallbackId = removeScreen(p, screenId);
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
      mutate((p) => assignScreenField(p, screenId, key, value));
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
      let created: CreateComponentResult | null = null;
      mutate((p) => {
        created = createComponentFromElements(
          p,
          activeScreenIdRef.current,
          Array.from(sel),
          name,
        );
      });
      const result = created as CreateComponentResult | null;
      if (result) {
        setSelection([result.instanceId]);
        notify(`Komponente "${name}" erstellt – Änderungen an der Vorlage gelten für alle Instanzen`);
      }
    },
    [mutate, notify],
  );

  /** Places an instance of an existing component on the active screen. */
  const addComponentInstance = useCallback(
    (componentId: string) => {
      mutate((p) => {
        addInstance(p, activeScreenIdRef.current, componentId);
      });
    },
    [mutate],
  );

  const renameComponent = useCallback(
    (componentId: string, name: string) => {
      mutate((p) => renameComponentIn(p, componentId, name));
    },
    [mutate],
  );

  /** Deleting a master keeps the instances visible but flags them as orphaned via validation. */
  const deleteComponent = useCallback(
    (componentId: string) => {
      mutate((p) => removeComponentFrom(p, componentId));
      notify('Komponenten-Vorlage gelöscht – bestehende Instanzen müssen neu zugewiesen werden', 'error');
    },
    [mutate, notify],
  );

  const deleteSelected = useCallback(() => {
    if (selectionRef.current.length === 0) return;
    mutate((p) => {
      deleteElements(p, activeScreenIdRef.current, selectionRef.current);
    });
    setSelection([]);
  }, [mutate]);

  const duplicateSelected = useCallback(() => {
    if (selectionRef.current.length === 0) return;
    let newIds: string[] = [];
    mutate((p) => {
      newIds = duplicateElements(p, activeScreenIdRef.current, selectionRef.current);
    });
    setSelection(newIds);
  }, [mutate]);

  const copySelected = useCallback(() => {
    clipboardRef.current = copyElements(projectRef.current, activeScreenIdRef.current, selectionRef.current);
    if (clipboardRef.current.length > 0) {
      notify(`${clipboardRef.current.length} Element(e) kopiert`);
    }
  }, [notify]);

  const pasteClipboard = useCallback(() => {
    if (clipboardRef.current.length === 0) return;
    let newIds: string[] = [];
    mutate((p) => {
      newIds = pasteElements(p, activeScreenIdRef.current, clipboardRef.current);
    });
    setSelection(newIds);
  }, [mutate]);

  const nudge = useCallback(
    (dx: number, dy: number) => {
      if (selectionRef.current.length === 0) return;
      mutate(
        (p) => {
          nudgeElements(p, activeScreenIdRef.current, selectionRef.current, dx, dy);
        },
        true,
        // Holding an arrow key is one gesture, not one step per repeat.
        undoCoalesceKey('nudge', [...selectionRef.current].sort().join(',')),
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
    (elementId: string, where: ZOrder) => {
      mutate((p) => reorderElements(p, activeScreenIdRef.current, elementId, where));
    },
    [mutate],
  );

  const alignSelected = useCallback(
    (kind: AlignKind) => {
      if (selectionRef.current.length === 0) return;
      mutate((p) => {
        alignElements(p, activeScreenIdRef.current, selectionRef.current, kind);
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
        setPluginEnabled(p, pluginId, !p.plugins.enabled.includes(pluginId));
      });
    },
    [mutate],
  );

  const addCustomPlugin = useCallback(
    (manifest: PluginManifest) => {
      mutate((p) => upsertCustomPlugin(p, manifest));
      notify(`Plugin "${manifest.name}" hinzugefügt und aktiviert`);
    },
    [mutate, notify],
  );

  const removeCustomPlugin = useCallback(
    (pluginId: string) => {
      mutate((p) => removeCustomPluginFrom(p, pluginId));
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
        addConnectionTo(p, source, action, opts);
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
        updateConnectionIn(p, connId, changes, activeScreenIdRef.current);
      });
    },
    [mutate],
  );

  const removeConnection = useCallback(
    (connId: string) => {
      mutate((p) => removeConnectionFrom(p, connId));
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
      if (selectionRef.current.length < 3) return;
      mutate((p) => {
        distributeElements(p, activeScreenIdRef.current, selectionRef.current, axis);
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
      history.clear();
      setProjectState(next);
      setActiveScreenId(
        findScreen(next, next.startScreen) ? next.startScreen : next.screens[0].id,
      );
      setSelection([]);
      setDirty(false);
      // Opening/replacing a document is exactly when a snapshot is worth keeping: the current
      // one is about to be replaced and the undo stack is cleared.
      pushJournalEntry(projectRef.current, message ?? 'Projekt geladen', projectRef.current.name);
      if (message) notify(message);
    },
    [history, notify],
  );

  const loadTemplate = useCallback(
    (next: Project, templateName: string) => {
      pushJournalEntry(projectRef.current, `Vor Beginn: ${templateName}`, projectRef.current.name);
      history.push(projectRef.current);
      ensureProjectBlocks(next);
      setProjectState(next);
      setActiveScreenId(
        findScreen(next, next.startScreen) ? next.startScreen : next.screens[0].id,
      );
      setSelection([]);
      setDirty(true);
      notify(`Vorlage „${templateName}“ geladen`);
    },
    [history, notify],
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
    canUndo: history.canUndo,
    canRedo: history.canRedo,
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
