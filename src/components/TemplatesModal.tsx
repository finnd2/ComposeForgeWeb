import React, { useState } from 'react';
import { ArrowRight, Layers, LayoutTemplate, Plus, Sparkles, X } from 'lucide-react';
import { APP_TEMPLATES, SCREEN_SNIPPET_META } from '../core/templates';
import type { DocumentController } from '../hooks/useDocument';
import { useUnsavedGuard } from '../hooks/useUnsavedGuard';

interface TemplatesModalProps {
  doc: DocumentController;
  onClose: () => void;
}

export const TemplatesModal: React.FC<TemplatesModalProps> = ({ doc, onClose }) => {
  const { guard, dialog: unsavedDialog } = useUnsavedGuard(doc);

  const [tab, setTab] = useState<'apps' | 'snippets'>('apps');

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      {unsavedDialog}
      <div className="bg-[#111520] border border-[#262e42] rounded-xl w-full max-w-4xl max-h-[86vh] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#0f1219] border-b border-[#202636] shrink-0">
          <div className="flex items-center gap-2.5">
            <LayoutTemplate className="w-4 h-4 text-[#7c5cff]" />
            <div>
              <h2 className="text-sm font-semibold text-white">Vorlagen & Screen-Bausteine</h2>
              <p className="text-[11px] text-[#8e96aa]">
                Fertige Multi-Screen-Apps mit Logik & Animationen oder einzelne UI-Sektionen einfügen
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

        {/* Tab strip */}
        <div className="px-5 pt-3 pb-2 bg-[#0f1219] border-b border-[#202636] flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('apps')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'apps'
                ? 'bg-[#7c5cff]/20 text-white border border-[#7c5cff]/45'
                : 'text-[#8e96aa] hover:text-white hover:bg-[#171c28] border border-transparent'
            }`}
          >
            App-Vorlagen ({APP_TEMPLATES.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('snippets')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === 'snippets'
                ? 'bg-[#7c5cff]/20 text-white border border-[#7c5cff]/45'
                : 'text-[#8e96aa] hover:text-white hover:bg-[#171c28] border border-transparent'
            }`}
          >
            Screen-Bausteine ({SCREEN_SNIPPET_META.length})
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'apps' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {APP_TEMPLATES.map((tpl) => (
                <div
                  key={tpl.id}
                  className="bg-[#0c0f17] border border-[#202636] hover:border-[#343e58] rounded-xl p-4 flex flex-col justify-between gap-4 transition-colors"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-9 h-9 rounded-lg flex items-center justify-center text-white shrink-0 shadow-sm"
                          style={{ backgroundColor: tpl.accent }}
                        >
                          <Sparkles className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate">{tpl.name}</div>
                          <div className="text-[11px] text-[#8e96aa]">
                            {tpl.category} · {tpl.screenCount} Screens
                          </div>
                        </div>
                      </div>
                    </div>

                    <p className="text-xs text-[#b7becf] leading-relaxed">{tpl.description}</p>

                    <div className="text-[11px] text-[#8e96aa] leading-relaxed">
                      {tpl.highlights.join(' · ')}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[#1a2030]">
                    <span className="text-[11px] text-[#7c8499]">Inkl. Motion & AppState</span>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!(await guard(`Vorlage „${tpl.name}“ laden`))) return;
                        doc.loadTemplate(tpl.create(), tpl.name);
                        onClose();
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#7c5cff] hover:bg-[#8d70ff] text-white transition-colors"
                    >
                      Vorlage laden
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {SCREEN_SNIPPET_META.map((snippet) => (
                <div
                  key={snippet.id}
                  className="bg-[#0c0f17] border border-[#202636] hover:border-[#343e58] rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <Layers className="w-3.5 h-3.5 text-[#b5a3ff]" />
                      <span className="text-sm font-semibold text-white">{snippet.name}</span>
                      <span className="text-[11px] text-[#7c8499] ml-auto">{snippet.category}</span>
                    </div>
                    <p className="text-xs text-[#9aa3b8] leading-relaxed">{snippet.description}</p>
                  </div>
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        void doc.insertSnippet(snippet.id);
                        onClose();
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#171c28] hover:bg-[#7c5cff] border border-[#2a3146] hover:border-[#7c5cff] text-[#e6e9f2] hover:text-white transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Auf „{doc.activeScreen.name}“ einfügen
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
