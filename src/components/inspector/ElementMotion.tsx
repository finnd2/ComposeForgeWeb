/**
 * The "Motion" tab for one element: entrance, tap feedback and loop.
 *
 * Extracted from `InspectorPanel.tsx`; takes `el` (which may be null, for the empty state) and the
 * timeline opener, which was previously reached through the panel's props.
 */
import React from 'react';
import { Film, Sparkles, Wand2 } from 'lucide-react';
import {
  createDefaultMotion,
  EASING_OPTIONS,
  ENTER_PRESETS,
  LOOP_PRESETS,
  TAP_PRESETS,
  type EasingKind,
  type EnterPreset,
  type LoopPreset,
  type TapPreset,
} from '../../core/motion';
import { type Element } from '../../core/model';

import { FormRow, SectionBox, inputCls } from './sections';
import { RegionProps } from './shared';

export interface ElementMotionProps extends RegionProps {
  /** Null renders the "nothing selected" state. */
  element: Element | null;
  /**
   * The screen-level section, rendered above the element's own motion.
   *
   * A slot rather than an import because `ScreenSection` needs the panel's `sectionProps` bundle and
   * importing the panel from here would recreate the cycle this extraction removed.
   */
  screenSection: React.ReactNode;
}

export const ElementMotion: React.FC<ElementMotionProps> = ({
  doc,
  element,
  onOpenTimeline,
  screenSection,
}) => {
  if (!element) {
    return (
      <>
        {screenSection}
        <SectionBox title="Screen-Animationen">
          <p className="text-[11px] text-[#8e96aa] leading-relaxed">
            Wähle ein Element für detaillierte Motion-Presets oder animiere den gesamten Screen
            mit einem Klick gestaffelt.
          </p>
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => doc.staggerScreenAnimations(80, 'slideUp')}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 bg-[#7c5cff]/20 hover:bg-[#7c5cff]/30 border border-[#7c5cff]/45 rounded-md text-xs font-medium text-[#e0d8ff] transition-colors"
            >
              <Wand2 className="w-3.5 h-3.5" />
              Alle Elemente gestaffelt einblenden
            </button>
            <button
              type="button"
              onClick={onOpenTimeline}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 bg-[#171c28] border border-[#262e42] hover:border-[#7c5cff] rounded-md text-xs text-[#e6e9f2] transition-colors"
            >
              <Film className="w-3.5 h-3.5 text-[#b5a3ff]" />
              Timeline-Dock öffnen
            </button>
          </div>
        </SectionBox>
      </>
    );
  }

  const motion = element.animations ?? createDefaultMotion();

  return (
    <>
      <SectionBox title={`Einblenden · ${element.name}`}>
        <div className="grid grid-cols-2 gap-1.5">
          {ENTER_PRESETS.map((p) => {
            const active = motion.enter.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                title={p.hint}
                onClick={() =>
                  doc.updateElementMotion(element.id, (m) => {
                    m.enter.preset = p.id as EnterPreset;
                    return m;
                  })
                }
                className={`px-2 py-1.5 rounded-md text-left text-[11px] font-medium border transition-colors truncate ${
                  active
                    ? 'bg-[#7c5cff]/25 border-[#7c5cff] text-white'
                    : 'bg-[#0b0e15] border-[#202636] text-[#9aa3b8] hover:text-white hover:border-[#343e58]'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {motion.enter.preset !== 'none' && (
          <div className="space-y-2 pt-1.5 border-t border-[#1c2233]">
            <FormRow label="Start (ms)">
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={2000}
                  step={20}
                  value={motion.enter.delayMs}
                  onChange={(e) =>
                    doc.updateElementMotion(element.id, (m) => {
                      m.enter.delayMs = Number(e.target.value);
                      return m;
                    })
                  }
                  className="flex-1 accent-[#7c5cff]"
                />
                <span className="text-[11px] font-mono tabular-nums text-[#9aa3b8] w-13 text-right whitespace-nowrap shrink-0">
                  {motion.enter.delayMs} ms
                </span>
              </div>
            </FormRow>
            <FormRow label="Dauer (ms)">
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={100}
                  max={1500}
                  step={20}
                  value={motion.enter.durationMs}
                  onChange={(e) =>
                    doc.updateElementMotion(element.id, (m) => {
                      m.enter.durationMs = Number(e.target.value);
                      return m;
                    })
                  }
                  className="flex-1 accent-[#7c5cff]"
                />
                <span className="text-[11px] font-mono tabular-nums text-[#9aa3b8] w-13 text-right whitespace-nowrap shrink-0">
                  {motion.enter.durationMs} ms
                </span>
              </div>
            </FormRow>
            {['slideUp', 'slideDown', 'slideLeft', 'slideRight', 'bounce'].includes(
              motion.enter.preset,
            ) && (
              <FormRow label="Distanz (dp)">
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={6}
                    max={120}
                    step={2}
                    value={motion.enter.distanceDp}
                    onChange={(e) =>
                      doc.updateElementMotion(element.id, (m) => {
                        m.enter.distanceDp = Number(e.target.value);
                        return m;
                      })
                    }
                    className="flex-1 accent-[#7c5cff]"
                  />
                  <span className="text-[11px] font-mono tabular-nums text-[#9aa3b8] w-12 text-right whitespace-nowrap shrink-0">
                    {motion.enter.distanceDp} dp
                  </span>
                </div>
              </FormRow>
            )}

            {/* Visual Easing Curves */}
            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] text-[#9aa3b8]">Easing-Kurve</div>
              <div className="grid grid-cols-3 gap-1.5">
                {EASING_OPTIONS.map((opt) => {
                  const active = motion.enter.easing === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        doc.updateElementMotion(element.id, (m) => {
                          m.enter.easing = opt.id as EasingKind;
                          return m;
                        })
                      }
                      className={`p-1.5 rounded-md border flex flex-col items-center gap-1 transition-colors ${
                        active
                          ? 'bg-[#7c5cff]/25 border-[#7c5cff] text-white'
                          : 'bg-[#0b0e15] border-[#202636] text-[#8e96aa] hover:text-white'
                      }`}
                    >
                      <svg width="28" height="24" viewBox="0 0 28 24" fill="none">
                        <path
                          d={opt.svgPath}
                          stroke={active ? '#c4b5fd' : '#7c8499'}
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          fill="none"
                        />
                      </svg>
                      <span className="text-[9px] leading-none truncate max-w-full">
                        {opt.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </SectionBox>

      <SectionBox title="Tap / Klick-Feedback">
        <div className="grid grid-cols-2 gap-1.5">
          {TAP_PRESETS.map((p) => {
            const active = motion.tap.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                title={p.hint}
                onClick={() =>
                  doc.updateElementMotion(element.id, (m) => {
                    m.tap.preset = p.id as TapPreset;
                    return m;
                  })
                }
                className={`px-2 py-1.5 rounded-md text-left text-[11px] font-medium border transition-colors truncate ${
                  active
                    ? 'bg-[#7c5cff]/25 border-[#7c5cff] text-white'
                    : 'bg-[#0b0e15] border-[#202636] text-[#9aa3b8] hover:text-white'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        {motion.tap.preset !== 'none' && (
          <FormRow label="Dauer (ms)">
            <input
              type="number"
              min={60}
              max={600}
              step={20}
              value={motion.tap.durationMs}
              onChange={(e) =>
                doc.updateElementMotion(element.id, (m) => {
                  m.tap.durationMs = Math.max(60, Math.min(600, Number(e.target.value) || 140));
                  return m;
                })
              }
              className={`${inputCls} font-mono tabular-nums`}
            />
          </FormRow>
        )}
      </SectionBox>

      <SectionBox title="Dauer-Loop">
        <div className="grid grid-cols-2 gap-1.5">
          {LOOP_PRESETS.map((p) => {
            const active = motion.loop.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                title={p.hint}
                onClick={() =>
                  doc.updateElementMotion(element.id, (m) => {
                    m.loop.preset = p.id as LoopPreset;
                    return m;
                  })
                }
                className={`px-2 py-1.5 rounded-md text-left text-[11px] font-medium border transition-colors truncate ${
                  active
                    ? 'bg-[#7c5cff]/25 border-[#7c5cff] text-white'
                    : 'bg-[#0b0e15] border-[#202636] text-[#9aa3b8] hover:text-white'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        {motion.loop.preset !== 'none' && (
          <div className="space-y-2 pt-1">
            <FormRow label="Zyklus (ms)">
              <input
                type="number"
                min={400}
                max={6000}
                step={100}
                value={motion.loop.durationMs}
                onChange={(e) =>
                  doc.updateElementMotion(element.id, (m) => {
                    m.loop.durationMs = Math.max(400, Math.min(6000, Number(e.target.value) || 1800));
                    return m;
                  })
                }
                className={`${inputCls} font-mono tabular-nums`}
              />
            </FormRow>
            {motion.loop.preset !== 'spin' && (
              <FormRow label="Stärke">
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={2}
                    max={24}
                    value={motion.loop.amplitude}
                    onChange={(e) =>
                      doc.updateElementMotion(element.id, (m) => {
                        m.loop.amplitude = Number(e.target.value);
                        return m;
                      })
                    }
                    className="flex-1 accent-[#7c5cff]"
                  />
                  <span className="text-[11px] font-mono tabular-nums text-[#9aa3b8] w-7 text-right">
                    {motion.loop.amplitude}
                  </span>
                </div>
              </FormRow>
            )}
          </div>
        )}
      </SectionBox>

      <button
        type="button"
        onClick={onOpenTimeline}
        className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-[#171c28] border border-[#262e42] hover:border-[#7c5cff] rounded-lg text-xs font-medium text-[#e6e9f2] transition-colors"
      >
        <Sparkles className="w-3.5 h-3.5 text-[#b5a3ff]" />
        Timeline-Dock für Timing öffnen
      </button>
    </>
  );
};
