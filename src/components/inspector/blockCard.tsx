/**
 * The editor for a single logic block, inside the "Lego-Bausteine" list.
 *
 * Extracted from `InspectorPanel.tsx` unchanged. One `switch`-by-`block.type` over per-block
 * parameters — the companion to `core/blocks/catalog.ts`, and the reason a new block needs a row
 * here *and* a defaults entry there. Keeping them one file apart makes that pair obvious.
 */
import React from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { type Block, type Element } from '../../core/model';
import { getEnabledPluginBlocks } from '../../core/plugins';
import { BLOCK_MAP } from '../../core/registry';
import { DocumentController } from '../../hooks/useDocument';
import { FormRow, inputCls } from './sections';

export interface BlockCardProps {
  doc: DocumentController;
  element: Element;
  block: Block;
}

export const BlockCard: React.FC<BlockCardProps> = ({ doc, element, block }) => {
  const def = BLOCK_MAP[block.type];
  // A plugin may contribute block types the static catalog cannot know about.
  const pluginSpec = getEnabledPluginBlocks(doc.project.plugins).find((b) => b.type === block.type);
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
