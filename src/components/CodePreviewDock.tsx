import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, X } from 'lucide-react';
import { downloadExportZip, prepareKotlinComposeFiles } from '../core/androidTemplate';
import { exportKotlinCompose } from '../core/kotlinExporter';
import type { DocumentController } from '../hooks/useDocument';

interface CodePreviewDockProps {
  doc: DocumentController;
  onClose: () => void;
}

export const CodePreviewDock: React.FC<CodePreviewDockProps> = ({ doc, onClose }) => {
  const files = useMemo(
    () => exportKotlinCompose(doc.project).filter((f) => !f.binaryBase64),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc.project, doc.mediaVersion],
  );
  const [selectedPath, setSelectedPath] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const handleCopy = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      doc.notify('Kopieren in die Zwischenablage nicht möglich');
    }
  };

  const handleDownloadZip = async () => {
    const allFiles = await prepareKotlinComposeFiles(doc.project);
    const slug = (doc.project.name || 'ComposeForge').replace(/[^A-Za-z0-9._-]+/g, '-');
    await downloadExportZip(allFiles, `${slug}-kotlin-sources.zip`);
    doc.notify(`${allFiles.length} Kotlin-Dateien als ZIP exportiert`);
  };

  return (
    <div className="h-[280px] shrink-0 bg-[#12151c] border-t border-[#1d212c] flex flex-col">
      <div className="h-9 px-3 bg-[#0f1219] border-b border-[#1d212c] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-[#c4b5fd] whitespace-nowrap">
            Kotlin-Vorschau
          </span>
          <select
            value={activeFile?.path ?? ''}
            onChange={(e) => setSelectedPath(e.target.value)}
            className="bg-[#0b0d12] border border-[#262b39] focus:border-[#8b5cf6] rounded-md px-2 py-1 text-xs font-mono text-[#d7dae3] outline-none max-w-[340px]"
          >
            {files.map((f) => {
              const name = f.path.split('/').pop() ?? f.path;
              return (
                <option key={f.path} value={f.path}>
                  {name}
                  {f.userOwned ? ' (eigener Code)' : ''}
                </option>
              );
            })}
          </select>
          {activeFile && (
            <span className="text-[11px] font-mono text-[#717990] truncate hidden lg:inline">
              {activeFile.path}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-[#1c2030] border border-[#2a3042] hover:border-[#8b5cf6] rounded-md text-xs text-[#d7dae3] whitespace-nowrap"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copied ? 'Kopiert' : 'Kopieren'}
          </button>
          <button
            type="button"
            onClick={handleDownloadZip}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-[#7c3aed] hover:bg-[#8b5cf6] rounded-md text-xs font-medium text-white whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Kotlin ZIP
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

      <pre className="flex-1 overflow-auto p-3.5 m-0 bg-[#0b0d12] font-mono text-[12px] leading-relaxed text-[#d7dae3] select-text">
        {activeFile?.code ?? '// Keine Dateien generiert'}
      </pre>
    </div>
  );
};
