import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Plus,
  Trash2,
  X,
  Boxes,
} from 'lucide-react';
import { isExternalHttpUrl } from '../core/mediaStore';
import {
  buildContainerMembership,
  createBlock,
  isStackContainer,
  type ConnAction,
  type Element,
  type StateVarType,
  STATE_VAR_TYPES,
} from '../core/model';

import { getEnabledPluginBlocks } from '../core/plugins';
import { BLOCK_MAP, getWidgetDef } from '../core/registry';

import { getThemeSwatches } from '../core/theme';
import { DocumentController } from '../hooks/useDocument';
import {
  LogicOverview,
  ProjectSection,
  ScreenSection,
  SectionBox,
  inputCls,
} from './inspector/sections';
import { ElementLogic } from './inspector/ElementLogic';
import { ElementMotion } from './inspector/ElementMotion';
import { ElementProperties } from './inspector/ElementProperties';

const NAV_ACTIONS: Record<ConnAction, string> = {
  navigate: 'Navigiere zu Screen',
  popBackStack: 'Zurück (popBackStack)',
  navigateAndClear: 'Navigieren & Stack leeren',
  toggle: 'Sichtbarkeit umschalten',
  show: 'Einblenden',
  hide: 'Ausblenden',
  setText: 'Text setzen',
};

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

  const sectionProps = {
    doc,
    onPageChange,
    onOpenPlugins,
    onOpenTheme,
    setShowStateModal,
  };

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
              <ProjectSection {...sectionProps} />
              <ScreenSection {...sectionProps} />
            </>
          ) : page === 'motion' ? (
            <ElementMotion
              doc={doc}
              element={el}
              screenSection={<ScreenSection {...sectionProps} />}
              onPageChange={onPageChange}
              onOpenPlugins={onOpenPlugins}
              onOpenTheme={onOpenTheme}
              onOpenTimeline={onOpenTimeline}
            />
          ) : page === 'logic' ? (
            el ? (
              <ElementLogic
                doc={doc}
                element={el}
                onPageChange={onPageChange}
                onOpenPlugins={onOpenPlugins}
                onOpenTheme={onOpenTheme}
                onOpenTimeline={onOpenTimeline}
                newBlockType={newBlockType}
                setNewBlockType={setNewBlockType}
                onAddBlock={handleAddBlock}
              />
            ) : (
              <LogicOverview {...sectionProps} />
            )
          ) : el && wd ? (
            <ElementProperties
              doc={doc}
              element={el}
              themeSwatches={themeSwatches}
              onPageChange={onPageChange}
              onOpenPlugins={onOpenPlugins}
              onOpenTheme={onOpenTheme}
              onOpenTimeline={onOpenTimeline}
              imageInputRef={imageInputRef}
              urlDraft={urlDraft}
              setUrlDraft={setUrlDraft}
              handleImageFile={handleImageFile}
              setShowStateModal={setShowStateModal}
            />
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
              <ScreenSection {...sectionProps} />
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
