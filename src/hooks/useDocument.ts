import { useCallback, useEffect, useRef, useState } from 'react';
import { createDemoProject } from '../core/demo';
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
import { SCREEN_SNIPPETS } from '../core/templates';
import { applyThemeToProject, type AppTheme } from '../core/theme';

const STORAGE_KEY = 'composeforge_web_project_v1';
const MAX_HISTORY = 80;

function loadInitialProject(): Project {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return normalizeProject(JSON.parse(raw) as Record<string, unknown>);
    }
  } catch {
    // Fallback to demo project
  }
  return createDemoProject();
}

export function useDocument() {
  const [project, setProjectState] = useState<Project>(() => loadInitialProject());
  const [activeScreenId, setActiveScreenId] = useState<string>(() => {
    const p = loadInitialProject();
    return p.startScreen || p.screens[0].id;
  });
  const [selection, setSelection] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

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

  // Persist to localStorage automatically (strip any large inline data URLs if present)
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    } catch {
      // Ignore quota exceeded errors
    }
  }, [project]);

  // Keep activeScreenId valid
  const activeScreen: Screen =
    findScreen(project, activeScreenId) ?? project.screens[0];

  const notify = useCallback((msg: string) => {
    setStatusMessage(msg);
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

  const mutate = useCallback(
    (fn: (draft: Project) => void, recordUndo = true) => {
      const current = projectRef.current;
      if (recordUndo) {
        pushUndo(current);
      }
      const next = cloneProject(current);
      fn(next);
      setProjectState(next);
    },
    [pushUndo],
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
      mutate((p) => {
        const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
        for (const e of screen.elements) {
          if (sel.has(e.id)) {
            e.x += dx;
            e.y += dy;
          }
        }
      });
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
      mutate((p) => {
        const el = findElement(p, elementId);
        if (!el) return;
        el[key] = value;
        if (key === 'actionId') ensureElementBlocks(p, el);
      });
    },
    [mutate],
  );

  const setProp = useCallback(
    (elementId: string, key: string, value: unknown) => {
      mutate((p) => {
        const el = findElement(p, elementId);
        if (!el) return;
        el.props[key] = value;
      });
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
  const insertSnippet = useCallback(
    (snippetId: string) => {
      const snippet = SCREEN_SNIPPETS.find((s) => s.id === snippetId);
      if (!snippet) return;
      const insertedIds: string[] = [];
      mutate((p) => {
        const screen = findScreen(p, activeScreenIdRef.current) ?? p.screens[0];
        const maxBottom = screen.elements.reduce((acc, e) => Math.max(acc, e.y + e.h), 24);
        const startY = Math.min(Math.max(32, maxBottom + 16), Math.max(32, p.device.h - 140));
        const created = snippet.createElements(p.theme, startY);
        for (const el of created) {
          ensureElementBlocks(p, el);
          screen.elements.push(el);
          insertedIds.push(el.id);
        }
      });
      setSelection(insertedIds);
      notify(`Baustein „${snippet.name}“ eingefügt`);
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
      if (message) notify(message);
    },
    [notify],
  );

  const loadTemplate = useCallback(
    (next: Project, templateName: string) => {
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

  const saveProjectJson = useCallback(() => {
    const p = projectRef.current;
    const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${p.name || 'ComposeForge'}.composeforge.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setDirty(false);
    notify(`Gespeichert: ${p.name}.composeforge.json`);
  }, [notify]);

  return {
    project,
    activeScreen,
    activeScreenId: activeScreen.id,
    selection,
    dirty,
    statusMessage,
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
  };
}

export type DocumentController = ReturnType<typeof useDocument>;
