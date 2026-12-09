import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowUp,
  Film,
  LayoutList,
  Link2,
  Package,
  Palette,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
  Boxes,
} from 'lucide-react';
import { isExternalHttpUrl, isIdbMediaRef } from '../core/mediaStore';
import {
  allElements,
  buildContainerMembership,
  createBlock,
  findElement,
  findScreen,
  isNavAction,
  isStackContainer,
  type Block,
  type ConnAction,
  type Element,
  type ProjectScaleMode,
  type ScaleMode,
  type StateVarType,
  STATE_VAR_TYPES,
  findComponent,
  componentInstances,
  isListType,
} from '../core/model';
import {
  createDefaultMotion,
  createDefaultScreenTransition,
  EASING_OPTIONS,
  ENTER_PRESETS,
  LOOP_PRESETS,
  SCREEN_TRANSITIONS,
  TAP_PRESETS,
  type EasingKind,
  type EnterPreset,
  type LoopPreset,
  type ScreenTransitionType,
  type TapPreset,
} from '../core/motion';
import { getEnabledPluginBlocks, isPluginEnabled } from '../core/plugins';
import { BLOCK_DEFS, BLOCK_MAP, getWidgetDef } from '../core/registry';
import { compatibleStateTypes, isBindable, resolveBinding } from '../core/bindings';
import { getThemeSwatches } from '../core/theme';
import type { DocumentController } from '../hooks/useDocument';

const FIELD_LABELS: Record<string, string> = {
  text: 'Text',
  subtitle: 'Untertitel',
  trailing: 'Rechts / Aktion',
  icon: 'Symbol / Glyph',
  items: 'Einträge (Komma)',
  spacing: 'Abstand (dp)',
  padding: 'Innenabstand (dp)',
  fontSize: 'Schrift (sp)',
  bold: 'Fett',
  align: 'Ausrichtung',
  bg: 'Hintergrund',
  fg: 'Vordergrund',
  radius: 'Rundung (dp)',
  placeholder: 'Platzhalter',
  checked: 'Aktiv',
  value: 'Wert',
};

const QUICK_ICONS = ['←', '☰', '+', '★', '♥', '✓', '✕', '⚙', '⋮', '›'];

const NAV_ACTIONS: Record<ConnAction, string> = {
  navigate: 'Navigiere zu Screen',
  popBackStack: 'Zurück (popBackStack)',
  navigateAndClear: 'Navigieren & Stack leeren',
  toggle: 'Sichtbarkeit umschalten',
  show: 'Einblenden',
  hide: 'Ausblenden',
  setText: 'Text setzen',
};

const SCALE_MODES: Array<{ value: ScaleMode; label: string }> = [
  { value: 'inherit', label: 'Projektstandard' },
  { value: 'fixed', label: 'Feste dp' },
  { value: 'proportional', label: 'Proportional (Breite)' },
  { value: 'percent', label: 'Prozent (Screen)' },
];

const DEVICE_PRESETS: Array<{ label: string; w: number; h: number }> = [
  { label: 'Kompakt · 360×640', w: 360, h: 640 },
  { label: 'Standard · 360×720', w: 360, h: 720 },
  { label: 'Pixel · 412×915', w: 412, h: 915 },
  { label: 'Tablet · 600×960', w: 600, h: 960 },
];

interface InspectorPanelProps {
  doc: DocumentController;
  page: 'props' | 'motion' | 'logic' | 'project';
  onPageChange: (page: 'props' | 'motion' | 'logic' | 'project') => void;
  onOpenPlugins: () => void;
  onOpenTheme: () => void;
  onOpenTimeline: () => void;
  /** In-app text prompt (window.prompt is suppressed in sandboxed iframes). */
  promptText: (options: {
    title: string;
    message?: string;
    label?: string;
    defaultValue?: string;
  }) => Promise<string | null>;
}

const inputCls =
  'w-full bg-[#0b0e15] border border-[#242b3d] focus:border-[#7c5cff] rounded-md px-2 py-1 text-xs text-[#e6e9f2] outline-none';

const SectionBox: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="border border-[#202636] rounded-lg p-3 space-y-2.5 bg-[#111520]">
    <h3 className="text-[11px] font-semibold text-[#8e96aa] tracking-wide">{title}</h3>
    {children}
  </section>
);

const FormRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="grid grid-cols-[84px_1fr] items-center gap-2">
    <label className="text-[11px] text-[#9aa3b8] truncate">{label}</label>
    <div className="min-w-0">{children}</div>
  </div>
);

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  doc,
  page,
  onPageChange,
  onOpenPlugins,
  onOpenTheme,
  onOpenTimeline,
  promptText,
}) => {
  const [newBlockType, setNewBlockType] = useState<string>('mutate_state');
  const [showStateModal, setShowStateModal] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const imageInputRef = useRef<HTMLInputElement>(null);
  const themeSwatches = useMemo(() => getThemeSwatches(doc.project.theme), [doc.project.theme]);

  const selectedElements = doc.activeScreen.elements.filter((e) => doc.selection.includes(e.id));
  const el: Element | null = selectedElements.length === 1 ? selectedElements[0] : null;
  const wd = el ? getWidgetDef(el.type) : null;

  const pluginBlocks = useMemo(
    () => getEnabledPluginBlocks(doc.project.plugins),
    [doc.project.plugins],
  );
  const pluginBlockMap = useMemo(
    () => Object.fromEntries(pluginBlocks.map((b) => [b.type, b])),
    [pluginBlocks],
  );

  // Sync external URL draft when selecting a different image element
  useEffect(() => {
    if (el?.type === 'image') {
      setUrlDraft(isExternalHttpUrl(el.props.src) ? el.props.src : '');
    } else {
      setUrlDraft('');
    }
  }, [el?.id, el?.type, el?.props.src]);

  const containerChildCount = useMemo(() => {
    if (!el || !isStackContainer(el.type)) return 0;
    const membership = buildContainerMembership(doc.activeScreen);
    return membership.get(el.id)?.length ?? 0;
  }, [el, doc.activeScreen]);

  const handleAddBlock = (element: Element) => {
    if (newBlockType === 'custom') {
      doc.addBlock(element.id, createBlock('custom', { kind: 'custom', slot: 'event' }));
      return;
    }
    const pluginSpec = pluginBlockMap[newBlockType];
    if (pluginSpec) {
      doc.addBlock(
        element.id,
        createBlock(pluginSpec.type, {
          kind: 'prefab',
          slot: pluginSpec.slot ?? 'event',
          comment: pluginSpec.label,
        }),
      );
      return;
    }
    const def = BLOCK_MAP[newBlockType];
    if (!def) return;
    const params: Record<string, string> = { ...def.defaults };
    if (newBlockType === 'navigate' || newBlockType === 'navigateAndClear') {
      const other =
        doc.project.screens.find((s) => s.id !== doc.activeScreenId) ?? doc.project.screens[0];
      params.targetScreen = other.id;
    } else if (['toggle', 'show', 'hide', 'setText'].includes(newBlockType)) {
      const target = doc.activeScreen.elements.find((e) => e.id !== element.id);
      params.targetEl = target?.id ?? '';
    } else if (newBlockType === 'validate_input') {
      const tf =
        doc.activeScreen.elements.find((e) => e.type === 'textfield') ??
        doc.activeScreen.elements.find((e) => e.id !== element.id);
      params.targetEl = tf?.id ?? '';
    } else if (
      (newBlockType === 'set_state' || newBlockType === 'mutate_state') &&
      doc.project.sharedState.length > 0
    ) {
      params.name = doc.project.sharedState[0].name;
    } else if (newBlockType === 'http_get' && doc.project.sharedState.length > 0) {
      params.targetState = doc.project.sharedState[0].name;
    }
    doc.addBlock(element.id, createBlock(newBlockType, { kind: 'prefab', params }));
  };

  const handleImageFile = (e: React.ChangeEvent<HTMLInputElement>, elementId: string) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        void doc.uploadMedia(elementId, reader.result, file.name);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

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

  const renderPropEditor = (element: Element, key: string) => {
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

  const renderElementProperties = (element: Element) => {
    const def = getWidgetDef(element.type);
    const isContainer = isStackContainer(element.type);
    // Only state variables whose type the widget can actually write are offered. A text field bound
    // to a Boolean is an export-gate error, so it must not be selectable in the first place.
    const allowedTypes = compatibleStateTypes(element.type);
    const bindableVars = doc.project.sharedState.filter((sv) => allowedTypes.includes(sv.type));
    const bindWarning = resolveBinding(element, doc.project).problems[0] ?? '';
    const componentInstanceCount = componentInstances(
      doc.project,
      String(element.props.componentId ?? ''),
    ).length;
    const hasExternalUrl = element.type === 'image' && isExternalHttpUrl(element.props.src);
    const hasIdbMedia = element.type === 'image' && isIdbMediaRef(element.props.src);
    const coilEnabled = isPluginEnabled(doc.project.plugins, 'coil');

    return (
      <>
        <SectionBox title={def.label}>
          <FormRow label="Name">
            <input
              type="text"
              value={element.name}
              onChange={(e) => doc.setField(element.id, 'name', e.target.value)}
              className={inputCls}
            />
          </FormRow>
          <div className="grid grid-cols-2 gap-2">
            {(['x', 'y', 'w', 'h'] as const).map((k) => (
              <div key={k} className="flex items-center gap-1.5">
                <span className="text-[11px] text-[#8b92a6] w-5 uppercase">{k}</span>
                <input
                  type="number"
                  value={Math.round(element[k])}
                  onChange={(e) => doc.setField(element.id, k, Number(e.target.value) || 0)}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
            ))}
          </div>
          <FormRow label="Skalierung">
            <select
              value={element.scaleMode}
              onChange={(e) => doc.setField(element.id, 'scaleMode', e.target.value as ScaleMode)}
              className={inputCls}
            >
              {SCALE_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </FormRow>
        </SectionBox>

        {isContainer && (
          <SectionBox title={`Layout-Container · ${element.type === 'column' ? 'Column' : 'Row'}`}>
            <div className="text-[11px] text-[#8b92a6] leading-relaxed">
              Enthaltene Elemente: <span className="text-white font-mono tabular-nums">{containerChildCount}</span>. Alle Elemente, deren Mittelpunkt innerhalb dieses Rahmens liegt, werden im Kotlin-Export sauber in einen Compose-Stack gruppiert.
            </div>
            <button
              type="button"
              disabled={containerChildCount === 0}
              onClick={() => doc.arrangeContainerChildren(element.id)}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] disabled:opacity-40 rounded-md text-xs text-[#d7dae3]"
            >
              <LayoutList className="w-3.5 h-3.5 text-[#c4b5fd]" />
              Elemente im Container anordnen
            </button>
          </SectionBox>
        )}

        {element.type === 'lazy-list' && (
          <SectionBox title="Liste · Wiederholung">
            {(() => {
              const stateName = String(element.props.bind ?? '').replace(/^appState\./, '');
              const stateVar = doc.project.sharedState.find((sv) => sv.name === stateName);
              const listVar = stateVar && isListType(stateVar.type) ? stateVar : undefined;
              return (
                <div className="space-y-2">
                  <FormRow label="Datenquelle">
                    <select
                      value={listVar ? listVar.name : ''}
                      onChange={(e) =>
                        doc.setProp(element.id, 'bind', e.target.value ? `appState.${e.target.value}` : '')
                      }
                      className={inputCls}
                    >
                      <option value="">— keine (statische Vorschau) —</option>
                      {doc.project.sharedState
                        .filter((sv) => isListType(sv.type))
                        .map((sv) => (
                          <option key={sv.id} value={sv.name}>
                            {sv.name} · {sv.type}
                          </option>
                        ))}
                    </select>
                  </FormRow>
                  {!listVar && (
                    <div className="text-[11px] text-[#8b92a6] leading-snug">
                      Ohne Liste wird die Zeile einmal statisch gerendert — kein Fehler, aber deine
                      Daten erscheinen nicht. Lege im State-Panel eine Liste an, um sie hier zu wählen.
                    </div>
                  )}
                  {listVar?.type === 'List<Record>' && (
                    <FormRow label="Zeilen-Vorlage">
                      <select
                        value={String(element.props.itemComponentId ?? '')}
                        onChange={(e) => doc.setProp(element.id, 'itemComponentId', e.target.value)}
                        className={inputCls}
                      >
                        <option value="">— einfache Text-Zeile —</option>
                        {doc.project.components.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </FormRow>
                  )}
                  {listVar?.type === 'List<Record>' && String(element.props.itemComponentId ?? '') && (
                    <div className="text-[11px] text-[#8b92a6] leading-snug">
                      Jede Zeile wird zu einer Instanz der Vorlage; das erste überschreibbare Feld
                      erhält den Titel des Datensatzes.
                    </div>
                  )}
                  {listVar?.type === 'List<Record>' && !String(element.props.itemComponentId ?? '') && (
                    <div className="text-[11px] text-[#8b92a6] leading-snug">
                      Zeilenfelder: Titel, Untertitel und Wert erscheinen, wenn sie oben gesetzt sind.
                    </div>
                  )}
                </div>
              );
            })()}
          </SectionBox>
        )}

        {element.type === 'component' && (
          <SectionBox title="Komponente">
            {(() => {
              const def = findComponent(doc.project, String(element.props.componentId ?? ''));
              if (!def) {
                return (
                  <div className="text-[11px] text-[#ffb4b4] leading-snug">
                    Die Vorlage dieser Instanz existiert nicht mehr. Wähle eine andere Komponente
                    oder lösche das Element.
                  </div>
                );
              }
              return (
                <div className="space-y-2">
                  <FormRow label="Vorlage">
                    <select
                      value={def.id}
                      onChange={(e) => doc.setProp(element.id, 'componentId', e.target.value)}
                      className={inputCls}
                    >
                      {doc.project.components.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </FormRow>
                  <FormRow label="Name der Vorlage">
                    <input
                      type="text"
                      value={def.name}
                      onChange={(e) => doc.renameComponent(def.id, e.target.value)}
                      className={inputCls}
                    />
                  </FormRow>
                  {def.overridable.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10px] uppercase tracking-wide text-[#7c8499]">
                        Überschreibungen dieser Instanz
                      </div>
                      {def.overridable.map((targetId) => {
                        const targetEl = def.elements.find((e) => e.id === targetId);
                        if (!targetEl) return null;
                        return (
                          <FormRow key={targetId} label={targetEl.name}>
                            <input
                              type="text"
                              value={String(element.props[`prop_${targetId}`] ?? '')}
                              placeholder={String(targetEl.props.text ?? '')}
                              onChange={(e) =>
                                doc.setProp(element.id, `prop_${targetId}`, e.target.value)
                              }
                              className={inputCls}
                            />
                          </FormRow>
                        );
                      })}
                    </div>
                  )}
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => doc.deleteComponent(def.id)}
                      className="flex-1 py-1.5 px-2 bg-[#2a1a1a] border border-[#5a2a2a] hover:border-[#ff6b6b] rounded-md text-[11px] text-[#ffb4b4]"
                    >
                      Vorlage löschen
                    </button>
                  </div>
                  <div className="text-[10px] text-[#7c8499] leading-snug">
                    {componentInstanceCount} Instanz(en) verwenden diese Vorlage.
                  </div>
                </div>
              );
            })()}
          </SectionBox>
        )}

        <SectionBox title="Aussehen & Sichtbarkeit">
          {def.fields.map((fieldKey) => (
            <FormRow key={fieldKey} label={FIELD_LABELS[fieldKey] ?? fieldKey}>
              {renderPropEditor(element, fieldKey)}
            </FormRow>
          ))}
          <FormRow label="Versteckt">
            <label className="flex items-center gap-2 text-xs text-[#d7dae3] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(element.props.hidden)}
                onChange={(e) => doc.setProp(element.id, 'hidden', e.target.checked)}
                className="accent-[#8b5cf6]"
              />
              <span>Initial versteckt</span>
            </label>
          </FormRow>
          {isBindable(element.type) && (
            <FormRow label="Bindung">
              <div className="space-y-1">
                <select
                  value={element.props.bind ?? ''}
                  onChange={(e) => doc.setProp(element.id, 'bind', e.target.value)}
                  className={inputCls}
                >
                  <option value="">Keine — lokaler Zustand</option>
                  {bindableVars.map((sv) => (
                    <option key={sv.id} value={`appState.${sv.name}`}>
                      appState.{sv.name} ({sv.type})
                    </option>
                  ))}
                </select>
                {bindWarning && (
                  <div className="text-[10px] text-[#ffb4b4] leading-snug">{bindWarning}</div>
                )}
                {!element.props.bind && (
                  <label className="flex items-center gap-2 text-[11px] text-[#b6bccd] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={element.props.bindSaveable !== false}
                      onChange={(e) => doc.setProp(element.id, 'bindSaveable', e.target.checked)}
                      className="accent-[#8b5cf6]"
                    />
                    <span>Lokalen Wert bei Rotation/Navigation behalten</span>
                  </label>
                )}
              </div>
            </FormRow>
          )}
          <FormRow label="Sichtbar wenn">
            <div className="space-y-1">
              <input
                type="text"
                list="visibility-state-suggestions"
                value={element.visibleWhen ?? ''}
                placeholder='z. B. status == "aktiv"'
                onChange={(e) => doc.setField(element.id, 'visibleWhen', e.target.value)}
                className={`${inputCls} font-mono`}
              />
              <datalist id="visibility-state-suggestions">
                {doc.project.sharedState.map((sv) => (
                  <option
                    key={sv.id}
                    value={sv.type === 'Boolean' ? sv.name : `${sv.name} == ${sv.initial}`}
                  />
                ))}
              </datalist>
            </div>
          </FormRow>
          <div className="text-[10px] text-[#7c8499] leading-snug">
            Wird live in der Vorschau ausgewertet und als <code className="font-mono text-[#b5a3ff]">if (...)</code> in Compose exportiert. Textfelder unterstützen <code className="font-mono text-[#b5a3ff]">{'${appState.name}'}</code>.
          </div>
        </SectionBox>

        <SectionBox title="Effekte & Verlauf">
          <FormRow label="Verlauf bis">
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={
                  element.props.bgEnd && /^#[0-9a-fA-F]{6}$/.test(element.props.bgEnd)
                    ? element.props.bgEnd
                    : doc.project.theme.secondary
                }
                onChange={(e) => doc.setProp(element.id, 'bgEnd', e.target.value.toUpperCase())}
                className="w-6 h-6 rounded bg-transparent border border-[#242b3d] cursor-pointer shrink-0"
              />
              <input
                type="text"
                value={element.props.bgEnd ?? ''}
                placeholder="Kein Verlauf"
                onChange={(e) => doc.setProp(element.id, 'bgEnd', e.target.value)}
                className={`${inputCls} font-mono`}
              />
              {element.props.bgEnd && (
                <button
                  type="button"
                  title="Verlauf entfernen"
                  onClick={() => doc.setProp(element.id, 'bgEnd', '')}
                  className="p-1 text-[#8e96aa] hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </FormRow>
          {element.props.bgEnd && (
            <FormRow label="Winkel (°)">
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={15}
                  value={Number(element.props.gradientAngle ?? 135)}
                  onChange={(e) => doc.setProp(element.id, 'gradientAngle', Number(e.target.value))}
                  className="flex-1 accent-[#7c5cff]"
                />
                <span className="text-[11px] font-mono tabular-nums text-[#8e96aa] w-8 text-right">
                  {Number(element.props.gradientAngle ?? 135)}°
                </span>
              </div>
            </FormRow>
          )}
          <FormRow label="Schatten (dp)">
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={24}
                value={Number(element.props.elevation ?? 0)}
                onChange={(e) => doc.setProp(element.id, 'elevation', Number(e.target.value))}
                className="flex-1 accent-[#7c5cff]"
              />
              <span className="text-[11px] font-mono tabular-nums text-[#8e96aa] w-7 text-right">
                {Number(element.props.elevation ?? 0)}
              </span>
            </div>
          </FormRow>
          <FormRow label="Rahmen">
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                max={8}
                value={Number(element.props.borderWidth ?? 0)}
                onChange={(e) =>
                  doc.setProp(
                    element.id,
                    'borderWidth',
                    Math.max(0, Math.min(8, Number(e.target.value) || 0)),
                  )
                }
                className={`${inputCls} w-14 font-mono tabular-nums`}
              />
              <input
                type="color"
                value={
                  element.props.borderColor && /^#[0-9a-fA-F]{6}$/.test(element.props.borderColor)
                    ? element.props.borderColor
                    : doc.project.theme.outline
                }
                onChange={(e) => doc.setProp(element.id, 'borderColor', e.target.value.toUpperCase())}
                className="w-6 h-6 rounded bg-transparent border border-[#242b3d] cursor-pointer shrink-0"
              />
              <input
                type="text"
                value={element.props.borderColor ?? doc.project.theme.outline}
                onChange={(e) => doc.setProp(element.id, 'borderColor', e.target.value)}
                className={`${inputCls} font-mono flex-1`}
              />
            </div>
          </FormRow>
          <FormRow label="Deckkraft">
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={5}
                max={100}
                value={Number(element.props.opacity ?? 100)}
                onChange={(e) => doc.setProp(element.id, 'opacity', Number(e.target.value))}
                className="flex-1 accent-[#7c5cff]"
              />
              <span className="text-[11px] font-mono tabular-nums text-[#8e96aa] w-9 text-right">
                {Number(element.props.opacity ?? 100)}%
              </span>
            </div>
          </FormRow>
          <FormRow label="Drehung">
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={-180}
                max={180}
                value={Number(element.props.rotation ?? 0)}
                onChange={(e) => doc.setProp(element.id, 'rotation', Number(e.target.value))}
                className="flex-1 accent-[#7c5cff]"
              />
              <span className="text-[11px] font-mono tabular-nums text-[#8e96aa] w-9 text-right">
                {Number(element.props.rotation ?? 0)}°
              </span>
            </div>
          </FormRow>
        </SectionBox>

        {element.type === 'image' && (
          <SectionBox title="Bild / Medium (IndexedDB & URL)">
            <div className="text-[11px] text-[#8b92a6] truncate">
              {hasIdbMedia
                ? `IndexedDB · ${element.props.srcName || element.props.src}`
                : hasExternalUrl
                  ? `Externe URL · ${element.props.src}`
                  : element.props.srcName || 'Kein Bild – Platzhalter aktiv'}
            </div>
            <input
              ref={imageInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => handleImageFile(e, element.id)}
            />
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] rounded-md text-xs text-[#d7dae3]"
              >
                <Upload className="w-3.5 h-3.5" />
                Datei wählen …
              </button>
              {element.props.src && (
                <button
                  type="button"
                  onClick={() => doc.clearMedia(element.id)}
                  className="py-1.5 px-2.5 bg-[#1c2030] border border-[#2a3042] hover:border-rose-500/70 rounded-md text-xs text-rose-300"
                >
                  Entfernen
                </button>
              )}
            </div>

            <div className="space-y-1.5 pt-1 border-t border-[#1d212c]">
              <label className="text-[11px] text-[#9aa3b8] flex items-center gap-1">
                <Link2 className="w-3 h-3" />
                Externe Bild-URL (https://…)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="url"
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') doc.setMediaUrl(element.id, urlDraft);
                  }}
                  placeholder="https://example.com/bild.jpg"
                  className={`${inputCls} flex-1 font-mono`}
                />
                <button
                  type="button"
                  onClick={() => doc.setMediaUrl(element.id, urlDraft)}
                  className="px-2.5 py-1 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] rounded-md text-xs text-[#d7dae3] shrink-0"
                >
                  Setzen
                </button>
              </div>
            </div>

            {hasExternalUrl && !coilEnabled && (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-md p-2 space-y-1.5 text-[11px] text-amber-200">
                <div>
                  Für <code className="font-mono">AsyncImage</code> im Android-Export wird das{' '}
                  <span className="font-semibold">Coil Compose</span>-Plugin benötigt.
                </div>
                <button
                  type="button"
                  onClick={() => doc.togglePlugin('coil')}
                  className="px-2.5 py-1 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 rounded text-[11px] font-medium text-amber-100"
                >
                  Coil Compose aktivieren
                </button>
              </div>
            )}

            <div className="text-[11px] text-[#717990] leading-snug">
              Lokale Uploads liegen schlank in IndexedDB (<code className="font-mono">idb://</code>) und blähen <code className="font-mono">.composeforge.json</code> nicht auf.
            </div>
          </SectionBox>
        )}

        <SectionBox title="Ausrichten & Ebene">
          <div className="grid grid-cols-6 gap-1">
            {(
              [
                ['left', 'Links ausrichten', AlignStartVertical],
                ['center', 'Horizontal zentrieren', AlignCenterVertical],
                ['right', 'Rechts ausrichten', AlignEndVertical],
                ['top', 'Oben ausrichten', AlignStartHorizontal],
                ['middle', 'Vertikal zentrieren', AlignCenterHorizontal],
                ['bottom', 'Unten ausrichten', AlignEndHorizontal],
              ] as const
            ).map(([kind, title, Icon]) => (
              <button
                key={kind}
                type="button"
                title={title}
                onClick={() => doc.alignSelected(kind)}
                className="flex items-center justify-center py-1.5 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] rounded-md text-[#d7dae3]"
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => doc.reorderElement(element.id, 'front')}
              className="py-1.5 px-2 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] rounded-md text-[11px] text-[#d7dae3]"
            >
              Ganz vorne
            </button>
            <button
              type="button"
              onClick={() => doc.reorderElement(element.id, 'back')}
              className="py-1.5 px-2 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] rounded-md text-[11px] text-[#d7dae3]"
            >
              Ganz hinten
            </button>
          </div>
        </SectionBox>
      </>
    );
  };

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

  const renderBlockCard = (element: Element, block: Block) => {
    const def = BLOCK_MAP[block.type];
    const pluginSpec = pluginBlockMap[block.type];
    const title = def
      ? def.label
      : pluginSpec
        ? `Plugin: ${pluginSpec.label}`
        : block.kind === 'custom'
          ? 'Custom-Baustein'
          : block.type;
    const ownState =
      element.type === 'textfield'
        ? `input_${element.id}`
        : element.type === 'switch' || element.type === 'checkbox' || element.type === 'chip'
          ? `checked_${element.id}`
          : element.type === 'slider'
            ? `value_${element.id}`
            : element.type === 'bottombar' || element.type === 'radiogroup'
              ? `selected_${element.id}`
              : null;

    return (
      <div
        key={block.id}
        className="border border-[#262b39] rounded-md p-2.5 bg-[#0f1219] space-y-2"
      >
        <div className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={block.enabled}
            onChange={(e) => doc.updateBlock(element.id, block.id, { enabled: e.target.checked })}
            title="Baustein aktivieren/deaktivieren"
            className="accent-[#8b5cf6]"
          />
          <span className="text-xs font-semibold text-[#d7dae3] truncate flex-1">
            {title}
            {block.auto && <span className="text-[#717990] font-normal"> · auto</span>}
          </span>
          <button
            type="button"
            onClick={() => doc.moveBlock(element.id, block.id, -1)}
            className="p-1 text-[#8b92a6] hover:text-white rounded hover:bg-[#1c2030]"
            title="Nach oben"
          >
            <ArrowUp className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => doc.moveBlock(element.id, block.id, 1)}
            className="p-1 text-[#8b92a6] hover:text-white rounded hover:bg-[#1c2030]"
            title="Nach unten"
          >
            <ArrowDown className="w-3 h-3" />
          </button>
          {!block.auto && (
            <button
              type="button"
              onClick={() => doc.removeBlock(element.id, block.id)}
              className="p-1 text-[#8b92a6] hover:text-rose-400 rounded hover:bg-[#1c2030]"
              title="Entfernen"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <input
          type="text"
          value={block.comment}
          placeholder="Kommentar über dem Code (leer = automatisch)"
          onChange={(e) => doc.updateBlock(element.id, block.id, { comment: e.target.value })}
          className={inputCls}
        />

        {block.kind === 'custom' ? (
          <div className="space-y-2 pt-1">
            <div className="text-[10px] text-[#717990] leading-snug">
              {ownState ? `Objekt-State: ${ownState} · ` : ''}
              AppState:{' '}
              {doc.project.sharedState.length > 0
                ? doc.project.sharedState.map((s) => `appState.${s.name}`).join(', ')
                : 'keine'}
            </div>
            <select
              value={block.slot}
              onChange={(e) =>
                doc.updateBlock(element.id, block.id, { slot: e.target.value as 'event' | 'ui' })
              }
              className={inputCls}
            >
              <option value="event">Code im Event-Callback</option>
              <option value="ui">Code im UI (Composable)</option>
            </select>
            <textarea
              rows={3}
              value={block.code}
              placeholder="Kotlin-Code dieses Bausteins …"
              onChange={(e) => doc.updateBlock(element.id, block.id, { code: e.target.value })}
              className={`${inputCls} font-mono text-[11px] resize-y`}
            />
            <textarea
              rows={2}
              value={block.imports.join('\n')}
              placeholder="Imports (einer pro Zeile)"
              onChange={(e) =>
                doc.updateBlock(element.id, block.id, {
                  imports: e.target.value.split(/\r?\n/),
                })
              }
              className={`${inputCls} font-mono text-[11px] resize-y`}
            />
            <textarea
              rows={2}
              value={block.locals.join('\n')}
              placeholder="Lokale Variablen: name = ausdruck"
              onChange={(e) =>
                doc.updateBlock(element.id, block.id, {
                  locals: e.target.value.split(/\r?\n/),
                })
              }
              className={`${inputCls} font-mono text-[11px] resize-y`}
            />
            <textarea
              rows={2}
              value={block.state.join('\n')}
              placeholder="Screen-States: name = startwert"
              onChange={(e) =>
                doc.updateBlock(element.id, block.id, {
                  state: e.target.value.split(/\r?\n/),
                })
              }
              className={`${inputCls} font-mono text-[11px] resize-y`}
            />
          </div>
        ) : pluginSpec ? (
          <div className="space-y-1 text-[11px] text-[#8b92a6]">
            <div>{pluginSpec.description}</div>
            <pre className="bg-[#0b0d12] border border-[#1d212c] rounded p-1.5 font-mono text-[10px] text-[#c4b5fd] overflow-x-auto">
              {pluginSpec.code}
            </pre>
          </div>
        ) : block.auto ? (
          <div className="text-[11px] text-[#717990]">
            {block.params.connectionId
              ? 'Automatisch aus Verbindung erzeugt. Ziel unter „Verbindungen“ anpassen.'
              : block.type === 'widget'
                ? 'Compose-Darstellung des Widgets.'
                : 'Automatisch aus der Action-ID erzeugt.'}
          </div>
        ) : (
          <div className="space-y-1.5 pt-0.5">
            {block.type === 'dispatch' && (
              <>
                <FormRow label="Action-ID">
                  <input
                    type="text"
                    value={block.params.actionId ?? ''}
                    placeholder="leer = Widget Action-ID"
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, actionId: e.target.value },
                      })
                    }
                    className={inputCls}
                  />
                </FormRow>
                <FormRow label="Payload">
                  <input
                    type="text"
                    value={block.params.payload ?? ''}
                    placeholder="optional, z. B. it"
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, payload: e.target.value },
                      })
                    }
                    className={inputCls}
                  />
                </FormRow>
              </>
            )}
            {(block.type === 'navigate' || block.type === 'navigateAndClear') && (
              <FormRow label="Ziel-Screen">
                <select
                  value={block.params.targetScreen ?? ''}
                  onChange={(e) =>
                    doc.updateBlock(element.id, block.id, {
                      params: { ...block.params, targetScreen: e.target.value },
                    })
                  }
                  className={inputCls}
                >
                  {doc.project.screens.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </FormRow>
            )}
            {block.type === 'popBackStack' && (
              <div className="text-[11px] text-[#717990]">
                Kehrt zum vorherigen Screen zurück (
                <code className="font-mono text-[#c4b5fd]">onNavigateBack()</code>).
              </div>
            )}
            {['toggle', 'show', 'hide', 'setText'].includes(block.type) && (
              <>
                <FormRow label="Ziel-Element">
                  <select
                    value={block.params.targetEl ?? ''}
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, targetEl: e.target.value },
                      })
                    }
                    className={inputCls}
                  >
                    {doc.activeScreen.elements
                      .filter((t) => t.id !== element.id)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                </FormRow>
                {block.type === 'setText' && (
                  <FormRow label="Neuer Text">
                    <input
                      type="text"
                      value={block.params.text ?? ''}
                      onChange={(e) =>
                        doc.updateBlock(element.id, block.id, {
                          params: { ...block.params, text: e.target.value },
                        })
                      }
                      className={inputCls}
                    />
                  </FormRow>
                )}
              </>
            )}
            {block.type === 'set_state' && (
              <>
                <FormRow label="State">
                  <input
                    type="text"
                    list="shared-state-names"
                    value={block.params.name ?? ''}
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, name: e.target.value },
                      })
                    }
                    className={inputCls}
                  />
                  <datalist id="shared-state-names">
                    {doc.project.sharedState.map((sv) => (
                      <option key={sv.id} value={sv.name} />
                    ))}
                  </datalist>
                </FormRow>
                <FormRow label="Wert">
                  <input
                    type="text"
                    value={block.params.value ?? ''}
                    placeholder='z. B. "Hallo", true, count + 1'
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, value: e.target.value },
                      })
                    }
                    className={`${inputCls} font-mono`}
                  />
                </FormRow>
              </>
            )}
            {block.type === 'mutate_state' && (
              <>
                <FormRow label="State">
                  <input
                    type="text"
                    list="shared-state-names"
                    value={block.params.name ?? ''}
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, name: e.target.value },
                      })
                    }
                    className={inputCls}
                  />
                </FormRow>
                <FormRow label="Operation">
                  <select
                    value={block.params.op ?? 'increment'}
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, op: e.target.value },
                      })
                    }
                    className={inputCls}
                  >
                    <option value="increment">Erhöhen (+ Betrag)</option>
                    <option value="decrement">Verringern (− Betrag)</option>
                    <option value="toggle">Boolean umschalten (!)</option>
                    <option value="clear">Leeren / Zurücksetzen (0 / "")</option>
                  </select>
                </FormRow>
                {(block.params.op ?? 'increment') !== 'toggle' &&
                  (block.params.op ?? 'increment') !== 'clear' && (
                    <FormRow label="Betrag">
                      <input
                        type="text"
                        value={block.params.amount ?? '1'}
                        onChange={(e) =>
                          doc.updateBlock(element.id, block.id, {
                            params: { ...block.params, amount: e.target.value },
                          })
                        }
                        className={`${inputCls} font-mono`}
                      />
                    </FormRow>
                  )}
              </>
            )}
            {block.type === 'show_dialog' && (
              <>
                <FormRow label="Titel">
                  <input
                    type="text"
                    value={block.params.title ?? ''}
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, title: e.target.value },
                      })
                    }
                    className={inputCls}
                  />
                </FormRow>
                <FormRow label="Nachricht">
                  <input
                    type="text"
                    value={block.params.message ?? ''}
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, message: e.target.value },
                      })
                    }
                    className={inputCls}
                  />
                </FormRow>
                <FormRow label="Bestätigen">
                  <input
                    type="text"
                    value={block.params.confirmLabel ?? 'OK'}
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, confirmLabel: e.target.value },
                      })
                    }
                    className={inputCls}
                  />
                </FormRow>
                <FormRow label="Abbrechen">
                  <input
                    type="text"
                    value={block.params.cancelLabel ?? 'Abbrechen'}
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, cancelLabel: e.target.value },
                      })
                    }
                    className={inputCls}
                  />
                </FormRow>
              </>
            )}
            {block.type === 'show_snackbar' && (
              <FormRow label="Meldung">
                <input
                  type="text"
                  value={block.params.message ?? ''}
                  onChange={(e) =>
                    doc.updateBlock(element.id, block.id, {
                      params: { ...block.params, message: e.target.value },
                    })
                  }
                  className={inputCls}
                />
              </FormRow>
            )}
            {block.type === 'validate_input' && (
              <>
                <FormRow label="Eingabefeld">
                  <select
                    value={block.params.targetEl ?? ''}
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, targetEl: e.target.value },
                      })
                    }
                    className={inputCls}
                  >
                    <option value="">Eingabefeld wählen …</option>
                    {doc.activeScreen.elements
                      .filter((t) => t.id !== element.id)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.type})
                        </option>
                      ))}
                  </select>
                </FormRow>
                <FormRow label="Regel">
                  <select
                    value={block.params.rule ?? 'required'}
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, rule: e.target.value },
                      })
                    }
                    className={inputCls}
                  >
                    <option value="required">Pflichtfeld (nicht leer)</option>
                    <option value="email">Gültige E-Mail-Adresse</option>
                    <option value="min6">Mindestens 6 Zeichen</option>
                    <option value="number">Gültige Zahl</option>
                  </select>
                </FormRow>
                <FormRow label="Fehlertext">
                  <input
                    type="text"
                    value={block.params.errorMessage ?? ''}
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, errorMessage: e.target.value },
                      })
                    }
                    className={inputCls}
                  />
                </FormRow>
              </>
            )}
            {block.type === 'http_get' && (
              <>
                <FormRow label="API-URL">
                  <input
                    type="url"
                    value={block.params.url ?? ''}
                    placeholder="https://api.example.com/status"
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, url: e.target.value },
                      })
                    }
                    className={`${inputCls} font-mono`}
                  />
                </FormRow>
                <FormRow label="Ziel-State">
                  <input
                    type="text"
                    list="shared-state-names"
                    value={block.params.targetState ?? ''}
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, targetState: e.target.value },
                      })
                    }
                    className={`${inputCls} font-mono`}
                  />
                </FormRow>
                <FormRow label="Fallback">
                  <input
                    type="text"
                    value={block.params.fallback ?? ''}
                    onChange={(e) =>
                      doc.updateBlock(element.id, block.id, {
                        params: { ...block.params, fallback: e.target.value },
                      })
                    }
                    className={inputCls}
                  />
                </FormRow>
              </>
            )}
            {(block.type === 'log' || block.type === 'toast') && (
              <FormRow label="Nachricht">
                <input
                  type="text"
                  value={block.params.message ?? ''}
                  onChange={(e) =>
                    doc.updateBlock(element.id, block.id, {
                      params: { ...block.params, message: e.target.value },
                    })
                  }
                  className={inputCls}
                />
              </FormRow>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderElementLogic = (element: Element) => {
    const def = getWidgetDef(element.type);
    const conns = doc.project.connections.filter((c) => c.from === element.id);
    const allElMap = Object.fromEntries(allElements(doc.project).map((e) => [e.id, e.name]));
    const screenMap = Object.fromEntries(doc.project.screens.map((s) => [s.id, s.name]));

    return (
      <>
        {def.event ? (
          <SectionBox title={`Logik-Schnittstelle · ${def.event}`}>
            <FormRow label="Action-ID">
              <input
                type="text"
                value={element.actionId}
                onChange={(e) =>
                  doc.setField(element.id, 'actionId', e.target.value.replace(/\s+/g, '_'))
                }
                placeholder="z. B. auth_login"
                className={`${inputCls} font-mono`}
              />
            </FormRow>
          </SectionBox>
        ) : (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5 text-[11px] text-amber-300 leading-relaxed">
            Dieses Element löst kein Ereignis aus. Es kann aber Ziel einer Verbindung sein oder UI-Bausteine tragen.
          </div>
        )}

        <SectionBox title="Lego-Bausteine">
          <div className="text-[11px] text-[#717990]">
            Reihenfolge = Code-Reihenfolge. Imports & States werden automatisch gesammelt.
          </div>
          <div className="space-y-2">
            {element.blocks.map((block) => renderBlockCard(element, block))}
          </div>
          <div className="flex gap-1.5 pt-1">
            <select
              value={newBlockType}
              onChange={(e) => setNewBlockType(e.target.value)}
              className={`${inputCls} flex-1`}
            >
              {BLOCK_DEFS.filter((b) => b.type !== 'widget').map((b) => (
                <option key={b.type} value={b.type}>
                  {b.category}: {b.label}
                </option>
              ))}
              {pluginBlocks.map((pb) => (
                <option key={pb.type} value={pb.type}>
                  Plugin: {pb.label}
                </option>
              ))}
              <option value="custom">Eigene Bausteine: Custom (Kotlin)</option>
            </select>
            <button
              type="button"
              onClick={() => handleAddBlock(element)}
              className="px-2.5 py-1 bg-[#7c3aed] hover:bg-[#8b5cf6] text-white rounded-md text-xs font-medium whitespace-nowrap shrink-0"
            >
              + Stein
            </button>
          </div>
        </SectionBox>

        <SectionBox title="Verbindungen">
          {conns.length === 0 ? (
            <div className="text-[11px] text-[#717990]">
              Noch keine Verbindungen von diesem Element.
            </div>
          ) : (
            <div className="space-y-2">
              {conns.map((c) => {
                const isNav = isNavAction(c.action);
                const targetName =
                  c.action === 'popBackStack'
                    ? 'Vorheriger Screen'
                    : isNav
                      ? screenMap[c.targetScreen || ''] ?? '?'
                      : allElMap[c.targetEl || ''] ?? '?';
                return (
                  <div
                    key={c.id}
                    className="bg-[#0f1219] border border-[#262b39] rounded-md p-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-[#d7dae3]">
                        {c.action === 'popBackStack'
                          ? NAV_ACTIONS.popBackStack
                          : `${NAV_ACTIONS[c.action]} → ${targetName}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => doc.removeConnection(c.id)}
                        className="text-[#8b92a6] hover:text-rose-400"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {isNav ? (
                      <div className="space-y-1.5">
                        <select
                          value={c.action}
                          onChange={(e) =>
                            doc.updateConnection(c.id, { action: e.target.value as ConnAction })
                          }
                          className={inputCls}
                        >
                          <option value="navigate">Navigieren (Standard)</option>
                          <option value="popBackStack">Zurück (popBackStack)</option>
                          <option value="navigateAndClear">
                            Navigieren & Stack leeren (popUpTo)
                          </option>
                        </select>
                        {c.action !== 'popBackStack' && (
                          <select
                            value={c.targetScreen ?? ''}
                            onChange={(e) =>
                              doc.updateConnection(c.id, { targetScreen: e.target.value })
                            }
                            className={inputCls}
                          >
                            {doc.project.screens.map((s) => (
                              <option key={s.id} value={s.id}>
                                Ziel: {s.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-1.5">
                        <select
                          value={c.action}
                          onChange={(e) =>
                            doc.updateConnection(c.id, { action: e.target.value as ConnAction })
                          }
                          className={inputCls}
                        >
                          <option value="toggle">Umschalten</option>
                          <option value="show">Einblenden</option>
                          <option value="hide">Ausblenden</option>
                          <option value="setText">Text setzen</option>
                        </select>
                        {c.action === 'setText' && (
                          <input
                            type="text"
                            value={c.param ?? ''}
                            placeholder="Neuer Text …"
                            onChange={(e) =>
                              doc.updateConnection(c.id, { param: e.target.value })
                            }
                            className={inputCls}
                          />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {def.event && (
            <div className="space-y-1.5 pt-1">
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    doc.addConnection(element.id, 'navigate', { targetScreen: e.target.value });
                  }
                }}
                className={inputCls}
              >
                <option value="">+ Navigation zu Screen …</option>
                {doc.project.screens
                  .filter((s) => s.id !== doc.activeScreenId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      → {s.name}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={() => doc.addConnection(element.id, 'popBackStack')}
                className="w-full py-1.5 px-2.5 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] rounded-md text-xs text-[#d7dae3] text-left transition-colors"
              >
                + Zurück-Aktion (popBackStack)
              </button>
              <div className="text-[11px] text-[#717990]">
                Tipp: Mit dem Verbinden-Werkzeug (C) auf ein anderes Element ziehen.
              </div>
            </div>
          )}
        </SectionBox>
      </>
    );
  };

  const renderElementMotion = (element: Element | null) => {
    if (!element) {
      return (
        <>
          {renderScreenBox()}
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

  return (
    <>
      <aside className="w-[316px] shrink-0 bg-[#111520] border-l border-[#202636] flex flex-col h-full">
        {/* Tabs */}
        <div className="grid grid-cols-4 border-b border-[#202636] bg-[#0f1219] p-1 gap-1 select-none">
          {(
            [
              ['props', 'Style'],
              ['motion', 'Motion'],
              ['logic', 'Logik'],
              ['project', 'Projekt'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => onPageChange(key)}
              className={`py-1.5 px-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                page === key
                  ? 'bg-[#7c5cff]/22 text-white'
                  : 'text-[#8e96aa] hover:text-white hover:bg-[#171c28]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {page === 'project' ? (
            <>
              {renderProjectBox()}
              {renderScreenBox()}
            </>
          ) : page === 'motion' ? (
            renderElementMotion(el)
          ) : page === 'logic' ? (
            el ? (
              renderElementLogic(el)
            ) : (
              renderRegistryOverview()
            )
          ) : el && wd ? (
            renderElementProperties(el)
          ) : (
            <>
              {selectedElements.length > 1 && (
                <SectionBox title={`${selectedElements.length} Elemente ausgewählt`}>
                  <button
                    type="button"
                    onClick={async () => {
                      const name = await promptText({
                        title: 'Als Komponente speichern',
                        message:
                          'Die Auswahl wird zur Vorlage. Änderungen an der Vorlage gelten für alle Instanzen.',
                        label: 'Name der Komponente',
                        defaultValue: `Komponente ${doc.project.components.length + 1}`,
                      });
                      if (name) doc.createComponentFromSelection(name);
                    }}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 bg-[#241c3a] border border-[#4c3d78] hover:border-[#8b5cf6] rounded-md text-xs text-[#e9e2ff]"
                  >
                    <Boxes className="w-3.5 h-3.5" />
                    Als Komponente speichern
                  </button>
                  <div className="grid grid-cols-6 gap-1">
                    {(
                      [
                        ['left', 'Links ausrichten', AlignStartVertical],
                        ['center', 'Horizontal zentrieren', AlignCenterVertical],
                        ['right', 'Rechts ausrichten', AlignEndVertical],
                        ['top', 'Oben ausrichten', AlignStartHorizontal],
                        ['middle', 'Vertikal zentrieren', AlignCenterHorizontal],
                        ['bottom', 'Unten ausrichten', AlignEndHorizontal],
                      ] as const
                    ).map(([kind, title, Icon]) => (
                      <button
                        key={kind}
                        type="button"
                        title={title}
                        onClick={() => doc.alignSelected(kind)}
                        className="flex items-center justify-center py-1.5 bg-[#171c28] border border-[#262e42] hover:border-[#7c5cff] rounded-md text-[#e6e9f2]"
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  </div>
                </SectionBox>
              )}
              {renderScreenBox()}
              <div className="bg-[#0e121b] border border-dashed border-[#2a3146] rounded-lg p-3 text-[11px] text-[#8e96aa] leading-relaxed">
                Wähle ein Element auf dem Canvas oder unter „Ebenen“ aus, um Style, Effekte, Motion-Presets und Lego-Bausteine zu bearbeiten.
              </div>
            </>
          )}
        </div>
      </aside>

      {showStateModal && (
        <SharedStatesModal doc={doc} onClose={() => setShowStateModal(false)} />
      )}
    </>
  );
};

const SharedStatesModal: React.FC<{ doc: DocumentController; onClose: () => void }> = ({
  doc,
  onClose,
}) => {
  const [rows, setRows] = useState<
    Array<{ id?: string; name: string; type: StateVarType; initial: string; persisted?: boolean }>
  >(() => doc.project.sharedState.map((s) => ({ ...s, persisted: Boolean(s.persisted) })));

  const handleSave = () => {
    doc.replaceSharedStates(rows);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="bg-[#111520] border border-[#262e42] rounded-xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 bg-[#0f1219] border-b border-[#202636]">
          <h2 className="text-sm font-semibold text-white">Gemeinsame Compose-States</h2>
          <button type="button" onClick={onClose} className="text-[#8e96aa] hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-xs text-[#8e96aa] leading-relaxed">
            Diese States werden zentral in <code className="font-mono text-[#b5a3ff]">AppState.kt</code> gehoistet und an alle Screens übergeben. Mit <strong className="text-[#e6e9f2]">Speichern</strong> (Persistent) werden Änderungen automatisch per <code className="font-mono text-[#b5a3ff]">SharedPreferences</code> (Android) bzw. <code className="font-mono text-[#b5a3ff]">localStorage</code> (Vorschau) dauerhaft gesichert.
          </p>

          <div className="space-y-2 max-h-72 overflow-y-auto">
            {rows.length === 0 ? (
              <div className="text-xs text-[#7c8499] py-4 text-center border border-dashed border-[#262e42] rounded-lg">
                Noch keine gemeinsamen States angelegt.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-[1fr_100px_1fr_82px_30px] gap-2 px-0.5 text-[10px] font-medium text-[#7c8499]">
                  <span>Name</span>
                  <span>Typ</span>
                  <span>Startwert</span>
                  <span className="text-center">Persistent</span>
                  <span />
                </div>
                {rows.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-[1fr_100px_1fr_82px_30px] gap-2 items-center"
                  >
                    <input
                      type="text"
                      value={row.name}
                      placeholder="name"
                      onChange={(e) =>
                        setRows((r) =>
                          r.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                        )
                      }
                      className={`${inputCls} font-mono`}
                    />
                    <select
                      value={row.type}
                      onChange={(e) =>
                        setRows((r) =>
                          r.map((item, i) =>
                            i === idx ? { ...item, type: e.target.value as StateVarType } : item,
                          ),
                        )
                      }
                      className={inputCls}
                    >
                      {STATE_VAR_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={row.initial}
                      placeholder='""'
                      onChange={(e) =>
                        setRows((r) =>
                          r.map((item, i) =>
                            i === idx ? { ...item, initial: e.target.value } : item,
                          ),
                        )
                      }
                      className={`${inputCls} font-mono`}
                    />
                    <label className="flex items-center justify-center gap-1 text-[11px] text-[#c3c8d6] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(row.persisted)}
                        onChange={(e) =>
                          setRows((r) =>
                            r.map((item, i) =>
                              i === idx ? { ...item, persisted: e.target.checked } : item,
                            ),
                          )
                        }
                        className="accent-[#7c5cff]"
                      />
                      <span>Save</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setRows((r) => r.filter((_, i) => i !== idx))}
                      className="p-1.5 text-[#8e96aa] hover:text-rose-400 rounded hover:bg-[#1a2030] flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() =>
              setRows((r) => [
                ...r,
                { name: `state${r.length + 1}`, type: 'String', initial: '""', persisted: false },
              ])
            }
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#171c28] border border-[#262e42] hover:border-[#7c5cff] rounded-md text-xs text-[#e6e9f2]"
          >
            <Plus className="w-3.5 h-3.5" />
            State hinzufügen
          </button>
        </div>

        <div className="flex justify-end gap-2 px-4 py-3 bg-[#0f1219] border-t border-[#202636]">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 bg-[#171c28] border border-[#262e42] hover:border-[#7c5cff] rounded-md text-xs text-[#e6e9f2]"
          >
            Abbrechen
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-1.5 bg-[#7c5cff] hover:bg-[#8d70ff] rounded-md text-xs font-semibold text-white"
          >
            Speichern
          </button>
        </div>
      </div>
    </div>
  );
};
