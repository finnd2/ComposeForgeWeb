/**
 * The "Style" tab for one element: identity, layout, appearance, effects, image, alignment.
 *
 * Extracted verbatim from `InspectorPanel.tsx` (which was 2037 lines and over its 1500-line budget).
 * The body was already a self-contained function of `(element, doc, themeSwatches)`; it is now a
 * component with those as props instead of a closure, so it can be read, tested and memoised without
 * the panel's eighteen other responsibilities in the way.
 *
 * Stays a controlled component: every edit goes through `doc`, no local state but the URL draft that
 * the parent owns (it must survive tab switches).
 */
import React from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  LayoutList,
  Link2,
  Upload,
  X,
} from 'lucide-react';
import { isExternalHttpUrl, isIdbMediaRef } from '../../core/mediaStore';
import {
  buildContainerMembership,
  componentInstances,
  findComponent,
  isListType,
  isStackContainer,
  type Element,
  type ScaleMode,
} from '../../core/model';
import { getWidgetDef } from '../../core/registry';
import { compatibleStateTypes, isBindable, resolveBinding } from '../../core/bindings';
import { isPluginEnabled } from '../../core/plugins';
import { ThemeSwatch } from '../../core/theme';

import {
  FieldEditor,
  FormRow,
  SCALE_MODES,
  SectionBox,
  inputCls,
} from './sections';
import { FIELD_LABELS } from './fieldLabels';
import { RegionProps } from './shared';

export interface ElementPropertiesProps extends RegionProps {
  element: Element;
  themeSwatches: ThemeSwatch[];
  /** The panel owns the file input and the URL draft so both survive a tab switch. */
  imageInputRef: React.RefObject<HTMLInputElement | null>;
  urlDraft: string;
  setUrlDraft: (value: string) => void;
  handleImageFile: (event: React.ChangeEvent<HTMLInputElement>, elementId: string) => void;
  /** Opens the project-wide state editor from the binding row. */
  setShowStateModal: (open: boolean) => void;
}

export const ElementProperties: React.FC<ElementPropertiesProps> = ({
  doc,
  element,
  themeSwatches,
  onPageChange,
  onOpenPlugins,
  onOpenTheme,
  imageInputRef,
  urlDraft,
  setUrlDraft,
  handleImageFile,
  setShowStateModal,
}) => {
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
  const containerChildCount = isContainer
    ? buildContainerMembership(doc.activeScreen).get(element.id)?.length ?? 0
    : 0;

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
            <FieldEditor
              doc={doc}
              element={element}
              fieldKey={fieldKey}
              themeSwatches={themeSwatches}
              onPageChange={onPageChange}
              onOpenPlugins={onOpenPlugins}
              onOpenTheme={onOpenTheme}
              setShowStateModal={setShowStateModal}
            />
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
