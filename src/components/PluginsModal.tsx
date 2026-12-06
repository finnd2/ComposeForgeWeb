import React, { useRef, useState } from 'react';
import { Check, Package, Plus, Trash2, Upload, X } from 'lucide-react';
import {
  getAllAvailablePlugins,
  normalizePluginManifest,
  type PluginManifest,
} from '../core/plugins';
import type { DocumentController } from '../hooks/useDocument';

interface PluginsModalProps {
  doc: DocumentController;
  onClose: () => void;
}

const EXAMPLE_MANIFEST = JSON.stringify(
  {
    id: 'timber-logging',
    name: 'Timber Logging',
    version: '5.0.1',
    description: 'Leichtgewichtiges Android-Logging für Debug- und Release-Builds.',
    category: 'Custom',
    gradleDependencies: ['implementation("com.jakewharton.timber:timber:5.0.1")'],
    blocks: [
      {
        type: 'plugin_timber_d',
        label: 'Timber.d Log',
        description: 'Schreibt einen Timber Debug-Log im Event-Callback.',
        slot: 'event',
        imports: ['timber.log.Timber'],
        code: 'Timber.d("ComposeForge Action ausgelöst")',
      },
    ],
  },
  null,
  2,
);

export const PluginsModal: React.FC<PluginsModalProps> = ({ doc, onClose }) => {
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [manifestText, setManifestText] = useState(EXAMPLE_MANIFEST);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const allPlugins = getAllAvailablePlugins(doc.project.plugins);
  const enabledSet = new Set(doc.project.plugins.enabled);

  const handleImportManifestText = () => {
    setError(null);
    try {
      const parsed = JSON.parse(manifestText) as unknown;
      const normalized = normalizePluginManifest(parsed);
      if (!normalized) {
        setError('Ungültiges Plugin-Manifest: Mindestens "id" und "name" sind erforderlich.');
        return;
      }
      doc.addCustomPlugin(normalized);
      setShowCustomForm(false);
    } catch {
      setError('JSON konnte nicht gelesen werden. Bitte Syntax prüfen.');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setManifestText(reader.result);
        setShowCustomForm(true);
        setError(null);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="bg-[#12151c] border border-[#2a3042] rounded-xl w-full max-w-2xl max-h-[85vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 bg-[#0f1219] border-b border-[#1d212c] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Package className="w-4 h-4 text-[#c4b5fd] shrink-0" />
            <h2 className="text-sm font-semibold text-white truncate">
              Plugins & Android-Dependencies
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-[#8b92a6]">
              {doc.project.plugins.enabled.length} aktiv
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={handleFileUpload}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-2.5 py-1 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] rounded-md text-xs text-[#d7dae3]"
            >
              <Upload className="w-3.5 h-3.5" />
              JSON laden
            </button>
            <button
              type="button"
              onClick={() => {
                setShowCustomForm((v) => !v);
                setError(null);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 bg-[#7c3aed] hover:bg-[#8b5cf6] rounded-md text-xs font-medium text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              Eigenes Plugin
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Schließen"
              className="p-1 text-[#8b92a6] hover:text-white rounded hover:bg-[#1c2030]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Info Banner */}
        <div className="px-4 py-2 bg-[#151a25] border-b border-[#1d212c] text-xs text-[#8b92a6] leading-relaxed shrink-0">
          Große Android-Bibliotheken werden nicht im Basis-Template gebündelt. Aktivierte Plugins tragen ihre Gradle-Koordinaten gezielt in{' '}
          <code className="font-mono text-[#c4b5fd]">app/build.gradle.kts</code> und nötige Permissions in{' '}
          <code className="font-mono text-[#c4b5fd]">AndroidManifest.xml</code> ein.
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {showCustomForm && (
            <div className="border border-[#8b5cf6]/50 bg-[#0f1219] rounded-lg p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#c4b5fd]">
                  Manifest-basiertes Plugin hinzufügen (JSON)
                </span>
                <button
                  type="button"
                  onClick={() => setShowCustomForm(false)}
                  className="text-[11px] text-[#8b92a6] hover:text-white"
                >
                  Abbrechen
                </button>
              </div>
              <textarea
                rows={10}
                value={manifestText}
                onChange={(e) => setManifestText(e.target.value)}
                spellCheck={false}
                className="w-full bg-[#0b0d12] border border-[#262b39] focus:border-[#8b5cf6] rounded-md p-2.5 font-mono text-[11px] text-[#d7dae3] outline-none resize-y"
              />
              {error && <div className="text-xs text-rose-400">{error}</div>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={handleImportManifestText}
                  className="px-3 py-1.5 bg-[#7c3aed] hover:bg-[#8b5cf6] rounded-md text-xs font-semibold text-white"
                >
                  Manifest übernehmen & aktivieren
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            {allPlugins.map((plugin: PluginManifest) => {
              const enabled = enabledSet.has(plugin.id);
              return (
                <div
                  key={plugin.id}
                  className={`border rounded-lg p-3 transition-colors ${
                    enabled
                      ? 'bg-[#171c28] border-[#8b5cf6]/55'
                      : 'bg-[#0f1219] border-[#262b39] hover:border-[#343b50]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-white">{plugin.name}</span>
                        <span className="text-[11px] font-mono text-[#717990]">
                          v{plugin.version}
                        </span>
                        <span className="text-[11px] text-[#8b92a6]">· {plugin.category}</span>
                        {plugin.source === 'custom' && (
                          <span className="text-[11px] text-[#c4b5fd]">· Custom</span>
                        )}
                      </div>
                      <p className="text-xs text-[#9aa3b8] leading-relaxed">
                        {plugin.description || 'Benutzerdefiniertes Gradle-/Compose-Plugin.'}
                      </p>
                      {plugin.gradleDependencies.length > 0 && (
                        <div className="pt-1 space-y-0.5">
                          {plugin.gradleDependencies.map((dep) => (
                            <div
                              key={dep}
                              className="font-mono text-[11px] text-[#c4b5fd] bg-[#0b0d12] border border-[#1d212c] rounded px-2 py-1 truncate"
                              title={dep}
                            >
                              {dep}
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center gap-3 pt-0.5 text-[11px] text-[#717990]">
                        {plugin.permissions && plugin.permissions.length > 0 && (
                          <span className="font-mono">
                            Permissions: {plugin.permissions.map((p) => p.split('.').pop()).join(', ')}
                          </span>
                        )}
                        {plugin.blocks && plugin.blocks.length > 0 && (
                          <span>+{plugin.blocks.length} Logik-Baustein(e)</span>
                        )}
                        {plugin.widgets && plugin.widgets.length > 0 && (
                          <span>+{plugin.widgets.length} Widget(s)</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {plugin.source === 'custom' && (
                        <button
                          type="button"
                          onClick={() => doc.removeCustomPlugin(plugin.id)}
                          title="Benutzerdefiniertes Plugin löschen"
                          className="p-1.5 text-[#8b92a6] hover:text-rose-400 rounded-md hover:bg-[#1c2030]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => doc.togglePlugin(plugin.id)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          enabled
                            ? 'bg-[#7c3aed] hover:bg-[#8b5cf6] text-white'
                            : 'bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] text-[#d7dae3]'
                        }`}
                      >
                        {enabled && <Check className="w-3.5 h-3.5" />}
                        {enabled ? 'Aktiviert' : 'Aktivieren'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#0f1219] border-t border-[#1d212c] flex items-center justify-between text-xs text-[#8b92a6] shrink-0">
          <span>Änderungen werden direkt im Android-Export und in den Lego-Bausteinen wirksam.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] rounded-md text-xs text-white"
          >
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
};
