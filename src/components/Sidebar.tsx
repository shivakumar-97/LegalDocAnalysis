import React, { useRef, useState } from 'react';
import {
  FileText,
  FileUp,
  Globe,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Contract } from '../types/graphrag.ts';

interface SidebarProps {
  contracts: Contract[];
  selectedContractId: string | null;
  onSelectContract: (id: string | null) => void;
  onUploadPdf: (file: File) => Promise<void>;
  onUploadText: (title: string, text: string) => Promise<void>;
  onDeleteContract: (id: string) => Promise<void>;
  isUploading: boolean;
  uploadError: string | null;
  onClearUploadError: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  contracts,
  selectedContractId,
  onSelectContract,
  onUploadPdf,
  onUploadText,
  onDeleteContract,
  isUploading,
  uploadError,
  onClearUploadError,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [filterText, setFilterText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');

  const filteredContracts = contracts.filter((c) => {
    const q = filterText.trim().toLowerCase();
    if (!q) return true;
    return (
      c.title.toLowerCase().includes(q) ||
      c.id.toLowerCase().includes(q) ||
      c.filename.toLowerCase().includes(q)
    );
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await onUploadPdf(file);
      e.target.value = '';
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await onUploadPdf(file);
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteTitle.trim() || !pasteText.trim()) return;
    await onUploadText(pasteTitle.trim(), pasteText.trim());
    setPasteTitle('');
    setPasteText('');
    setShowPasteModal(false);
  };

  return (
    <aside className="w-full lg:w-[292px] shrink-0 bg-[#121826] text-slate-200 flex flex-col lg:h-screen lg:sticky lg:top-0">
      {/* Brand */}
      <div className="px-5 pt-6 pb-5 border-b border-white/10">
        <div className="font-legal text-xl font-medium tracking-tight text-white">
          GraphRAG Legal
        </div>
        <p className="text-xs text-slate-400 mt-1">
          Contract review and clause intelligence
        </p>
      </div>

      {/* Add contract controls */}
      <div className="p-4 border-b border-white/10 space-y-2.5">
        <div
          role="button"
          tabIndex={0}
          onClick={() => !isUploading && fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-xl border border-dashed px-3.5 py-3.5 text-left cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 ${
            isDragging
              ? 'border-blue-400 bg-blue-500/15'
              : 'border-white/20 bg-white/[0.03] hover:border-white/35 hover:bg-white/[0.06]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.txt,.md,application/pdf,text/plain"
            onChange={handleFileChange}
            className="hidden"
          />
          {isUploading ? (
            <div className="flex items-center gap-3 py-0.5">
              <Loader2 className="w-4 h-4 text-blue-400 animate-spin shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-white">
                  Analyzing contract
                </div>
                <div className="text-[11px] text-slate-400 leading-snug">
                  Segmenting clauses and scoring risks
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2.5">
              <FileUp className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-medium text-white">
                  Add contract file
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                  Drop a PDF or text file, or browse
                </div>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowPasteModal(true)}
          className="w-full py-2 px-3 text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.11] rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-400"
        >
          <Plus className="w-3.5 h-3.5 text-slate-300" />
          <span>Paste contract text</span>
        </button>

        {uploadError && (
          <div className="rounded-lg bg-red-950/80 border border-red-400/30 px-3 py-2.5 text-xs text-red-100 flex items-start justify-between gap-2">
            <span className="leading-snug">{uploadError}</span>
            <button
              type="button"
              onClick={onClearUploadError}
              aria-label="Dismiss error"
              className="text-red-300 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Filter contracts */}
      <div className="px-4 pt-3.5 pb-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Find an agreement..."
            aria-label="Filter agreements"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white/[0.06] border border-white/10 rounded-lg text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-400 focus:bg-white/[0.1] transition-colors"
          />
        </div>
      </div>

      {/* Contract scope list */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
        <button
          type="button"
          onClick={() => onSelectContract(null)}
          className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors flex items-center gap-2.5 ${
            selectedContractId === null
              ? 'bg-[#2346D9] text-white'
              : 'text-slate-300 hover:bg-white/[0.06]'
          }`}
        >
          <Globe className="w-4 h-4 shrink-0 opacity-90" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium truncate">
              All agreements
            </div>
            <div
              className={`text-[11px] tabular-nums ${
                selectedContractId === null ? 'text-blue-100' : 'text-slate-400'
              }`}
            >
              {contracts.length} contracts indexed
            </div>
          </div>
        </button>

        <div className="pt-3 pb-1 px-2 text-xs font-medium text-slate-400">
          Library
        </div>

        {filteredContracts.length === 0 ? (
          <div className="px-3 py-4 text-xs text-slate-400">
            No agreements match that filter.
          </div>
        ) : (
          filteredContracts.map((contract) => {
            const isSelected = selectedContractId === contract.id;
            return (
              <div
                key={contract.id}
                className={`group rounded-lg transition-colors ${
                  isSelected
                    ? 'bg-white/[0.12] text-white'
                    : 'text-slate-300 hover:bg-white/[0.05]'
                }`}
              >
                <div className="flex items-start gap-2 px-2.5 py-2">
                  <button
                    type="button"
                    onClick={() => onSelectContract(contract.id)}
                    className="flex-1 min-w-0 text-left flex items-start gap-2"
                  >
                    <FileText
                      className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                        isSelected ? 'text-blue-300' : 'text-slate-400'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium truncate" title={contract.title}>
                        {contract.title}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums mt-1 flex items-center gap-3">
                        <span>{contract.clauseCount} clauses</span>
                        <span className="text-rose-300">
                          {contract.riskSummary.high} high
                        </span>
                      </div>
                    </div>
                  </button>
                  {contract.split === 'uploaded' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteContract(contract.id);
                      }}
                      title="Remove agreement"
                      aria-label={`Remove ${contract.title}`}
                      className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-300 transition-opacity shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Paste contract modal */}
      {showPasteModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 rounded-2xl w-full max-w-lg shadow-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-legal text-xl font-medium text-slate-900">
                Add contract text
              </h3>
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                aria-label="Close dialog"
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePasteSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Agreement title
                </label>
                <input
                  type="text"
                  required
                  value={pasteTitle}
                  onChange={(e) => setPasteTitle(e.target.value)}
                  placeholder="Enterprise SaaS Master Agreement"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#2346D9]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Contract clauses
                </label>
                <textarea
                  required
                  rows={7}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="Paste numbered sections such as 1.1 Confidentiality or 2.1 Indemnification..."
                  className="w-full px-3.5 py-2.5 text-sm font-legal leading-relaxed border border-slate-300 rounded-lg focus:outline-none focus:border-[#2346D9]"
                />
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowPasteModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUploading}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#2346D9] hover:bg-blue-700 rounded-lg disabled:opacity-50 transition-colors"
                >
                  {isUploading ? 'Analyzing...' : 'Save & analyze'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </aside>
  );
};
