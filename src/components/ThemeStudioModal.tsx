import React, { useState } from 'react';
import { Check, Moon, Palette, Sun, Wand2, X } from 'lucide-react';
import { THEME_PRESETS, type AppTheme } from '../core/theme';
import type { DocumentController } from '../hooks/useDocument';

interface ThemeStudioModalProps {
  doc: DocumentController;
  onClose: () => void;
}

const TOKEN_FIELDS: Array<{ key: keyof AppTheme; label: string }> = [
  { key: 'primary', label: 'Primary' },
  { key: 'onPrimary', label: 'On Primary' },
  { key: 'secondary', label: 'Secondary' },
  { key: 'background', label: 'Hintergrund' },
  { key: 'surface', label: 'Surface (Karten)' },
  { key: 'surfaceVariant', label: 'Surface Variant' },
  { key: 'onSurface', label: 'Textfarbe' },
  { key: 'outline', label: 'Rahmen / Outline' },
];

export const ThemeStudioModal: React.FC<ThemeStudioModalProps> = ({ doc, onClose }) => {
  const [draft, setDraft] = useState<AppTheme>(() => ({ ...doc.project.theme }));

  const selectPreset = (theme: AppTheme) => {
    setDraft({ ...theme });
  };

  const setColor = (key: keyof AppTheme, val: string) => {
    setDraft((prev) => ({
      ...prev,
      presetId: 'custom',
      [key]: val,
    }));
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-[#111520] border border-[#262e42] rounded-xl w-full max-w-4xl max-h-[88vh] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#0f1219] border-b border-[#202636] shrink-0">
          <div className="flex items-center gap-2.5">
            <Palette className="w-4 h-4 text-[#7c5cff]" />
            <div>
              <h2 className="text-sm font-semibold text-white">Material 3 Theme-Studio</h2>
              <p className="text-[11px] text-[#8e96aa]">
                Farbsystem, Eckenradius & <code className="font-mono text-[#b5a3ff]">AppTheme.kt</code> für alle Screens steuern
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-[#8e96aa] hover:text-white hover:bg-[#1a2030]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-[1.25fr_0.95fr] gap-5">
          {/* Left column: Presets + Token pickers */}
          <div className="space-y-5">
            <div>
              <div className="text-xs font-semibold text-[#e6e9f2] mb-2.5">Kuratierte App-Themes</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {THEME_PRESETS.map((preset) => {
                  const active = draft.presetId === preset.id;
                  const t = preset.theme;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => selectPreset(t)}
                      className={`text-left p-3 rounded-lg border transition-colors ${
                        active
                          ? 'bg-[#7c5cff]/14 border-[#7c5cff] text-white'
                          : 'bg-[#0c0f17] border-[#202636] hover:border-[#343e58] text-[#d7dae3]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 mb-2">
                        <div className="flex items-center gap-1">
                          {[t.primary, t.secondary, t.background, t.surfaceVariant].map((c, idx) => (
                            <span
                              key={idx}
                              className="w-4 h-4 rounded-sm border border-black/25"
                              style={{ backgroundColor: c }}
                            />
                          ))}
                        </div>
                        {active && <Check className="w-3.5 h-3.5 text-[#b5a3ff]" />}
                      </div>
                      <div className="text-xs font-semibold truncate">{preset.name}</div>
                      <div className="text-[10px] text-[#8e96aa] mt-0.5 line-clamp-1">
                        {t.darkMode ? 'Dark' : 'Light'} · {t.defaultRadius} dp
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-semibold text-[#e6e9f2]">Farb-Tokens</span>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      presetId: 'custom',
                      darkMode: !prev.darkMode,
                    }))
                  }
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] bg-[#161b27] border border-[#262e42] text-[#d7dae3] hover:border-[#7c5cff]"
                >
                  {draft.darkMode ? <Moon className="w-3 h-3 text-[#b5a3ff]" /> : <Sun className="w-3 h-3 text-amber-300" />}
                  {draft.darkMode ? 'Dark ColorScheme' : 'Light ColorScheme'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {TOKEN_FIELDS.map(({ key, label }) => {
                  const val = String(draft[key]);
                  return (
                    <div
                      key={key}
                      className="flex items-center gap-2 bg-[#0c0f17] border border-[#202636] rounded-lg px-2.5 py-1.5"
                    >
                      <input
                        type="color"
                        value={/^#[0-9a-fA-F]{6}$/.test(val) ? val : '#4F46E5'}
                        onChange={(e) => setColor(key, e.target.value.toUpperCase())}
                        className="w-6 h-6 rounded bg-transparent border border-[#2a3146] cursor-pointer shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] text-[#8e96aa] leading-none mb-0.5">{label}</div>
                        <input
                          type="text"
                          value={val}
                          onChange={(e) => setColor(key, e.target.value)}
                          className="w-full bg-transparent text-xs font-mono text-[#e6e9f2] outline-none"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Radius slider */}
            <div className="bg-[#0c0f17] border border-[#202636] rounded-lg p-3 flex items-center gap-3">
              <span className="text-xs text-[#c3c8d6] whitespace-nowrap">Standard-Eckenradius</span>
              <input
                type="range"
                min={0}
                max={28}
                value={draft.defaultRadius}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    presetId: 'custom',
                    defaultRadius: Number(e.target.value),
                  }))
                }
                className="flex-1 accent-[#7c5cff]"
              />
              <span className="text-xs font-mono tabular-nums text-white w-11 text-right">
                {draft.defaultRadius} dp
              </span>
            </div>
          </div>

          {/* Right column: Live Material 3 Preview Card */}
          <div className="flex flex-col gap-3">
            <div className="text-xs font-semibold text-[#e6e9f2]">Live-Vorschau (Android M3)</div>
            <div
              className="rounded-xl p-4 border flex flex-col gap-3 shadow-xl transition-colors"
              style={{
                backgroundColor: draft.background,
                borderColor: draft.outline,
                color: draft.onSurface,
              }}
            >
              {/* Simulated Hero gradient card */}
              <div
                className="p-4 shadow-md"
                style={{
                  background: `linear-gradient(135deg, ${draft.primary}, ${draft.secondary})`,
                  color: draft.onPrimary,
                  borderRadius: `${draft.defaultRadius}px`,
                }}
              >
                <div className="text-[10px] uppercase tracking-wider opacity-80">ComposeForge M3</div>
                <div className="text-lg font-bold mt-0.5">Tagesübersicht</div>
                <div className="text-xs opacity-85 mt-1">
                  Exportiert sauber als MaterialTheme in AppTheme.kt
                </div>
              </div>

              {/* Simulated KPI row */}
              <div className="grid grid-cols-2 gap-2.5">
                <div
                  className="p-3 border"
                  style={{
                    backgroundColor: draft.surface,
                    borderColor: draft.outline,
                    borderRadius: `${draft.defaultRadius}px`,
                  }}
                >
                  <div className="text-[11px] opacity-65">Aktivität</div>
                  <div className="text-lg font-bold font-mono tabular-nums mt-0.5">84 %</div>
                </div>
                <div
                  className="p-3"
                  style={{
                    backgroundColor: draft.surfaceVariant,
                    borderRadius: `${draft.defaultRadius}px`,
                  }}
                >
                  <div className="text-[11px] opacity-70">Serie</div>
                  <div className="text-lg font-bold font-mono tabular-nums mt-0.5">12 Tage</div>
                </div>
              </div>

              {/* Simulated Action row */}
              <div className="flex items-center gap-2 pt-1">
                <div
                  className="flex-1 py-2.5 text-center text-xs font-semibold"
                  style={{
                    backgroundColor: draft.primary,
                    color: draft.onPrimary,
                    borderRadius: `${Math.min(draft.defaultRadius, 24)}px`,
                  }}
                >
                  Primär-Aktion
                </div>
                <div
                  className="px-3.5 py-2.5 text-center text-xs font-semibold border"
                  style={{
                    borderColor: draft.primary,
                    color: draft.primary,
                    borderRadius: `${Math.min(draft.defaultRadius, 24)}px`,
                  }}
                >
                  Sekundär
                </div>
              </div>
            </div>

            <div className="text-[11px] text-[#8e96aa] leading-relaxed bg-[#0c0f17] border border-[#202636] rounded-lg p-3">
              <strong className="text-[#d7dae3]">Tipp:</strong> Mit „Auf alle Screens anwenden“ werden
              Hintergründe, Buttons, Karten und Textfarben aller Screens intelligent auf das neue
              Farbsystem umgestellt (per Strg+Z jederzeit rückgängig machbar).
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 bg-[#0f1219] border-t border-[#202636] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-md text-xs bg-[#171c28] border border-[#262e42] hover:border-[#3c4663] text-[#d7dae3]"
          >
            Abbrechen
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                doc.applyTheme(draft, false);
                onClose();
              }}
              className="px-3.5 py-1.5 rounded-md text-xs bg-[#171c28] border border-[#262e42] hover:border-[#7c5cff] text-[#e6e9f2]"
            >
              Nur Tokens speichern
            </button>
            <button
              type="button"
              onClick={() => {
                doc.applyTheme(draft, true);
                onClose();
              }}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-md text-xs font-semibold bg-[#7c5cff] hover:bg-[#8d70ff] text-white"
            >
              <Wand2 className="w-3.5 h-3.5" />
              Auf alle Screens anwenden
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
