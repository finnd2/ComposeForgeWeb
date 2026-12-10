/**
 * The inspector sections that do not own state: project output settings, the active screen, the
 * per-field value editor, and the flat logic registry.
 *
 * Extracted from `InspectorPanel.tsx` (2 534 lines against a 1 500 budget). These four need only the
 * document and a handful of `doc.*` commands; the panels that own state (element properties, logic,
 * motion, block cards) stay in the panel where that state lives.
 *
 * **Rule for this file: no `useState`.** A section that needs state belongs back in the panel.
 */
import React from 'react';
import { Package, Palette, X } from 'lucide-react';
import {
  findElement,
  findScreen,
  type ConnAction,
  type Element,
  type ProjectScaleMode,
} from '../../core/model';
import type { DocumentController } from '../../hooks/useDocument';
import type { ThemeSwatch } from '../../core/theme';
import {
  createDefaultScreenTransition,
  SCREEN_TRANSITIONS,
  type ScreenTransitionType,
} from '../../core/motion';

export const inputCls =
  'w-full bg-[#0b0e15] border border-[#242b3d] focus:border-[#7c5cff] rounded-md px-2 py-1 text-xs text-[#e6e9f2] outline-none';

export const SectionBox: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="border border-[#202636] rounded-lg p-3 space-y-2.5 bg-[#111520]">
    <h3 className="text-[11px] font-semibold text-[#8e96aa] tracking-wide">{title}</h3>
    {children}
  </section>
);

export const FormRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="grid grid-cols-[84px_1fr] items-center gap-2">
    <label className="text-[11px] text-[#9aa3b8] truncate">{label}</label>
    <div className="min-w-0">{children}</div>
  </div>
);

export const QUICK_ICONS = ['←', '☰', '+', '★', '♥', '✓', '✕', '⚙', '⋮', '›'];

const NAV_ACTIONS: Record<ConnAction, string> = {
  navigate: 'Navigiere zu Screen',
  popBackStack: 'Zurück (popBackStack)',
  navigateAndClear: 'Navigieren & Stack leeren',
  toggle: 'Sichtbarkeit umschalten',
  show: 'Einblenden',
  hide: 'Ausblenden',
  setText: 'Text setzen',
};

export const DEVICE_PRESETS: Array<{ label: string; w: number; h: number }> = [
  { label: 'Kompakt · 360×640', w: 360, h: 640 },
  { label: 'Standard · 360×720', w: 360, h: 720 },
  { label: 'Pixel · 412×915', w: 412, h: 915 },
  { label: 'Tablet · 600×960', w: 600, h: 960 },
];

/** Everything a section may need from the panel. Passed as one object: `{...sectionProps}`. */
export interface SectionProps {
  doc: DocumentController;
  onPageChange: (page: 'props' | 'motion' | 'logic' | 'project') => void;
  onOpenPlugins: () => void;
  onOpenTheme: () => void;
  setShowStateModal: (open: boolean) => void;
}

/** Project · output & resolution, the shared states and plugin entry points. */
export const ProjectSection: React.FC<SectionProps> = (props) => {
  const { doc, setShowStateModal, onOpenPlugins, onOpenTheme } = props;
  const renderProjectBox = () => {

    const p = doc.project;
    return (
      <SectionBox title="Projekt · Ausgabe & Auflösung">
        <FormRow label="Name">
          <input
            type="text"
            value={p.name}
            onChange={(e) => doc.setProjectField('name', e.target.value)}
            className={inputCls}
          />
        </FormRow>
        <FormRow label="Package">
          <input
            type="text"
            value={p.packageName}
            onChange={(e) => doc.setProjectField('packageName', e.target.value)}
            className={`${inputCls} font-mono`}
          />
        </FormRow>
        <FormRow label="Skalierung">
          <select
            value={p.scaleMode}
            onChange={(e) => doc.setProjectField('scaleMode', e.target.value as ProjectScaleMode)}
            className={inputCls}
          >
            <option value="proportional">Proportional (Entwurfsbreite)</option>
            <option value="percent">Prozent (Screen)</option>
            <option value="fixed">Feste dp</option>
          </select>
        </FormRow>
        <FormRow label="Statusleiste">
          <label className="flex items-center gap-2 text-xs text-[#d7dae3] cursor-pointer">
            <input
              type="checkbox"
              checked={p.statusBarsPadding}
              onChange={(e) => doc.setProjectField('statusBarsPadding', e.target.checked)}
              className="accent-[#8b5cf6]"
            />
            <span>statusBarsPadding()</span>
          </label>
        </FormRow>
        <FormRow label="Geräte-Preset">
          <select
            value=""
            onChange={(e) => {
              const found = DEVICE_PRESETS.find((pr) => pr.label === e.target.value);
              if (found) doc.setProjectField('device', { w: found.w, h: found.h });
            }}
            className={inputCls}
          >
            <option value="">Geräte-Preset wählen …</option>
            {DEVICE_PRESETS.map((pr) => (
              <option key={pr.label} value={pr.label}>
                {pr.label}
              </option>
            ))}
          </select>
        </FormRow>
        <FormRow label="Entwurf (dp)">
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min={200}
              max={2000}
              value={p.device.w}
              onChange={(e) =>
                doc.setProjectField('device', {
                  ...p.device,
                  w: Math.max(200, Number(e.target.value) || 360),
                })
              }
              className={`${inputCls} font-mono tabular-nums`}
            />
            <span className="text-[#717990]">×</span>
            <input
              type="number"
              min={200}
              max={3000}
              value={p.device.h}
              onChange={(e) =>
                doc.setProjectField('device', {
                  ...p.device,
                  h: Math.max(200, Number(e.target.value) || 720),
                })
              }
              className={`${inputCls} font-mono tabular-nums`}
            />
          </div>
        </FormRow>
        <FormRow label="Raster (dp)">
          <input
            type="number"
            min={2}
            max={64}
            value={p.grid}
            onChange={(e) =>
              doc.setProjectField('grid', Math.max(2, Math.min(64, Number(e.target.value) || 8)))
            }
            className={`${inputCls} font-mono tabular-nums`}
          />
        </FormRow>
        <FormRow label="Start-Screen">
          <select
            value={p.startScreen}
            onChange={(e) => doc.setProjectField('startScreen', e.target.value)}
            className={inputCls}
          >
            {p.screens.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </FormRow>
        <FormRow label="Theme">
          <button
            type="button"
            onClick={onOpenTheme}
            className="w-full flex items-center gap-1.5 py-1.5 px-2.5 bg-[#171c28] border border-[#262e42] hover:border-[#7c5cff] rounded-md text-xs text-[#e6e9f2] text-left transition-colors"
          >
            <Palette className="w-3.5 h-3.5 text-[#b5a3ff] shrink-0" />
            <span className="truncate">Theme-Studio öffnen …</span>
            <span
              className="ml-auto w-3.5 h-3.5 rounded-sm border border-white/20 shrink-0"
              style={{ backgroundColor: p.theme.primary }}
            />
          </button>
        </FormRow>
        <FormRow label="States">
          <button
            type="button"
            onClick={() => setShowStateModal(true)}
            className="w-full py-1.5 px-2.5 bg-[#171c28] border border-[#262e42] hover:border-[#7c5cff] rounded-md text-xs text-[#e6e9f2] text-left transition-colors"
          >
            Gemeinsame States … ({p.sharedState.length})
          </button>
        </FormRow>
        <FormRow label="Plugins">
          <button
            type="button"
            onClick={onOpenPlugins}
            className="w-full flex items-center gap-1.5 py-1.5 px-2.5 bg-[#171c28] border border-[#262e42] hover:border-[#7c5cff] rounded-md text-xs text-[#e6e9f2] text-left transition-colors"
          >
            <Package className="w-3.5 h-3.5 text-[#b5a3ff] shrink-0" />
            <span className="truncate">
              Plugins & Gradle … ({p.plugins.enabled.length})
            </span>
          </button>
        </FormRow>
      </SectionBox>
    );
  };
  return <>{renderProjectBox()}</>;
};

/** Active screen: name, background, status bar, scrolling, transition. */
export const ScreenSection: React.FC<SectionProps> = (props) => {
  const { doc } = props;
  const renderScreenBox = () => {

    const s = doc.activeScreen;
    return (
      <SectionBox title={`Screen · ${s.name}`}>
        <FormRow label="Name">
          <input
            type="text"
            value={s.name}
            onChange={(e) => doc.renameScreen(s.id, e.target.value)}
            className={inputCls}
          />
        </FormRow>
        <FormRow label="Hintergrund">
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={s.bg}
              onChange={(e) => doc.setScreenField(s.id, 'bg', e.target.value.toUpperCase())}
              className="w-7 h-7 rounded bg-transparent border border-[#262b39] cursor-pointer shrink-0"
            />
            <input
              type="text"
              value={s.bg}
              onChange={(e) => doc.setScreenField(s.id, 'bg', e.target.value)}
              className={`${inputCls} font-mono`}
            />
          </div>
        </FormRow>
        <FormRow label="Statusleiste">
          <select
            value={s.statusBarsPadding === null ? 'inherit' : s.statusBarsPadding ? 'on' : 'off'}
            onChange={(e) => {
              const v = e.target.value;
              doc.setScreenField(
                s.id,
                'statusBarsPadding',
                v === 'inherit' ? null : v === 'on',
              );
            }}
            className={inputCls}
          >
            <option value="inherit">Projektstandard</option>
            <option value="on">Statusleisten-Padding an</option>
            <option value="off">Statusleisten-Padding aus</option>
          </select>
        </FormRow>
        <FormRow label="Scrollen">
          <label className="flex items-center gap-2 text-xs text-[#d7dae3] cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(s.scrollable)}
              onChange={(e) => doc.setScreenField(s.id, 'scrollable', e.target.checked)}
              className="accent-[#7c5cff]"
            />
            <span>Vertikal scrollbar (verticalScroll)</span>
          </label>
        </FormRow>
        <FormRow label="Übergang">
          <div className="flex items-center gap-1.5 min-w-0">
            <select
              value={s.transition?.type ?? 'slideHorizontal'}
              onChange={(e) =>
                doc.setScreenTransition(s.id, {
                  ...(s.transition ?? createDefaultScreenTransition()),
                  type: e.target.value as ScreenTransitionType,
                })
              }
              className={`${inputCls} flex-1 min-w-0`}
            >
              {SCREEN_TRANSITIONS.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.label}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={80}
              max={1500}
              step={20}
              value={s.transition?.durationMs ?? 300}
              onChange={(e) =>
                doc.setScreenTransition(s.id, {
                  ...(s.transition ?? createDefaultScreenTransition()),
                  durationMs: Math.max(80, Math.min(1500, Number(e.target.value) || 300)),
                })
              }
              title="Übergangsdauer in ms"
              className={`${inputCls} w-[54px] shrink-0 font-mono tabular-nums`}
            />
          </div>
        </FormRow>
      </SectionBox>
    );
  };
  return <>{renderScreenBox()}</>;
};

/** The value editor for one property key of one element. */
export const FieldEditor: React.FC<
  SectionProps & { element: Element; fieldKey: string; themeSwatches: ThemeSwatch[] }
> = (props) => {
  const { doc, element, fieldKey, themeSwatches } = props;
  const renderPropEditor = (el: Element, key: string) => {

    const val = element.props[key];
    if (
      key === 'text' ||
      key === 'placeholder' ||
      key === 'subtitle' ||
      key === 'trailing' ||
      key === 'items'
    ) {
      return (
        <input
          type="text"
          value={String(val ?? '')}
          placeholder={
            key === 'text'
              ? 'Text oder ${appState.name}'
              : key === 'items'
                ? 'Start,Suche,Profil'
                : ''
          }
          onChange={(e) => doc.setProp(element.id, key, e.target.value)}
          className={inputCls}
        />
      );
    }
    if (key === 'icon') {
      return (
        <div className="space-y-1.5">
          <input
            type="text"
            value={String(val ?? '')}
            onChange={(e) => doc.setProp(element.id, key, e.target.value)}
            className={inputCls}
          />
          <div className="flex flex-wrap gap-1">
            {QUICK_ICONS.map((glyph) => (
              <button
                key={glyph}
                type="button"
                onClick={() => doc.setProp(element.id, key, glyph)}
                className={`w-6 h-6 rounded text-xs flex items-center justify-center border transition-colors ${
                  String(val ?? '') === glyph
                    ? 'bg-[#8b5cf6]/25 border-[#8b5cf6] text-white'
                    : 'bg-[#0b0d12] border-[#262b39] text-[#9aa3b8] hover:text-white'
                }`}
              >
                {glyph}
              </button>
            ))}
          </div>
        </div>
      );
    }
    if (key === 'fontSize' || key === 'radius' || key === 'spacing' || key === 'padding') {
      return (
        <input
          type="number"
          min={0}
          max={200}
          value={Number(val ?? 0)}
          onChange={(e) => doc.setProp(element.id, key, Math.max(0, Number(e.target.value) || 0))}
          className={`${inputCls} font-mono tabular-nums`}
        />
      );
    }
    if (key === 'bold' || key === 'checked') {
      return (
        <input
          type="checkbox"
          checked={Boolean(val)}
          onChange={(e) => doc.setProp(element.id, key, e.target.checked)}
          className="accent-[#8b5cf6]"
        />
      );
    }
    if (key === 'value') {
      if (element.type === 'bottombar' || element.type === 'radiogroup') {
        const count = String(element.props.items ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean).length;
        const maxIdx = Math.max(0, (count || 3) - 1);
        return (
          <input
            type="number"
            min={0}
            max={maxIdx}
            value={Math.max(0, Math.min(maxIdx, Number(val ?? 0)))}
            onChange={(e) =>
              doc.setProp(
                element.id,
                key,
                Math.max(0, Math.min(maxIdx, Number(e.target.value) || 0)),
              )
            }
            className={`${inputCls} font-mono tabular-nums`}
          />
        );
      }
      return (
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={100}
            value={Number(val ?? 50)}
            onChange={(e) => doc.setProp(element.id, key, Number(e.target.value))}
            className="flex-1 accent-[#8b5cf6]"
          />
          <span className="text-[11px] font-mono tabular-nums text-[#8b92a6] w-7 text-right">
            {Number(val ?? 50)}
          </span>
        </div>
      );
    }
    if (key === 'align') {
      return (
        <select
          value={String(val ?? 'left')}
          onChange={(e) => doc.setProp(element.id, key, e.target.value)}
          className={inputCls}
        >
          <option value="left">Links</option>
          <option value="center">Zentriert</option>
          <option value="right">Rechts</option>
        </select>
      );
    }
    // Colors (bg / fg) with 1-click Theme Swatches
    const hex = String(val ?? '#4F46E5');
    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={/^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#4F46E5'}
            onChange={(e) => doc.setProp(element.id, key, e.target.value.toUpperCase())}
            className="w-7 h-7 rounded bg-transparent border border-[#242b3d] cursor-pointer shrink-0"
          />
          <input
            type="text"
            value={hex}
            onChange={(e) => doc.setProp(element.id, key, e.target.value)}
            className={`${inputCls} font-mono`}
          />
        </div>
        <div className="flex items-center gap-1 flex-wrap">
          {themeSwatches.map((sw) => (
            <button
              key={sw.label}
              type="button"
              title={`Theme: ${sw.label} (${sw.color})`}
              onClick={() => doc.setProp(element.id, key, sw.color.toUpperCase())}
              className="w-4 h-4 rounded-sm border border-white/20 hover:scale-110 transition-transform"
              style={{ backgroundColor: sw.color }}
            />
          ))}
        </div>
      </div>
    );
  };
  return <>{renderPropEditor(element, fieldKey)}</>;
};

/** Every action id in the project, plus the connection list. Filters nothing: it is an overview. */
export const LogicOverview: React.FC<SectionProps> = (props) => {
  const { doc, onPageChange } = props;
  const renderRegistryOverview = () => {

    const actionRows = doc.project.screens.flatMap((s) =>
      s.elements.filter((e) => e.actionId).map((e) => ({ screen: s, el: e })),
    );
    return (
      <SectionBox title="Logik-Registry">
        <p className="text-[11px] text-[#8b92a6] leading-relaxed">
          Alle Action-IDs im Projekt. Wähle einen Eintrag, um direkt zum Element zu springen.
        </p>
        {actionRows.length === 0 ? (
          <div className="text-xs text-[#717990]">Noch keine Action-IDs vergeben.</div>
        ) : (
          <div className="space-y-1">
            {actionRows.map(({ screen, el: item }) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  doc.setActiveScreen(screen.id);
                  doc.setSelection([item.id]);
                  onPageChange('logic');
                }}
                className="w-full text-left px-2.5 py-2 bg-[#171c28] border border-[#272e40] hover:border-[#8b5cf6] rounded-md transition-colors"
              >
                <div className="text-xs font-mono text-[#c4b5fd] truncate">{item.actionId}</div>
                <div className="text-[10px] text-[#8b92a6]">
                  {screen.name} · {item.name}
                </div>
              </button>
            ))}
          </div>
        )}
        <div className="pt-2 border-t border-[#1d212c] space-y-1.5">
          <div className="text-[11px] font-medium text-[#9aa3b8]">
            Verbindungen ({doc.project.connections.length})
          </div>
          {doc.project.connections.map((c) => {
            const src = findElement(doc.project, c.from);
            const target =
              c.action === 'popBackStack'
                ? 'Back-Stack'
                : c.action === 'navigate' || c.action === 'navigateAndClear'
                  ? findScreen(doc.project, c.targetScreen || '')?.name
                  : findElement(doc.project, c.targetEl || '')?.name;
            return (
              <div
                key={c.id}
                className="text-[11px] text-[#8b92a6] flex items-center justify-between gap-2"
              >
                <span className="truncate">
                  {src?.name ?? '?'} → {target ?? '?'} · {NAV_ACTIONS[c.action]}
                </span>
                <button
                  type="button"
                  onClick={() => doc.removeConnection(c.id)}
                  className="text-[#717990] hover:text-rose-400 shrink-0"
                  title="Verbindung entfernen"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      </SectionBox>
    );
  };
  return <>{renderRegistryOverview()}</>;
};
