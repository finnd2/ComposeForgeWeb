import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import {
  ENTER_PRESETS,
  getScreenTimelineDuration,
  hasAnyAnimation,
  type EnterPreset,
} from '../core/motion';
import type { Element } from '../core/model';
import type { DocumentController } from '../hooks/useDocument';

interface AnimationTimelineDockProps {
  doc: DocumentController;
  motionTimeMs: number | null;
  onMotionTimeChange: (next: number | null) => void;
  onSelectElementMotion?: (elementId: string) => void;
  onClose: () => void;
}

const PRESET_LABEL = Object.fromEntries(ENTER_PRESETS.map((p) => [p.id, p.label])) as Record<
  EnterPreset,
  string
>;

const STEP_MS = 20;

function snapMs(ms: number): number {
  return Math.max(0, Math.round(ms / STEP_MS) * STEP_MS);
}

export const AnimationTimelineDock: React.FC<AnimationTimelineDockProps> = ({
  doc,
  motionTimeMs,
  onMotionTimeChange,
  onSelectElementMotion,
  onClose,
}) => {
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const trackAreaRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<number>(motionTimeMs ?? 0);
  playheadRef.current = motionTimeMs ?? 0;

  const elements = doc.activeScreen.elements;

  const totalDurationMs = useMemo(() => {
    const raw = getScreenTimelineDuration(elements);
    return Math.max(1200, Math.ceil((raw + 200) / 200) * 200);
  }, [elements]);

  const animatedCount = useMemo(
    () => elements.filter((el) => hasAnyAnimation(el)).length,
    [elements],
  );

  // Stop playback when switching screen
  useEffect(() => {
    setPlaying(false);
    onMotionTimeChange(null);
  }, [doc.activeScreenId, onMotionTimeChange]);

  // Cleanup motionTimeMs on unmount so canvas returns to static editing
  useEffect(() => {
    return () => {
      onMotionTimeChange(null);
    };
  }, [onMotionTimeChange]);

  // Playback loop via requestAnimationFrame
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTs = performance.now();
    let curMs = playheadRef.current >= totalDurationMs ? 0 : playheadRef.current;
    onMotionTimeChange(curMs);

    const step = (now: number) => {
      const dt = Math.min(64, now - lastTs);
      lastTs = now;
      curMs += dt;
      if (curMs >= totalDurationMs) {
        if (loop) {
          curMs = curMs % totalDurationMs;
        } else {
          onMotionTimeChange(totalDurationMs);
          setPlaying(false);
          return;
        }
      }
      onMotionTimeChange(Math.round(curMs));
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [playing, loop, totalDurationMs, onMotionTimeChange]);

  const togglePlay = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (motionTimeMs === null || motionTimeMs >= totalDurationMs) {
      onMotionTimeChange(0);
    }
    setPlaying(true);
  };

  const handleStop = () => {
    setPlaying(false);
    onMotionTimeChange(null);
  };

  const handleReplay = () => {
    setPlaying(false);
    onMotionTimeChange(0);
    setTimeout(() => setPlaying(true), 16);
  };

  const clientXToMs = (clientX: number): number => {
    const rect = trackAreaRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return snapMs(ratio * totalDurationMs);
  };

  const handleRulerPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    setPlaying(false);
    onMotionTimeChange(clientXToMs(e.clientX));

    const onMove = (ev: PointerEvent) => {
      onMotionTimeChange(clientXToMs(ev.clientX));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startBarDrag = (
    e: React.PointerEvent,
    el: Element,
    mode: 'move' | 'resizeLeft' | 'resizeRight',
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setPlaying(false);
    doc.setSelection([el.id]);

    const trackRect = trackAreaRef.current?.getBoundingClientRect();
    if (!trackRect || trackRect.width <= 0) return;

    const startX = e.clientX;
    const origDelay = el.animations?.enter.delayMs ?? 0;
    const origDur = el.animations?.enter.durationMs ?? 380;
    const msPerPx = totalDurationMs / trackRect.width;

    doc.beginGesture();

    const onMove = (ev: PointerEvent) => {
      const dMs = (ev.clientX - startX) * msPerPx;
      doc.updateElementMotionLive(el.id, (m) => {
        if (mode === 'move') {
          m.enter.delayMs = Math.min(4000, snapMs(origDelay + dMs));
        } else if (mode === 'resizeRight') {
          m.enter.durationMs = Math.max(100, Math.min(3000, snapMs(origDur + dMs)));
        } else {
          const nextDelay = Math.max(0, Math.min(origDelay + origDur - 100, snapMs(origDelay + dMs)));
          const delta = nextDelay - origDelay;
          m.enter.delayMs = nextDelay;
          m.enter.durationMs = Math.max(100, Math.min(3000, snapMs(origDur - delta)));
        }
        return m;
      });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      doc.endGesture();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const quickEnableEnter = (el: Element, preset: EnterPreset) => {
    doc.setSelection([el.id]);
    doc.updateElementMotion(el.id, (m) => {
      m.enter.preset = preset;
      if (m.enter.durationMs < 120) m.enter.durationMs = 380;
      return m;
    });
  };

  const rulerTicks = useMemo(() => {
    const step = totalDurationMs <= 1600 ? 200 : totalDurationMs <= 3000 ? 400 : 500;
    const ticks: number[] = [];
    for (let t = 0; t <= totalDurationMs; t += step) {
      ticks.push(t);
    }
    return ticks;
  }, [totalDurationMs]);

  const playheadPct =
    motionTimeMs !== null ? Math.max(0, Math.min(100, (motionTimeMs / totalDurationMs) * 100)) : null;

  return (
    <div className="h-[252px] shrink-0 bg-[#0d1018] border-t border-[#202636] flex flex-col select-none">
      {/* Transport & Actions Header */}
      <div className="h-9 bg-[#0f1219] border-b border-[#202636] px-3 flex items-center gap-2 shrink-0">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#e6e9f2] whitespace-nowrap">
          <Sparkles className="w-3.5 h-3.5 text-[#7c5cff]" />
          <span>Animation Timeline</span>
          <span className="text-[11px] font-normal text-[#7c8499]">
            · {animatedCount}/{elements.length} animiert
          </span>
        </div>

        <div className="w-px h-4 bg-[#202636] mx-1" />

        {/* Transport buttons */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={togglePlay}
            title={playing ? 'Pause' : 'Animation abspielen'}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              playing
                ? 'bg-[#7c5cff] text-white'
                : 'bg-[#171c28] hover:bg-[#1f2638] text-[#e6e9f2] border border-[#262e42]'
            }`}
          >
            {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {playing ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            onClick={handleReplay}
            title="Von 0 ms neu starten"
            className="p-1.5 rounded-md bg-[#171c28] hover:bg-[#1f2638] text-[#9aa3b8] hover:text-white border border-[#262e42] transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={handleStop}
            disabled={motionTimeMs === null && !playing}
            title="Stoppen & statischen Editor anzeigen"
            className="p-1.5 rounded-md bg-[#171c28] hover:bg-[#1f2638] disabled:opacity-35 text-[#9aa3b8] hover:text-white border border-[#262e42] transition-colors"
          >
            <Square className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setLoop((v) => !v)}
            title="Endlos wiederholen"
            className={`p-1.5 rounded-md border transition-colors ${
              loop
                ? 'bg-[#7c5cff]/20 border-[#7c5cff]/60 text-[#d7ccff]'
                : 'bg-[#171c28] border-[#262e42] text-[#8e96aa] hover:text-white'
            }`}
          >
            <Repeat className="w-3 h-3" />
          </button>
        </div>

        <span className="text-[11px] font-mono tabular-nums text-[#9aa3b8] px-2 whitespace-nowrap shrink-0">
          {motionTimeMs !== null ? `${Math.round(motionTimeMs)} ms` : 'Edit'} / {totalDurationMs} ms
        </span>

        {/* Auto-stagger helpers */}
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            disabled={elements.length === 0}
            onClick={() => doc.staggerScreenAnimations(80, null)}
            title="Alle animierten Elemente von oben nach unten um je 80 ms staffeln"
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs bg-[#171c28] hover:bg-[#1f2638] disabled:opacity-40 text-[#d7dae3] border border-[#262e42] hover:border-[#7c5cff]/60 transition-colors whitespace-nowrap"
          >
            <Wand2 className="w-3 h-3 text-[#b5a3ff]" />
            Staffeln (+80 ms)
          </button>
          <button
            type="button"
            disabled={elements.length === 0}
            onClick={() => {
              doc.staggerScreenAnimations(80, 'slideUp');
              handleReplay();
            }}
            title="Allen Elementen auf diesem Screen einen gestaffelten Hochgleiten-Einstieg geben"
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs bg-[#7c5cff]/18 hover:bg-[#7c5cff]/30 disabled:opacity-40 text-[#e0d8ff] border border-[#7c5cff]/40 transition-colors whitespace-nowrap"
          >
            Alle animieren
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Timeline schließen"
            className="p-1 rounded-md text-[#8e96aa] hover:text-white hover:bg-[#1a2030] ml-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Ruler row */}
      <div className="flex border-b border-[#202636] bg-[#10141e] shrink-0 h-6">
        <div className="w-[210px] shrink-0 border-r border-[#202636] px-3 flex items-center text-[10px] font-medium text-[#7c8499]">
          Element ({doc.activeScreen.name})
        </div>
        <div
          ref={trackAreaRef}
          onPointerDown={handleRulerPointerDown}
          className="flex-1 relative cursor-ew-resize overflow-hidden"
        >
          {rulerTicks.map((t) => {
            const pct = (t / totalDurationMs) * 100;
            return (
              <div
                key={t}
                style={{ left: `${pct}%` }}
                className="absolute top-0 bottom-0 border-l border-[#202636] pl-1 flex items-center pointer-events-none"
              >
                <span className="text-[9px] font-mono tabular-nums text-[#6d768d]">
                  {t === 0 ? '0' : `${t}`}
                </span>
              </div>
            );
          })}
          {playheadPct !== null && (
            <div
              style={{ left: `${playheadPct}%` }}
              className="absolute top-0 bottom-0 w-0.5 bg-[#7c5cff] pointer-events-none"
            >
              <div className="w-2.5 h-2.5 -ml-[4px] bg-[#7c5cff] rounded-b-sm" />
            </div>
          )}
        </div>
      </div>

      {/* Track rows */}
      <div className="flex-1 overflow-y-auto relative">
        {elements.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-[#7c8499]">
            Keine Elemente auf diesem Screen. Ziehe Widgets auf den Canvas, um sie zu animieren.
          </div>
        ) : (
          elements.map((el) => {
            const selected = doc.selection.includes(el.id);
            const enter = el.animations?.enter;
            const hasEnter = Boolean(enter && enter.preset !== 'none');
            const hasLoop = Boolean(el.animations && el.animations.loop.preset !== 'none');
            const hasTap = Boolean(el.animations && el.animations.tap.preset !== 'none');
            const leftPct = hasEnter && enter ? (enter.delayMs / totalDurationMs) * 100 : 0;
            const widthPct =
              hasEnter && enter
                ? Math.max(2, (enter.durationMs / totalDurationMs) * 100)
                : 0;

            return (
              <div
                key={el.id}
                onClick={() => {
                  doc.setSelection([el.id]);
                  onSelectElementMotion?.(el.id);
                }}
                className={`flex h-8 border-b border-[#181d2a] cursor-pointer transition-colors ${
                  selected ? 'bg-[#7c5cff]/10' : 'hover:bg-[#131826]'
                }`}
              >
                {/* Track label */}
                <div className="w-[210px] shrink-0 border-r border-[#202636] px-3 flex items-center justify-between gap-2 min-w-0">
                  <span
                    className={`text-[11px] truncate ${
                      selected ? 'text-white font-medium' : 'text-[#c3c8d6]'
                    }`}
                  >
                    {el.name}
                  </span>
                  <span className="text-[10px] font-mono text-[#7c8499] shrink-0">
                    {hasEnter && enter
                      ? `${enter.delayMs}ms`
                      : hasLoop
                        ? 'Loop'
                        : hasTap
                          ? 'Tap'
                          : '—'}
                  </span>
                </div>

                {/* Track lane */}
                <div className="flex-1 relative flex items-center px-0 overflow-hidden">
                  {/* Subtle grid lines matching ruler */}
                  {rulerTicks.map((t) => (
                    <div
                      key={t}
                      style={{ left: `${(t / totalDurationMs) * 100}%` }}
                      className="absolute top-0 bottom-0 border-l border-[#161b27] pointer-events-none"
                    />
                  ))}

                  {hasEnter && enter ? (
                    <div
                      onPointerDown={(e) => startBarDrag(e, el, 'move')}
                      style={{
                        left: `${Math.min(98, leftPct)}%`,
                        width: `${Math.min(100 - leftPct, widthPct)}%`,
                      }}
                      title={`${PRESET_LABEL[enter.preset]} · Start ${enter.delayMs} ms · Dauer ${enter.durationMs} ms (ziehen zum Verschieben)`}
                      className={`absolute h-5 rounded flex items-center px-2 text-[10px] font-medium cursor-grab active:cursor-grabbing overflow-hidden border ${
                        selected
                          ? 'bg-[#7c5cff]/45 border-[#9f85ff] text-white'
                          : 'bg-[#7c5cff]/25 border-[#7c5cff]/55 text-[#ded7ff] hover:bg-[#7c5cff]/35'
                      }`}
                    >
                      {/* Left resize handle */}
                      <div
                        onPointerDown={(e) => startBarDrag(e, el, 'resizeLeft')}
                        className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/30"
                      />
                      <span className="truncate pointer-events-none">
                        {PRESET_LABEL[enter.preset]} · {enter.durationMs} ms
                      </span>
                      {/* Right resize handle */}
                      <div
                        onPointerDown={(e) => startBarDrag(e, el, 'resizeRight')}
                        className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/30"
                      />
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 pl-2 z-10">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          quickEnableEnter(el, 'slideUp');
                        }}
                        className="px-2 py-0.5 rounded text-[10px] bg-[#161b27] hover:bg-[#7c5cff]/25 text-[#8e96aa] hover:text-white border border-[#242b3d] transition-colors"
                      >
                        + Hochgleiten
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          quickEnableEnter(el, 'fade');
                        }}
                        className="px-2 py-0.5 rounded text-[10px] bg-[#161b27] hover:bg-[#7c5cff]/25 text-[#8e96aa] hover:text-white border border-[#242b3d] transition-colors"
                      >
                        + Fade
                      </button>
                      {hasLoop && (
                        <span className="text-[10px] text-[#38bdf8] font-mono pl-1">
                          Loop: {el.animations?.loop.preset}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Playhead vertical line */}
                  {playheadPct !== null && (
                    <div
                      style={{ left: `${playheadPct}%` }}
                      className="absolute top-0 bottom-0 w-px bg-[#7c5cff] pointer-events-none z-20"
                    />
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
