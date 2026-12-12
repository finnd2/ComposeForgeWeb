import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Sparkles, X } from 'lucide-react';
import {
  findElement,
  findScreen,
  usesStatusBarsPadding,
  type Block,
  type Element,
  type Project,
} from '../core/model';
import {
  evaluateElementMotionAtTime,
  getScreenTimelineDuration,
  hasAnyAnimation,
} from '../core/motion';
import {
  applyStateMutation,
  createInitialSharedStateMap,
  evaluateInputValidation,
  evaluateStateAssignment,
  evaluateVisibilityCondition,
  formatRuntimeValueForDisplay,
  interpolateAppStateText,
  type RuntimePrimitive,
} from '../core/previewRuntime';
import { boundStateName } from '../core/bindings';
import { kIdent } from '../core/registry';
import { WidgetRenderer } from './WidgetRenderer';
import { recordError } from '../core/diagnostics';

interface PreviewModalProps {
  project: Project;
  mediaVersion?: number;
  onClose: () => void;
}

interface RuntimeState {
  hidden?: boolean;
  text?: string;
  checked?: boolean;
  value?: number;
}

interface ActiveDialog {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
}

interface ActiveSnackbar {
  id: number;
  message: string;
  isError?: boolean;
}

const PREVIEW_DEVICES: Array<{ id: string; label: string; w?: number; h?: number }> = [
  { id: 'project', label: 'Projektgröße' },
  { id: 'compact', label: 'Kompakt · 360×640', w: 360, h: 640 },
  { id: 'pixel', label: 'Pixel · 412×915', w: 412, h: 915 },
];

function nowStamp(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

function previewStorageKey(pkg: string): string {
  return `composeforge_preview_state_${pkg.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
}

function extractJsonField(body: string, path: string): string | null {
  const cleanPath = path.trim();
  if (!cleanPath) return null;
  try {
    let current: unknown = JSON.parse(body);
    for (const segment of cleanPath.split('.')) {
      if (!segment) return null;
      const bracketMatch = segment.match(/^([^[]*)\[(\d+)\]$/);
      const key = bracketMatch ? bracketMatch[1] : segment;
      if (key) {
        if (current && typeof current === 'object' && !Array.isArray(current)) {
          const obj = current as Record<string, unknown>;
          if (!(key in obj)) return null;
          current = obj[key];
        } else if (Array.isArray(current)) {
          const idx = Number.parseInt(key, 10);
          if (!Number.isFinite(idx)) return null;
          current = current[idx];
        } else {
          return null;
        }
      }
      if (bracketMatch) {
        const idx = Number.parseInt(bracketMatch[2], 10);
        if (!Array.isArray(current) || !Number.isFinite(idx)) return null;
        current = current[idx];
      }
    }
    if (current === null || current === undefined) return null;
    if (typeof current === 'object') return JSON.stringify(current);
    return String(current);
  } catch {
    return null;
  }
}

function coerceHttpValue(
  raw: string,
  targetType: string | undefined,
  fallback: string,
): RuntimePrimitive {
  const trimmed = raw.trim();
  if (targetType === 'Int') {
    const parsed = Number.parseInt(trimmed, 10);
    if (Number.isFinite(parsed)) return parsed;
    const fb = Number.parseInt(fallback.trim(), 10);
    return Number.isFinite(fb) ? fb : 0;
  }
  if (targetType === 'Float') {
    const parsed = Number.parseFloat(trimmed);
    if (Number.isFinite(parsed)) return parsed;
    const fb = Number.parseFloat(fallback.trim());
    return Number.isFinite(fb) ? fb : 0;
  }
  if (targetType === 'Boolean') {
    return trimmed.toLowerCase() === 'true';
  }
  return trimmed;
}

function loadInitialPreviewSharedState(project: Project): Record<string, RuntimePrimitive> {
  const base = createInitialSharedStateMap(project.sharedState);
  try {
    const raw = localStorage.getItem(previewStorageKey(project.packageName));
    if (!raw) return base;
    const saved = JSON.parse(raw) as Record<string, RuntimePrimitive>;
    for (const sv of project.sharedState) {
      if (!sv.persisted) continue;
      const key = kIdent(sv.name);
      if (saved[key] !== undefined) {
        base[key] = saved[key];
      }
    }
  } catch {
    // Ignore storage errors
  }
  return base;
}

export const PreviewModal: React.FC<PreviewModalProps> = ({
  project,
  mediaVersion = 0,
  onClose,
}) => {
  const startId = findScreen(project, project.startScreen)?.id ?? project.screens[0].id;
  const [backStack, setBackStack] = useState<string[]>([startId]);
  const [runtime, setRuntime] = useState<Record<string, RuntimeState>>({});
  const [sharedState, setSharedState] = useState<Record<string, RuntimePrimitive>>(() =>
    loadInitialPreviewSharedState(project),
  );
  const [logs, setLogs] = useState<string[]>([`${nowStamp()}  Vorschau gestartet (${project.name})`]);
  const [activeDialog, setActiveDialog] = useState<ActiveDialog | null>(null);
  const [snackbar, setSnackbar] = useState<ActiveSnackbar | null>(null);
  const [tapFx, setTapFx] = useState<Record<string, 'pressScale' | 'pulse' | 'shake'>>({});
  const [deviceMode, setDeviceMode] = useState<string>('project');
  const [animRunId, setAnimRunId] = useState(0);
  const [screenClockMs, setScreenClockMs] = useState(0);
  const snackbarTimerRef = useRef<number | null>(null);

  const activeScreenId = backStack[backStack.length - 1] ?? startId;
  const screen = useMemo(
    () => findScreen(project, activeScreenId) ?? project.screens[0],
    [project, activeScreenId],
  );
  const hasStatusBarsPadding = usesStatusBarsPadding(project, screen);
  const isScrollable = Boolean(screen.scrollable);

  const viewportDevice = useMemo(() => {
    const preset = PREVIEW_DEVICES.find((d) => d.id === deviceMode);
    if (preset && preset.w && preset.h) return { w: preset.w, h: preset.h };
    return project.device;
  }, [deviceMode, project.device]);

  const scrollContentH = useMemo(() => {
    if (!isScrollable) return viewportDevice.h;
    const maxBottom = screen.elements.reduce(
      (acc, el) => Math.max(acc, el.y + el.h + 32),
      viewportDevice.h,
    );
    return Math.max(viewportDevice.h, maxBottom);
  }, [isScrollable, screen.elements, viewportDevice.h]);

  // Persist `persisted: true` shared states into localStorage
  useEffect(() => {
    const persistedKeys = project.sharedState.filter((sv) => sv.persisted).map((sv) => kIdent(sv.name));
    if (persistedKeys.length === 0) return;
    const toSave: Record<string, RuntimePrimitive> = {};
    for (const k of persistedKeys) {
      if (sharedState[k] !== undefined) toSave[k] = sharedState[k];
    }
    try {
      localStorage.setItem(previewStorageKey(project.packageName), JSON.stringify(toSave));
    } catch {
      // Ignore quota errors
    }
  }, [sharedState, project.sharedState, project.packageName]);

  // Run live Enter animations once per screen visit / replay; loop animations run via GPU CSS keyframes
  const screenHasEnter = useMemo(
    () => screen.elements.some((el) => (el.animations?.enter.preset ?? 'none') !== 'none'),
    [screen.elements],
  );
  const [enterDone, setEnterDone] = useState(!screenHasEnter);

  useEffect(() => {
    if (!screenHasEnter) {
      setScreenClockMs(10000);
      setEnterDone(true);
      return;
    }
    const maxEnter = getScreenTimelineDuration(screen.elements) + 80;
    let rafId = 0;
    const startTs = performance.now();
    setEnterDone(false);
    setScreenClockMs(0);

    const tick = (now: number) => {
      const elapsed = now - startTs;
      if (elapsed >= maxEnter) {
        setScreenClockMs(maxEnter);
        setEnterDone(true);
        return;
      }
      setScreenClockMs(elapsed);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activeScreenId, animRunId, screenHasEnter, screen.elements]);

  useEffect(() => {
    return () => {
      if (snackbarTimerRef.current) window.clearTimeout(snackbarTimerRef.current);
    };
  }, []);

  const showSnackbarMsg = useCallback((message: string, isError = false) => {
    if (snackbarTimerRef.current) window.clearTimeout(snackbarTimerRef.current);
    const id = Date.now();
    setSnackbar({ id, message, isError });
    snackbarTimerRef.current = window.setTimeout(() => {
      setSnackbar((cur) => (cur?.id === id ? null : cur));
    }, 3400);
  }, []);

  const triggerTapFx = useCallback((elementId: string, fx: 'pressScale' | 'pulse' | 'shake', durationMs = 240) => {
    setTapFx((prev) => ({ ...prev, [elementId]: fx }));
    window.setTimeout(() => {
      setTapFx((prev) => {
        if (prev[elementId] !== fx) return prev;
        const next = { ...prev };
        delete next[elementId];
        return next;
      });
    }, Math.max(140, durationMs));
  }, []);

  const appendLog = useCallback((entries: string[]) => {
    if (entries.length === 0) return;
    const stamp = nowStamp();
    setLogs((prev) => [...entries.map((m) => `${stamp}  ${m}`), ...prev].slice(0, 80));
  }, []);

  const isHidden = (el: Element, rt = runtime, st = sharedState) => {
    const manualHidden =
      rt[el.id]?.hidden !== undefined ? Boolean(rt[el.id].hidden) : Boolean(el.props.hidden);
    if (manualHidden) return true;
    if (el.visibleWhen && el.visibleWhen.trim()) {
      return !evaluateVisibilityCondition(el.visibleWhen, st);
    }
    return false;
  };

  /**
   * A bound widget reads its value from `AppState`, exactly like the generated app does.
   *
   * Without this the preview kept the value in per-element runtime state while the exported app kept
   * it in `AppState` — so a bound field looked right in the studio and lost its content in the real
   * app. Preview and export must resolve a binding the same way; that is the rule this encodes.
   */
  const boundStateDecl = (el: Element) => {
    const name = boundStateName(el.props.bind);
    if (!name) return undefined;
    const key = kIdent(name);
    return project.sharedState.find((sv) => kIdent(sv.name) === key);
  };

  const boundValue = (el: Element, st = sharedState): RuntimePrimitive | undefined => {
    const name = boundStateName(el.props.bind);
    return name ? st[kIdent(name)] : undefined;
  };

  const textFor = (el: Element, rt = runtime, st = sharedState) => {
    const bound = boundValue(el, st);
    if (bound !== undefined) return String(bound);
    return rt[el.id]?.text !== undefined ? String(rt[el.id].text) : el.props.text;
  };

  const checkedFor = (el: Element, rt = runtime, st = sharedState) => {
    const bound = boundValue(el, st);
    if (bound !== undefined) {
      if (el.type === 'chip' && boundStateDecl(el)?.type === 'String') {
        return String(bound) === (el.props.text ?? '');
      }
      return Boolean(bound);
    }
    return rt[el.id]?.checked !== undefined ? Boolean(rt[el.id].checked) : Boolean(el.props.checked);
  };

  const valueFor = (el: Element, rt = runtime, st = sharedState) => {
    const bound = boundValue(el, st);
    if (bound !== undefined) {
      if (el.type === 'radiogroup' && boundStateDecl(el)?.type === 'String') {
        const items = String(el.props.items ?? 'Option A, Option B, Option C')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const idx = items.indexOf(String(bound));
        return idx >= 0 ? idx : 0;
      }
      return Number(bound);
    }
    return rt[el.id]?.value !== undefined ? Number(rt[el.id].value) : Number(el.props.value);
  };

  /**
   * Writes an interactive edit back to the right place: `AppState` for a bound widget, the local
   * runtime map otherwise. Every interactive callback goes through here so the two cases cannot drift.
   */
  const writeWidgetValue = (el: Element, key: 'text' | 'checked' | 'value', val: unknown): void => {
    const name = boundStateName(el.props.bind);
    if (name) {
      const stateKey = kIdent(name);
      const decl = boundStateDecl(el);
      let next: RuntimePrimitive;
      if (key === 'value' && el.type === 'radiogroup' && decl?.type === 'String') {
        const items = String(el.props.items ?? 'Option A, Option B, Option C')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const idx = typeof val === 'number' ? val : Number(val);
        next = items[idx] ?? '';
      } else {
        const numeric = typeof val === 'number' ? val : Number(val);
        next = key === 'value' ? numeric : key === 'checked' ? Boolean(val) : String(val);
      }
      setSharedState((prev) => ({ ...prev, [stateKey]: next }));
      return;
    }
    setRuntime((prev) => ({ ...prev, [el.id]: { ...(prev[el.id] ?? {}), [key]: val } }));
  };

  const isActionable = (el: Element) =>
    Boolean(
      el.actionId ||
        el.type === 'switch' ||
        el.type === 'checkbox' ||
        el.type === 'chip' ||
        el.type === 'bottombar' ||
        el.type === 'radiogroup' ||
        el.animations?.tap.preset !== 'none' ||
        project.connections.some((c) => c.from === el.id) ||
        el.blocks.some((b) => b.enabled && !b.auto && b.type !== 'widget'),
    );

  const executeBlocksAndNav = (
    el: Element,
    blocksToRun: Block[],
    runConnections: boolean,
    baseRt: Record<string, RuntimeState>,
    baseShared: Record<string, RuntimePrimitive>,
  ) => {
    const messages: string[] = [];
    const nextRt: Record<string, RuntimeState> = { ...baseRt };
    const nextShared: Record<string, RuntimePrimitive> = { ...baseShared };
    let sharedChanged = false;
    let navEffect:
      | { mode: 'navigate'; targetId: string }
      | { mode: 'popBackStack' }
      | { mode: 'navigateAndClear'; targetId: string }
      | null = null;

    if (runConnections && el.actionId) {
      messages.push(`actions.dispatch("${el.actionId}")`);
    }

    // 1. Evaluate enabled non-auto blocks in exact sequence
    for (let i = 0; i < blocksToRun.length; i++) {
      const blk = blocksToRun[i];
      if (blk.type === 'validate_input') {
        const target = findElement(project, blk.params.targetEl || '');
        const rawVal = target ? textFor(target, nextRt, nextShared) : '';
        const rule = (blk.params.rule || 'required') as 'required' | 'email' | 'min6' | 'number';
        const res = evaluateInputValidation(rawVal, rule);
        if (!res.valid) {
          const errMsg = blk.params.errorMessage || res.defaultMessage;
          messages.push(`validate_input(${target?.name ?? '?'}): FEHLER – ${errMsg}`);
          triggerTapFx(el.id, 'shake', 320);
          showSnackbarMsg(errMsg, true);
          appendLog(messages);
          return;
        }
        messages.push(`validate_input(${target?.name ?? '?'}): OK`);
      } else if (blk.type === 'show_dialog') {
        const remaining = blocksToRun.slice(i + 1);
        const title = interpolateAppStateText(blk.params.title || 'Bestätigen', nextShared);
        const message = interpolateAppStateText(blk.params.message || 'Möchtest du fortfahren?', nextShared);
        const confirmLabel = blk.params.confirmLabel || 'OK';
        const cancelLabel = blk.params.cancelLabel || 'Abbrechen';
        messages.push(`AlertDialog("${title}")`);
        setRuntime(nextRt);
        if (sharedChanged) setSharedState(nextShared);
        appendLog(messages);
        setActiveDialog({
          title,
          message,
          confirmLabel,
          cancelLabel,
          onConfirm: () => {
            setActiveDialog(null);
            executeBlocksAndNav(el, remaining, runConnections, nextRt, nextShared);
          },
        });
        return;
      } else if (blk.type === 'dispatch') {
        const action = blk.params.actionId || el.actionId;
        if (action) {
          messages.push(`actions.dispatch("${action}")`);
        }
      } else if (blk.type === 'log') {
        messages.push(`Log.d("${interpolateAppStateText(blk.params.message ?? el.name, nextShared)}")`);
      } else if (blk.type === 'toast') {
        const txt = interpolateAppStateText(blk.params.message ?? el.name, nextShared);
        messages.push(`Toast("${txt}")`);
        showSnackbarMsg(txt);
      } else if (blk.type === 'show_snackbar') {
        const txt = interpolateAppStateText(blk.params.message ?? 'Gespeichert', nextShared);
        messages.push(`Snackbar("${txt}")`);
        showSnackbarMsg(txt);
      } else if (blk.type === 'set_state' && blk.params.name) {
        const key = kIdent(blk.params.name);
        const decl = project.sharedState.find((sv) => kIdent(sv.name) === key);
        const targetType = decl?.type ?? 'String';
        const evaluated = evaluateStateAssignment(targetType, blk.params.value ?? '', nextShared);
        nextShared[key] = evaluated;
        sharedChanged = true;
        messages.push(`appState.${key} = ${formatRuntimeValueForDisplay(evaluated)}`);
      } else if (blk.type === 'mutate_state' && blk.params.name) {
        const key = kIdent(blk.params.name);
        const decl = project.sharedState.find((sv) => kIdent(sv.name) === key);
        const targetType = decl?.type ?? 'Int';
        const op = (blk.params.op || 'increment') as 'increment' | 'decrement' | 'toggle' | 'clear';
        const nextVal = applyStateMutation(nextShared[key], targetType, op, blk.params.amount ?? '1');
        nextShared[key] = nextVal;
        sharedChanged = true;
        messages.push(`appState.${key} → ${formatRuntimeValueForDisplay(nextVal)}`);
      } else if (blk.type === 'toggle' || blk.type === 'show' || blk.type === 'hide' || blk.type === 'setText') {
        const target = findElement(project, blk.params.targetEl || '');
        if (target) {
          const st: RuntimeState = { ...(nextRt[target.id] ?? {}) };
          if (blk.type === 'toggle') {
            const prevManual =
              nextRt[target.id]?.hidden !== undefined
                ? Boolean(nextRt[target.id].hidden)
                : Boolean(target.props.hidden);
            st.hidden = !prevManual;
            nextRt[target.id] = st;
            messages.push(`toggle(${target.name})`);
          } else if (blk.type === 'show') {
            st.hidden = false;
            nextRt[target.id] = st;
            messages.push(`show(${target.name})`);
          } else if (blk.type === 'hide') {
            st.hidden = true;
            nextRt[target.id] = st;
            messages.push(`hide(${target.name})`);
          } else if (blk.type === 'setText') {
            const nextTxt = blk.params.text ?? '';
            const boundName = boundStateName(target.props.bind);
            if (boundName) {
              nextShared[kIdent(boundName)] = nextTxt;
              sharedChanged = true;
            } else {
              st.text = nextTxt;
              nextRt[target.id] = st;
            }
            messages.push(`setText(${target.name}, "${nextTxt}")`);
          }
        }
      } else if (blk.type === 'http_get') {
        const url = (blk.params.url || '').trim();
        const targetKey = blk.params.targetState ? kIdent(blk.params.targetState) : '';
        const errorKey = (blk.params.errorState || '').trim() ? kIdent(blk.params.errorState) : '';
        const jsonField = (blk.params.jsonField || '').trim();
        const fallback = blk.params.fallback || 'Offline';
        const decl = project.sharedState.find((sv) => kIdent(sv.name) === targetKey);
        const timeoutSec = Math.min(60, Math.max(1, Number.parseInt(blk.params.timeoutSeconds ?? '8', 10) || 8));
        messages.push(`HTTP GET ${url || '(leer)'}`);
        if (url && targetKey) {
          const controller = new AbortController();
          const tid = window.setTimeout(() => controller.abort(), timeoutSec * 1000);
          fetch(url, { signal: controller.signal })
            .then(async (res) => {
              window.clearTimeout(tid);
              if (!res.ok) throw new Error(`HTTP ${res.status}`);
              const body = (await res.text()).slice(0, 2000).trim();
              const extracted = jsonField ? (extractJsonField(body, jsonField) ?? fallback) : (body || fallback);
              const typed = coerceHttpValue(extracted, decl?.type, fallback);
              setSharedState((prev) => ({
                ...prev,
                [targetKey]: typed,
                ...(errorKey ? { [errorKey]: false } : {}),
              }));
              appendLog([`HTTP ${res.status} → appState.${targetKey} = ${formatRuntimeValueForDisplay(typed)}`]);
            })
            .catch(() => {
              window.clearTimeout(tid);
              const typedFallback = coerceHttpValue(fallback, decl?.type, fallback);
              setSharedState((prev) => ({
                ...prev,
                [targetKey]: typedFallback,
                ...(errorKey ? { [errorKey]: true } : {}),
              }));
              appendLog([`HTTP Fallback → appState.${targetKey} = ${formatRuntimeValueForDisplay(typedFallback)}`]);
            });
        }
      } else if (blk.type === 'navigate' && blk.params.targetScreen) {
        const target = findScreen(project, blk.params.targetScreen);
        if (target) {
          messages.push(`onNavigate("${target.name}")`);
          navEffect = { mode: 'navigate', targetId: target.id };
        }
      } else if (blk.type === 'popBackStack') {
        const prevId = backStack.length > 1 ? backStack[backStack.length - 2] : null;
        const prevName = prevId ? findScreen(project, prevId)?.name : null;
        messages.push(
          prevName ? `onNavigateBack() → "${prevName}"` : 'onNavigateBack() (Start-Screen erreicht)',
        );
        navEffect = { mode: 'popBackStack' };
      } else if (blk.type === 'navigateAndClear' && blk.params.targetScreen) {
        const target = findScreen(project, blk.params.targetScreen);
        if (target) {
          messages.push(`onNavigateAndClear("${target.name}") [Back-Stack geleert]`);
          navEffect = { mode: 'navigateAndClear', targetId: target.id };
        }
      }
    }

    // 2. Connections
    if (runConnections) {
      for (const conn of project.connections.filter((c) => c.from === el.id)) {
        if (conn.action === 'navigate') {
          const target = findScreen(project, conn.targetScreen || '');
          messages.push(`onNavigate("${target?.name ?? '?'}")`);
          if (target) navEffect = { mode: 'navigate', targetId: target.id };
          continue;
        }
        if (conn.action === 'popBackStack') {
          const prevId = backStack.length > 1 ? backStack[backStack.length - 2] : null;
          const prevName = prevId ? findScreen(project, prevId)?.name : null;
          messages.push(
            prevName ? `onNavigateBack() → "${prevName}"` : 'onNavigateBack() (Start-Screen erreicht)',
          );
          navEffect = { mode: 'popBackStack' };
          continue;
        }
        if (conn.action === 'navigateAndClear') {
          const target = findScreen(project, conn.targetScreen || '');
          messages.push(`onNavigateAndClear("${target?.name ?? '?'}") [Back-Stack geleert]`);
          if (target) navEffect = { mode: 'navigateAndClear', targetId: target.id };
          continue;
        }
        const target = findElement(project, conn.targetEl || '');
        if (!target) continue;
        const st: RuntimeState = { ...(nextRt[target.id] ?? {}) };
        if (conn.action === 'toggle') {
          const prevManual =
            nextRt[target.id]?.hidden !== undefined
              ? Boolean(nextRt[target.id].hidden)
              : Boolean(target.props.hidden);
          st.hidden = !prevManual;
          nextRt[target.id] = st;
          messages.push(`toggle(${target.name})`);
        } else if (conn.action === 'show') {
          st.hidden = false;
          nextRt[target.id] = st;
          messages.push(`show(${target.name})`);
        } else if (conn.action === 'hide') {
          st.hidden = true;
          nextRt[target.id] = st;
          messages.push(`hide(${target.name})`);
        } else if (conn.action === 'setText') {
          const nextTxt = conn.param ?? '';
          const boundName = boundStateName(target.props.bind);
          if (boundName) {
            nextShared[kIdent(boundName)] = nextTxt;
            sharedChanged = true;
          } else {
            st.text = nextTxt;
            nextRt[target.id] = st;
          }
          messages.push(`setText(${target.name}, "${nextTxt}")`);
        }
      }

      if (el.type === 'switch' || el.type === 'checkbox' || el.type === 'chip') {
        const nextChecked = !checkedFor(el, nextRt, nextShared);
        const boundName = boundStateName(el.props.bind);
        if (boundName) {
          const stateKey = kIdent(boundName);
          const decl = boundStateDecl(el);
          if (el.type === 'chip' && decl?.type === 'String') {
            nextShared[stateKey] = nextChecked ? (el.props.text ?? '') : '';
          } else {
            nextShared[stateKey] = nextChecked;
          }
          sharedChanged = true;
        } else {
          const st: RuntimeState = { ...(nextRt[el.id] ?? {}) };
          st.checked = nextChecked;
          nextRt[el.id] = st;
        }
        messages.push(`${el.name}: ${nextChecked ? 'aktiv' : 'inaktiv'}`);
      }
    }

    setRuntime(nextRt);
    if (sharedChanged) setSharedState(nextShared);
    if (navEffect) {
      const effect = navEffect;
      setBackStack((prev) => {
        if (effect.mode === 'popBackStack') {
          return prev.length > 1 ? prev.slice(0, -1) : prev;
        }
        if (effect.mode === 'navigateAndClear') {
          return [effect.targetId];
        }
        if (prev[prev.length - 1] === effect.targetId) return prev;
        return [...prev, effect.targetId];
      });
    }
    appendLog(messages);
  };

  /**
   * Runs an element's logic.
   *
   * User-configured logic (and `http_get` fetches) execute here, so a malformed block or a failed
   * request must never take the studio down with it. Failures are surfaced inside the preview, not
   * as a crash of the whole editor.
   */
  const fire = (el: Element) => {
    const tapPreset = el.animations?.tap.preset ?? 'none';
    try {
      if (tapPreset !== 'none') {
        triggerTapFx(el.id, tapPreset, el.animations?.tap.durationMs ?? 180);
      }
      const enabledBlocks = el.blocks.filter((b) => b.enabled && !b.auto);
      executeBlocksAndNav(el, enabledBlocks, true, runtime, sharedState);
    } catch (error) {
      recordError({
        kind: 'error',
        message: `Vorschau: Logik von „${el.name}“ fehlgeschlagen.`,
        stack: error instanceof Error ? error.stack : undefined,
        context: { elementId: el.id, elementType: el.type },
      });
      showSnackbarMsg(
        `Logik-Fehler in „${el.name}“ – siehe Diagnose-Export.`,
        true,
      );
    }
  };

  const handleReset = () => {
    try {
      localStorage.removeItem(previewStorageKey(project.packageName));
    } catch {
      // Ignore
    }
    setActiveDialog(null);
    setSnackbar(null);
    setBackStack([startId]);
    setRuntime({});
    setSharedState(createInitialSharedStateMap(project.sharedState));
    setAnimRunId((n) => n + 1);
    setLogs([`${nowStamp()}  Vorschau & AppState zurückgesetzt`]);
  };

  const scale = Math.min(1, 560 / viewportDevice.h);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-[#111520] border border-[#262e42] rounded-xl w-full max-w-5xl h-[88vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 bg-[#0f1219] border-b border-[#202636] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-sm font-semibold text-white whitespace-nowrap truncate">
              Interaktive Vorschau · {project.name}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] font-mono tabular-nums text-[#7c8499] hidden lg:inline">
              Stack: {backStack.length}
            </span>
            <select
              value={deviceMode}
              onChange={(e) => setDeviceMode(e.target.value)}
              title="Gerätegröße simulieren"
              className="bg-[#0b0e15] border border-[#242b3d] focus:border-[#7c5cff] rounded-md px-2 py-1 text-xs text-[#e6e9f2] outline-none"
            >
              {PREVIEW_DEVICES.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
            <select
              value={screen.id}
              onChange={(e) => setBackStack([e.target.value])}
              title="Screen wechseln"
              className="bg-[#0b0e15] border border-[#242b3d] focus:border-[#7c5cff] rounded-md px-2 py-1 text-xs text-[#e6e9f2] outline-none"
            >
              {project.screens.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setAnimRunId((n) => n + 1)}
              title="Screen-Animationen erneut abspielen"
              className="flex items-center gap-1.5 px-2.5 py-1 bg-[#171c28] border border-[#262e42] hover:border-[#7c5cff] rounded-md text-xs text-[#e6e9f2] whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#b5a3ff]" />
              Motion
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="flex items-center gap-1.5 px-2.5 py-1 bg-[#171c28] border border-[#262e42] hover:border-[#7c5cff] rounded-md text-xs text-[#e6e9f2] whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Zurücksetzen
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#8e96aa] hover:text-white rounded-md hover:bg-[#1a2030]"
              title="Schließen"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* Interactive Device Viewport */}
          <div className="flex-1 bg-[#090b10] studio-canvas-bg overflow-auto flex items-center justify-center p-6">
            <div
              style={{
                width: `${viewportDevice.w * scale}px`,
                height: `${viewportDevice.h * scale}px`,
                position: 'relative',
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  width: `${viewportDevice.w}px`,
                  height: `${viewportDevice.h}px`,
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left',
                  backgroundColor: screen.bg,
                }}
                className={`relative rounded-[20px] shadow-[0_24px_70px_rgba(0,0,0,0.75)] ring-4 ring-[#1d2334] ${
                  isScrollable ? 'overflow-y-auto overflow-x-hidden' : 'overflow-hidden'
                }`}
              >
                <div
                  key={`${screen.id}-${animRunId}`}
                  style={{
                    position: 'relative',
                    width: `${viewportDevice.w}px`,
                    height: `${scrollContentH}px`,
                  }}
                >
                  {hasStatusBarsPadding && (
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'sticky',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: '24px',
                        zIndex: 40,
                        background: 'rgba(15, 18, 25, 0.22)',
                        borderBottom: '1px dashed rgba(124,92,255,0.5)',
                      }}
                      className="pointer-events-none flex items-center justify-end px-2.5 select-none"
                    >
                      <span className="text-[9px] font-mono text-[#c4b5fd] bg-[#0f1219]/75 px-1.5 py-0.5 rounded leading-none">
                        24 dp
                      </span>
                    </div>
                  )}

                  {screen.elements.map((el) => {
                    if (isHidden(el)) return null;
                    const actionable = isActionable(el);
                    const animated = hasAnyAnimation(el);
                    const evalM =
                      animated && !enterDone
                        ? evaluateElementMotionAtTime(el.animations, screenClockMs)
                        : null;
                    const loopPreset = enterDone ? el.animations?.loop.preset ?? 'none' : 'none';
                    const loopCls =
                      loopPreset === 'pulse'
                        ? 'cf-preview-pulse'
                        : loopPreset === 'float'
                          ? 'cf-preview-float'
                          : loopPreset === 'spin'
                            ? 'cf-preview-spin'
                            : '';
                    const activeTap = tapFx[el.id];
                    const tapScale =
                      activeTap === 'pressScale' ? 0.93 : activeTap === 'pulse' ? 1.07 : 1;
                    const combinedStyle: React.CSSProperties = {
                      opacity: evalM ? evalM.opacity : 1,
                      transform:
                        evalM || activeTap
                          ? `translate3d(${(evalM?.translateX ?? 0).toFixed(1)}px, ${(evalM?.translateY ?? 0).toFixed(1)}px, 0) scale(${((evalM?.scale ?? 1) * tapScale).toFixed(3)}) rotate(${(evalM?.rotationDeg ?? 0).toFixed(1)}deg)`
                          : undefined,
                      transformOrigin: 'center center',
                      transition: activeTap ? 'transform 120ms cubic-bezier(0.16, 1, 0.3, 1)' : undefined,
                      animationDuration:
                        loopPreset !== 'none'
                          ? `${el.animations?.loop.durationMs ?? 1800}ms`
                          : undefined,
                    };

                    return (
                      <div
                        key={el.id}
                        onClick={() => fire(el)}
                        title={
                          actionable
                            ? 'Klicken, um Aktion, State & Verbindungen auszuführen'
                            : undefined
                        }
                        style={{
                          position: 'absolute',
                          left: `${el.x}px`,
                          top: `${el.y}px`,
                          width: `${el.w}px`,
                          height: `${el.h}px`,
                        }}
                        className={actionable ? 'cursor-pointer' : ''}
                      >
                        <div
                          className={`w-full h-full ${activeTap === 'shake' ? 'cf-preview-shake' : loopCls}`}
                          style={combinedStyle}
                        >
                          <WidgetRenderer
                            element={el}
                            previewMode
                            mediaVersion={mediaVersion}
                            sharedStateValues={sharedState}
                            components={project.components}
                            interactiveText={textFor(el)}
                            interactiveChecked={checkedFor(el)}
                            interactiveValue={valueFor(el)}
                            onTextChange={(val) => {
                              writeWidgetValue(el, 'text', val);
                              if (el.actionId) {
                                appendLog([`actions.dispatch("${el.actionId}", "${val}")`]);
                              }
                            }}
                            onSliderChange={(val) => {
                              writeWidgetValue(el, 'value', val);
                              if (el.actionId) {
                                appendLog([
                                  `actions.dispatch("${el.actionId}", ${(val / 100).toFixed(2)}f)`,
                                ]);
                              }
                            }}
                            onSelectIndex={(idx) => {
                              writeWidgetValue(el, 'value', idx);
                              const msg = el.actionId
                                ? `actions.dispatch("${el.actionId}", ${idx})`
                                : `${el.name}: Auswahl #${idx}`;
                              appendLog([msg]);
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Simulated Material 3 Snackbar overlay */}
                {snackbar && (
                  <div
                    role="status"
                    style={{
                      position: 'sticky',
                      bottom: '16px',
                      left: '16px',
                      right: '16px',
                      zIndex: 60,
                    }}
                    className={`mx-4 px-3.5 py-2.5 rounded-xl shadow-xl flex items-center justify-between gap-2 text-xs font-medium ${
                      snackbar.isError
                        ? 'bg-[#B91C1C] text-white'
                        : 'bg-[#1E293B] text-[#F8FAFC]'
                    }`}
                  >
                    <span className="leading-snug">{snackbar.message}</span>
                    <button
                      type="button"
                      onClick={() => setSnackbar(null)}
                      className="text-[11px] font-semibold uppercase tracking-wide text-[#C4B5FD] hover:text-white shrink-0"
                    >
                      OK
                    </button>
                  </div>
                )}

                {/* Simulated Material 3 AlertDialog overlay */}
                {activeDialog && (
                  <div
                    className="absolute inset-0 z-50 bg-black/45 flex items-center justify-center p-5"
                    onClick={() => setActiveDialog(null)}
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="w-full max-w-[300px] rounded-[24px] p-5 shadow-2xl space-y-3"
                      style={{
                        backgroundColor: project.theme.surface,
                        color: project.theme.onSurface,
                      }}
                    >
                      <div className="text-[17px] font-semibold leading-snug">
                        {activeDialog.title}
                      </div>
                      <div className="text-[13px] opacity-80 leading-relaxed">
                        {activeDialog.message}
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setActiveDialog(null)}
                          className="px-3 py-1.5 rounded-full text-xs font-semibold opacity-75 hover:opacity-100"
                        >
                          {activeDialog.cancelLabel}
                        </button>
                        <button
                          type="button"
                          onClick={activeDialog.onConfirm}
                          className="px-4 py-1.5 rounded-full text-xs font-semibold"
                          style={{
                            backgroundColor: project.theme.primary,
                            color: project.theme.onPrimary,
                          }}
                        >
                          {activeDialog.confirmLabel}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Sidebar: Live AppState Inspector + ActionRegistry Log */}
          <div className="w-full md:w-[340px] shrink-0 border-t md:border-t-0 md:border-l border-[#202636] bg-[#0f1219] flex flex-col min-h-0">
            {/* Live AppState Inspector */}
            <div className="border-b border-[#202636] flex flex-col max-h-[44%]">
              <div className="px-3 py-2 border-b border-[#202636] flex items-center justify-between">
                <span className="text-xs font-semibold text-[#c4b5fd]">AppState (Live)</span>
                <span className="text-[11px] font-mono tabular-nums text-[#7c8499]">
                  {project.sharedState.length} States
                </span>
              </div>
              <div className="overflow-y-auto p-2.5 space-y-1.5 bg-[#111520]">
                {project.sharedState.length === 0 ? (
                  <div className="text-[11px] text-[#7c8499] py-1">
                    Keine gemeinsamen States im Projekt definiert.
                  </div>
                ) : (
                  project.sharedState.map((sv) => {
                    const key = kIdent(sv.name);
                    const cur = sharedState[key];
                    return (
                      <div
                        key={sv.id}
                        className="grid grid-cols-[1fr_1fr] items-center gap-2 bg-[#0b0e15] border border-[#202636] rounded px-2 py-1"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] text-[#e6e9f2] truncate">
                            {key}
                          </div>
                          <div className="text-[9px] font-mono text-[#7c8499]">
                            {sv.type}
                            {sv.persisted ? ' · Saved' : ''}
                          </div>
                        </div>
                        <div className="min-w-0 flex justify-end">
                          {sv.type === 'Boolean' ? (
                            <label className="flex items-center gap-1.5 text-[11px] font-mono text-[#c4b5fd] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(cur)}
                                onChange={(e) => {
                                  const nextVal = e.target.checked;
                                  setSharedState((prev) => ({ ...prev, [key]: nextVal }));
                                  appendLog([`appState.${key} = ${nextVal} (Manuell)`]);
                                }}
                                className="accent-[#7c5cff]"
                              />
                              <span>{String(Boolean(cur))}</span>
                            </label>
                          ) : sv.type === 'Int' || sv.type === 'Float' ? (
                            <input
                              type="number"
                              step={sv.type === 'Float' ? '0.1' : '1'}
                              value={Number(cur ?? 0)}
                              onChange={(e) => {
                                const parsed =
                                  sv.type === 'Int'
                                    ? Math.round(Number(e.target.value) || 0)
                                    : Number(e.target.value) || 0;
                                setSharedState((prev) => ({ ...prev, [key]: parsed }));
                              }}
                              className="w-full bg-[#111520] border border-[#262e42] focus:border-[#7c5cff] rounded px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-[#e6e9f2] outline-none"
                            />
                          ) : (
                            <input
                              type="text"
                              value={String(cur ?? '')}
                              onChange={(e) => {
                                setSharedState((prev) => ({ ...prev, [key]: e.target.value }));
                              }}
                              className="w-full bg-[#111520] border border-[#262e42] focus:border-[#7c5cff] rounded px-1.5 py-0.5 text-[11px] font-mono text-[#e6e9f2] outline-none"
                            />
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* ActionRegistry Log */}
            <div className="px-3 py-2 border-b border-[#202636] text-xs font-semibold text-[#9aa3b8] shrink-0">
              ActionRegistry-Log
            </div>
            <div className="flex-1 overflow-y-auto p-3 font-mono text-[11px] leading-relaxed text-[#c4b5fd] space-y-1 bg-[#0b0e15]">
              {logs.map((line, i) => (
                <div key={i} className="break-words tabular-nums">
                  {line}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
