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
import { isConditionVisible } from '../core/visibility';
import {
  applyNav,
  isElementActionable,
  runTransition,
  type RuntimeState,
} from '../core/previewExecutor';
import {
  applyStateMutation,
  createInitialSharedStateMap,
  evaluateInputValidation,
  evaluateStateAssignment,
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
      // Same evaluator the exporter's Kotlin is proven against (see visibility.parity.test.ts).
      // An undecidable condition shows the element: hiding content on a typo is worse than showing it.
      return !isConditionVisible(el.visibleWhen, st);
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
  const boundValue = (el: Element): RuntimePrimitive | undefined => {
    const name = boundStateName(el.props.bind);
    return name ? sharedState[name] : undefined;
  };

  const textFor = (el: Element, rt = runtime) => {
    const bound = boundValue(el);
    if (bound !== undefined) return String(bound);
    return rt[el.id]?.text !== undefined ? String(rt[el.id].text) : el.props.text;
  };

  const checkedFor = (el: Element, rt = runtime) => {
    const bound = boundValue(el);
    if (bound !== undefined) return Boolean(bound);
    return rt[el.id]?.checked !== undefined ? Boolean(rt[el.id].checked) : Boolean(el.props.checked);
  };

  const valueFor = (el: Element, rt = runtime) => {
    const bound = boundValue(el);
    if (bound !== undefined) return Number(bound);
    return rt[el.id]?.value !== undefined ? Number(rt[el.id].value) : Number(el.props.value);
  };

  /**
   * Writes an interactive edit back to the right place: `AppState` for a bound widget, the local
   * runtime map otherwise. Every interactive callback goes through here so the two cases cannot drift.
   */
  const writeWidgetValue = (el: Element, key: 'text' | 'checked' | 'value', val: unknown): void => {
    const name = boundStateName(el.props.bind);
    if (name) {
      const numeric = typeof val === 'number' ? val : Number(val);
      const next: RuntimePrimitive =
        key === 'value' ? numeric : key === 'checked' ? Boolean(val) : String(val);
      setSharedState((prev) => ({ ...prev, [name]: next }));
      return;
    }
    setRuntime((prev) => ({ ...prev, [el.id]: { ...(prev[el.id] ?? {}), [key]: val } }));
  };

  const isActionable = (el: Element) => isElementActionable(project, el);

  /**
   * Runs one element's logic through the shared interpreter.
   *
   * All the *behaviour* moved to `core/previewExecutor.ts` (one implementation, covered by
   * `block.parity.test.ts`). What stays here is React plumbing: pushing the resulting state into
   * component state and performing the side effects that need the outside world.
   *
   * This closure is re-created every render, so `applyResult` must never be called from an async
   * continuation — the `http_get` handler does its own `setSharedState` for that reason.
   */
  const runLogic = (
    el: Element,
    blocksToRun: Block[],
    runConnections: boolean,
    baseRt: Record<string, RuntimeState>,
    baseShared: Record<string, RuntimePrimitive>,
  ) => {
    const result = runTransition({
      project,
      element: el,
      blocks: blocksToRun,
      runConnections,
      runtime: baseRt,
      shared: baseShared,
      backStack,
      textOf: (e, rt) => textFor(e, rt),
      checkedOf: (e, rt) => checkedFor(e, rt),
      isActionable: (e) => isActionable(e),
    });

    if (result.runtimeChanged) setRuntime(result.runtime);
    if (result.sharedChanged) setSharedState(result.shared);
    if (result.nav) {
      const nav = result.nav;
      setBackStack((prev) => applyNav(prev, nav));
    }
    if (result.messages.length > 0) appendLog(result.messages);

    let dialogShown = false;
    for (const effect of result.sideEffects) {
      if (effect.kind === 'snackbar') {
        showSnackbarMsg(effect.message, effect.isError);
        continue;
      }
      if (effect.kind === 'validation-failed') {
        triggerTapFx(effect.shakeElementId, 'shake', 320);
        showSnackbarMsg(effect.message, true);
        continue;
      }
      if (effect.kind === 'dialog') {
        dialogShown = true;
        setActiveDialog({
          title: effect.title,
          message: effect.message,
          confirmLabel: effect.confirmLabel,
          cancelLabel: effect.cancelLabel,
          onConfirm: () => {
            setActiveDialog(null);
            runLogic(el, effect.remaining, runConnections, result.runtime, result.shared);
          },
        });
        continue;
      }
      if (effect.kind === 'http') {
        const { url, targetKey, fallback } = effect;
        const controller = new AbortController();
        const tid = window.setTimeout(() => controller.abort(), 5000);
        fetch(url, { signal: controller.signal })
          .then(async (res) => {
            window.clearTimeout(tid);
            const text = (await res.text()).slice(0, 120);
            const clean = text || fallback;
            setSharedState((prev) => ({ ...prev, [targetKey]: clean }));
            appendLog([`HTTP ${res.status} → appState.${targetKey} = "${clean.slice(0, 48)}"`]);
          })
          .catch(() => {
            window.clearTimeout(tid);
            setSharedState((prev) => ({ ...prev, [targetKey]: fallback }));
            appendLog([`HTTP Fallback → appState.${targetKey} = "${fallback}"`]);
          });
      }
    }
    void dialogShown;
  };

  /**
   * Runs an element's logic from a user gesture.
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
      runLogic(el, el.blocks.filter((b) => b.enabled && !b.auto), true, runtime, sharedState);
    } catch (error) {
      recordError({
        kind: 'error',
        message: `Vorschau: Logik von „${el.name}“ fehlgeschlagen.`,
        stack: error instanceof Error ? error.stack : undefined,
        context: { elementId: el.id, elementType: el.type },
      });
      showSnackbarMsg(`Logik-Fehler in „${el.name}“ – siehe Diagnose-Export.`, true);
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
