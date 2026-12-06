import React, { useMemo, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import {
  findElement,
  findScreen,
  usesStatusBarsPadding,
  type Element,
  type Project,
} from '../core/model';
import {
  createInitialSharedStateMap,
  evaluateStateAssignment,
  evaluateVisibilityCondition,
  formatRuntimeValueForDisplay,
  type RuntimePrimitive,
} from '../core/previewRuntime';
import { kIdent } from '../core/registry';
import { WidgetRenderer } from './WidgetRenderer';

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

function nowStamp(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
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
    createInitialSharedStateMap(project.sharedState),
  );
  const [logs, setLogs] = useState<string[]>([`${nowStamp()}  Vorschau gestartet (${project.name})`]);

  const activeScreenId = backStack[backStack.length - 1] ?? startId;
  const screen = useMemo(
    () => findScreen(project, activeScreenId) ?? project.screens[0],
    [project, activeScreenId],
  );
  const hasStatusBarsPadding = usesStatusBarsPadding(project, screen);
  const isScrollable = Boolean(screen.scrollable);
  const scrollContentH = useMemo(() => {
    if (!isScrollable) return project.device.h;
    const maxBottom = screen.elements.reduce(
      (acc, el) => Math.max(acc, el.y + el.h + 32),
      project.device.h,
    );
    return Math.max(project.device.h, maxBottom);
  }, [isScrollable, screen.elements, project.device.h]);

  const appendLog = (entries: string[]) => {
    if (entries.length === 0) return;
    const stamp = nowStamp();
    setLogs((prev) => [...entries.map((m) => `${stamp}  ${m}`), ...prev].slice(0, 80));
  };

  const isHidden = (el: Element, rt = runtime, st = sharedState) => {
    const manualHidden =
      rt[el.id]?.hidden !== undefined ? Boolean(rt[el.id].hidden) : Boolean(el.props.hidden);
    if (manualHidden) return true;
    if (el.visibleWhen && el.visibleWhen.trim()) {
      return !evaluateVisibilityCondition(el.visibleWhen, st);
    }
    return false;
  };

  const textFor = (el: Element) =>
    runtime[el.id]?.text !== undefined ? String(runtime[el.id].text) : el.props.text;

  const checkedFor = (el: Element) =>
    runtime[el.id]?.checked !== undefined ? Boolean(runtime[el.id].checked) : Boolean(el.props.checked);

  const valueFor = (el: Element) =>
    runtime[el.id]?.value !== undefined ? Number(runtime[el.id].value) : Number(el.props.value);

  const isActionable = (el: Element) =>
    Boolean(
      el.actionId ||
        el.type === 'switch' ||
        el.type === 'checkbox' ||
        el.type === 'chip' ||
        el.type === 'bottombar' ||
        el.type === 'radiogroup' ||
        project.connections.some((c) => c.from === el.id) ||
        el.blocks.some((b) => b.enabled && !b.auto && b.type !== 'widget'),
    );

  const fire = (el: Element) => {
    const messages: string[] = [];
    const nextRt: Record<string, RuntimeState> = { ...runtime };
    const nextShared: Record<string, RuntimePrimitive> = { ...sharedState };
    let sharedChanged = false;

    if (el.actionId) {
      messages.push(`actions.dispatch("${el.actionId}")`);
    }

    let navEffect:
      | { mode: 'navigate'; targetId: string }
      | { mode: 'popBackStack' }
      | { mode: 'navigateAndClear'; targetId: string }
      | null = null;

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
          prevName
            ? `onNavigateBack() → "${prevName}"`
            : 'onNavigateBack() (Start-Screen erreicht)',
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
        messages.push(`toggle(${target.name})`);
      } else if (conn.action === 'show') {
        st.hidden = false;
        messages.push(`show(${target.name})`);
      } else if (conn.action === 'hide') {
        st.hidden = true;
        messages.push(`hide(${target.name})`);
      } else if (conn.action === 'setText') {
        st.text = conn.param ?? '';
        messages.push(`setText(${target.name}, "${conn.param ?? ''}")`);
      }
      nextRt[target.id] = st;
    }

    for (const blk of el.blocks.filter((b) => b.enabled && !b.auto)) {
      if (blk.type === 'log') {
        messages.push(`Log.d("${blk.params.message ?? el.name}")`);
      } else if (blk.type === 'toast') {
        messages.push(`Toast("${blk.params.message ?? el.name}")`);
      } else if (blk.type === 'set_state' && blk.params.name) {
        const key = kIdent(blk.params.name);
        const decl = project.sharedState.find((sv) => kIdent(sv.name) === key);
        const targetType = decl?.type ?? 'String';
        const evaluated = evaluateStateAssignment(targetType, blk.params.value ?? '', nextShared);
        nextShared[key] = evaluated;
        sharedChanged = true;
        messages.push(`appState.${key} = ${formatRuntimeValueForDisplay(evaluated)}`);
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
          prevName
            ? `onNavigateBack() → "${prevName}"`
            : 'onNavigateBack() (Start-Screen erreicht)',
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

    if (el.type === 'switch' || el.type === 'checkbox' || el.type === 'chip') {
      const st: RuntimeState = { ...(nextRt[el.id] ?? {}) };
      st.checked = !checkedFor(el);
      nextRt[el.id] = st;
      messages.push(`${el.name}: ${st.checked ? 'aktiv' : 'inaktiv'}`);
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

  const handleReset = () => {
    setBackStack([startId]);
    setRuntime({});
    setSharedState(createInitialSharedStateMap(project.sharedState));
    setLogs([`${nowStamp()}  Vorschau & AppState zurückgesetzt`]);
  };

  const scale = Math.min(1, 560 / project.device.h);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="bg-[#12151c] border border-[#2a3042] rounded-xl w-full max-w-5xl h-[86vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 bg-[#0f1219] border-b border-[#1d212c] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="text-sm font-semibold text-white whitespace-nowrap">
              Interaktive Vorschau · {project.name}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] font-mono tabular-nums text-[#717990] hidden sm:inline">
              Back-Stack: {backStack.length}
            </span>
            <label className="text-xs text-[#8b92a6]">Screen:</label>
            <select
              value={screen.id}
              onChange={(e) => setBackStack([e.target.value])}
              className="bg-[#0b0d12] border border-[#262b39] focus:border-[#8b5cf6] rounded-md px-2.5 py-1 text-xs text-[#d7dae3] outline-none"
            >
              {project.screens.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleReset}
              className="flex items-center gap-1.5 px-3 py-1 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] rounded-md text-xs text-[#d7dae3] whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Zurücksetzen
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#8b92a6] hover:text-white rounded-md hover:bg-[#1c2030]"
              title="Schließen"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Guide */}
        <div className="px-4 py-2 bg-[#151a25] border-b border-[#1d212c] text-xs text-[#8b92a6] shrink-0">
          Live-Simulator inkl. <code className="font-mono text-[#c4b5fd]">AppState</code>,{' '}
          <code className="font-mono text-[#c4b5fd]">set_state</code>, bedingter Sichtbarkeit und Back-Stack-Navigation.
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* Interactive Device Viewport */}
          <div className="flex-1 bg-[#0d0f14] overflow-auto flex items-center justify-center p-6">
            <div
              style={{
                width: `${project.device.w * scale}px`,
                height: `${project.device.h * scale}px`,
                position: 'relative',
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  width: `${project.device.w}px`,
                  height: `${project.device.h}px`,
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left',
                  backgroundColor: screen.bg,
                }}
                className={`relative rounded-[18px] shadow-[0_20px_60px_rgba(0,0,0,0.7)] ring-4 ring-[#1f2433] ${
                  isScrollable ? 'overflow-y-auto overflow-x-hidden' : 'overflow-hidden'
                }`}
              >
                <div
                  style={{
                    position: 'relative',
                    width: `${project.device.w}px`,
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
                        borderBottom: '1px dashed rgba(139,92,246,0.55)',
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
                        className={
                          actionable ? 'cursor-pointer active:opacity-85 transition-opacity' : ''
                        }
                      >
                        <WidgetRenderer
                          element={el}
                          previewMode
                          mediaVersion={mediaVersion}
                          sharedStateValues={sharedState}
                          interactiveText={textFor(el)}
                          interactiveChecked={checkedFor(el)}
                          interactiveValue={valueFor(el)}
                          onTextChange={(val) => {
                            setRuntime((prev) => ({
                              ...prev,
                              [el.id]: { ...(prev[el.id] ?? {}), text: val },
                            }));
                            if (el.actionId) {
                              appendLog([`actions.dispatch("${el.actionId}", "${val}")`]);
                            }
                          }}
                          onSliderChange={(val) => {
                            setRuntime((prev) => ({
                              ...prev,
                              [el.id]: { ...(prev[el.id] ?? {}), value: val },
                            }));
                            if (el.actionId) {
                              appendLog([
                                `actions.dispatch("${el.actionId}", ${(val / 100).toFixed(2)}f)`,
                              ]);
                            }
                          }}
                          onSelectIndex={(idx) => {
                            setRuntime((prev) => ({
                              ...prev,
                              [el.id]: { ...(prev[el.id] ?? {}), value: idx },
                            }));
                            const msg = el.actionId
                              ? `actions.dispatch("${el.actionId}", ${idx})`
                              : `${el.name}: Auswahl #${idx}`;
                            appendLog([msg]);
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Right Sidebar: Live AppState Inspector + ActionRegistry Log */}
          <div className="w-full md:w-[340px] shrink-0 border-t md:border-t-0 md:border-l border-[#1d212c] bg-[#0f1219] flex flex-col min-h-0">
            {/* Live AppState Inspector */}
            <div className="border-b border-[#1d212c] flex flex-col max-h-[42%]">
              <div className="px-3 py-2 border-b border-[#1d212c] flex items-center justify-between">
                <span className="text-xs font-semibold text-[#c4b5fd]">
                  AppState (Live)
                </span>
                <span className="text-[11px] font-mono tabular-nums text-[#717990]">
                  {project.sharedState.length} States
                </span>
              </div>
              <div className="overflow-y-auto p-2.5 space-y-1.5 bg-[#12151c]">
                {project.sharedState.length === 0 ? (
                  <div className="text-[11px] text-[#717990] py-1">
                    Keine gemeinsamen States im Projekt definiert.
                  </div>
                ) : (
                  project.sharedState.map((sv) => {
                    const key = kIdent(sv.name);
                    const cur = sharedState[key];
                    return (
                      <div
                        key={sv.id}
                        className="grid grid-cols-[1fr_1fr] items-center gap-2 bg-[#0b0d12] border border-[#1d212c] rounded px-2 py-1"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] text-[#d7dae3] truncate">
                            {key}
                          </div>
                          <div className="text-[9px] font-mono text-[#717990]">{sv.type}</div>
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
                                className="accent-[#8b5cf6]"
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
                              className="w-full bg-[#12151c] border border-[#262b39] focus:border-[#8b5cf6] rounded px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-[#d7dae3] outline-none"
                            />
                          ) : (
                            <input
                              type="text"
                              value={String(cur ?? '')}
                              onChange={(e) => {
                                setSharedState((prev) => ({ ...prev, [key]: e.target.value }));
                              }}
                              className="w-full bg-[#12151c] border border-[#262b39] focus:border-[#8b5cf6] rounded px-1.5 py-0.5 text-[11px] font-mono text-[#d7dae3] outline-none"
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
            <div className="px-3 py-2 border-b border-[#1d212c] text-xs font-semibold text-[#9aa3b8] shrink-0">
              ActionRegistry-Log
            </div>
            <div className="flex-1 overflow-y-auto p-3 font-mono text-[11px] leading-relaxed text-[#c4b5fd] space-y-1 bg-[#0b0d12]">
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
