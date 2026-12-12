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
  type ScaleMode,
} from '../../core/model';
import { DocumentController } from '../../hooks/useDocument';
import { ThemeSwatch } from '../../core/theme';
import { getWidgetDef } from '../../core/registry';
import { FieldMetaSource } from '../../core/fieldMeta';
import { FieldControl } from './FieldControl';
import { createDefaultScreenTransition, SCREEN_TRANSITIONS, type ScreenTransitionType } from '../../core/motion';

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

/**
 * The widget's declaration, or a bare field list for a plugin widget the catalog does not know.
 *
 * Plugin widgets are registered at runtime, so they have no compile-time `WidgetDef`. Falling back to
 * `fields: []` would hide their editor entirely; falling back to "the element's own props" keeps the
 * generic controls working, which is what a plugin widget expects.
 */
export function widgetDefOrFallback(type: string): FieldMetaSource {
  return getWidgetDef(type) ?? { type, fields: [] };
}

/**
 * How an element's geometry scales with the screen.
 *
 * Lives here, with the other inspector tables, because both the project default and the per-element
 * override pick from it and they must offer the same choices.
 */
export const SCALE_MODES: Array<{ value: ScaleMode; label: string }> = [
  { value: 'inherit', label: 'Projektstandard' },
  { value: 'fixed', label: 'Feste dp' },
  { value: 'proportional', label: 'Proportional (Breite)' },
  { value: 'percent', label: 'Prozent (Screen)' },
];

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
  /**
   * One field, rendered from metadata rather than from the property's name.
   *
   * The old version was a 12-branch ladder on `key` plus a second one on `element.type`; adding a
   * widget with a new field kind meant editing it. Now the widget declares `fieldEditors` and
   * `components/inspector/FieldControl.tsx` maps kinds to controls.
   */
  const renderPropEditor = (_el: Element, key: string) => (
    <FieldControl
      widget={widgetDefOrFallback(element.type)}
      props={element.props as unknown as Record<string, unknown>}
      fieldKey={key}
      themeSwatches={themeSwatches}
      onChange={(fieldKey, value) => doc.setProp(element.id, fieldKey, value)}
      renderAsset={(fieldKey) => (
        <input
          type="text"
          value={String(element.props[fieldKey as keyof typeof element.props] ?? '')}
          onChange={(e) => doc.setProp(element.id, fieldKey, e.target.value)}
          className={inputCls}
          placeholder="data:… oder https://…"
        />
      )}
    />
  );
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
