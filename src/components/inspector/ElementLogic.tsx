/**
 * The "Logik" tab for one element: its action id, its logic blocks, and its outgoing connections.
 *
 * Extracted from `InspectorPanel.tsx`; the body was already independent of the panel's own state.
 */
import React from 'react';
import { X } from 'lucide-react';
import {
  allElements,
  isNavAction,
  type ConnAction,
  type Element,
} from '../../core/model';
import { getEnabledPluginBlocks } from '../../core/plugins';
import { BLOCK_DEFS, getWidgetDef } from '../../core/registry';
import { FormRow, SectionBox, inputCls } from './sections';
import { BlockCard } from './blockCard';
import { NAV_ACTIONS, type RegionProps } from './shared';

export interface ElementLogicProps extends RegionProps {
  element: Element;
  newBlockType: string;
  setNewBlockType: (type: string) => void;
  onAddBlock: (element: Element) => void;
}

export const ElementLogic: React.FC<ElementLogicProps> = ({
  doc,
  element,
  onOpenTimeline,
  newBlockType,
  setNewBlockType,
  onAddBlock,
}) => {
  const def = getWidgetDef(element.type);
  // Derived here rather than passed through the panel: the plugin list is a fact about the project,
  // and the panel no longer needs to know that this region cares about it.
  const pluginBlocks = getEnabledPluginBlocks(doc.project.plugins);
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
          {(element.blocks ?? []).map((block) => (
              <BlockCard key={block.id} doc={doc} element={element} block={block} />
            ))}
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
            onClick={() => onAddBlock(element)}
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
