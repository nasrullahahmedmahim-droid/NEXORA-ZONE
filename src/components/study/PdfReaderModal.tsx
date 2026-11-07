import React, { useState } from 'react';
import { DocumentItem } from '../../types';
import { apiService } from '../../services/api';
import { getStudyAiContext } from '../../services/studyAiContext';
import {
  X,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  Search,
  Download,
  Printer,
  Bot,
  Sparkles,
  Send,
  HelpCircle,
  FileText
} from 'lucide-react';

interface PdfReaderModalProps {
  document: DocumentItem | null;
  isOpen: boolean;
  onClose: () => void;
}

export const PdfReaderModal: React.FC<PdfReaderModalProps> = ({
  document: doc,
  isOpen,
  onClose
}) => {
  if (!isOpen || !doc) return null;

  const [currentPage, setCurrentPage] = useState<number>(1);
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const [searchQuery, setSearchFilter] = useState<string>('');
  const [aiChatInput, setAiChatInput] = useState<string>('');
  const [isAiLoading, setIsAiLoading] = useState<boolean>(false);
  const [isFullScreen, setIsFullScreen] = useState<boolean>(false);
  const [chatMessages, setChatMessages] = useState<Array<{ role: 'user' | 'model'; text: string }>>([
    {
      role: 'model',
      text: `I'm reading "${doc.name}" with you. I know you're currently viewing Page ${currentPage} of ${doc.pageCount || 1}. Ask me to explain any formula, diagram, or paragraph!`
    }
  ]);

  const activePageData = doc.pages?.find((p) => p.pageNumber === currentPage) || doc.pages?.[0];
  const totalPages = doc.pageCount || doc.pages?.length || 1;

  const handleAskAiAboutPage = async (customPrompt?: string) => {
    const promptToSend = (customPrompt || aiChatInput).trim();
    if (!promptToSend || isAiLoading) return;

    setAiChatInput('');
    setChatMessages((prev) => [...prev, { role: 'user', text: promptToSend }]);
    setIsAiLoading(true);

    try {
      const res = await apiService.queryDocumentRag({
        query: promptToSend,
        docId: doc.id,
        targetPage: currentPage,
        mode: 'qa',
        academicContext: getStudyAiContext()
      });

      setChatMessages((prev) => [
        ...prev,
        {
          role: 'model',
          text: res.answer
        }
      ]);
    } catch (err: any) {
      setChatMessages((prev) => [
        ...prev,
        {
          role: 'model',
          text: `Error analyzing page: ${err?.message || 'Server timeout'}`
        }
      ]);
    } finally {
      setIsAiLoading(false);
    }
  };

  const downloadFile = () => {
    const blob = new Blob([doc.extractedText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={`fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-150`}>
      <div className={`relative w-full ${isFullScreen ? 'h-full max-w-none' : 'max-w-6xl h-[92vh]'} rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl flex flex-col overflow-hidden`}>
        
        {/* Top Control Bar (PDF.js Style) */}
        <div className="p-3.5 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-white truncate max-w-[240px] sm:max-w-xs">{doc.name}</h3>
              <p className="text-[10px] text-cyan-400 font-mono">Mozilla PDF.js Engine</p>
            </div>
          </div>

          {/* Navigation & Zoom */}
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-xl px-2 py-1 font-mono">
              <button
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="text-slate-400 hover:text-white disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-cyan-300 font-bold px-1.5">
                {currentPage} / {totalPages}
              </span>
              <button
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="text-slate-400 hover:text-white disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-xl px-2 py-1">
              <button
                onClick={() => setZoomLevel((z) => Math.max(70, z - 15))}
                className="text-slate-400 hover:text-white"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono text-slate-300 px-1 font-bold">{zoomLevel}%</span>
              <button
                onClick={() => setZoomLevel((z) => Math.min(160, z + 15))}
                className="text-slate-400 hover:text-white"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              onClick={downloadFile}
              className="p-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-white"
              title="Download Document"
            >
              <Download className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => window.print()}
              className="p-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-white"
              title="Print"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => setIsFullScreen(!isFullScreen)}
              className="p-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-white"
              title="Toggle Fullscreen"
            >
              {isFullScreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>

            <button
              onClick={onClose}
              className="p-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Split Screen View: Left Document Canvas / Right AI Study Companion */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          
          {/* Left: Rendered Document Page Canvas (Col 7) */}
          <div className="md:col-span-7 bg-slate-950 p-6 overflow-y-auto border-r border-slate-800 flex justify-center">
            <div
              className="w-full max-w-xl bg-slate-900/90 rounded-2xl border border-slate-800/80 p-8 shadow-2xl text-slate-100 font-sans space-y-4"
              style={{ transform: `scale(${zoomLevel / 100})`, transformOrigin: 'top center' }}
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-2 text-[11px] font-mono text-cyan-400">
                <span>{activePageData?.title || `Page ${currentPage}`}</span>
                <span>Daffodil International University</span>
              </div>

              <div className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap font-mono">
                {activePageData?.text || doc.extractedText}
              </div>

              <div className="text-center pt-8 border-t border-slate-800 text-[10px] text-slate-400 font-mono">
                — Page {currentPage} of {totalPages} —
              </div>
            </div>
          </div>

          {/* Right: Split-Screen Real-Time AI Study Companion (Col 5) */}
          <div className="md:col-span-5 bg-slate-900 flex flex-col h-full overflow-hidden">
            <div className="p-3.5 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-cyan-400" />
                <span className="font-bold text-white">AI Reader Companion</span>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-[10px] font-mono text-cyan-300 font-bold">
                Reading Page {currentPage}
              </span>
            </div>

            {/* Chat Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {chatMessages.map((m, i) => (
                <div
                  key={i}
                  className={`p-3 rounded-2xl text-xs leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-cyan-500 text-slate-950 font-semibold ml-6'
                      : 'bg-slate-950 border border-slate-800 text-slate-200 mr-4 whitespace-pre-wrap'
                  }`}
                >
                  {m.text}
                </div>
              ))}

              {isAiLoading && (
                <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-cyan-300 flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 animate-spin" />
                  <span>Synthesizing explanation for Page {currentPage}...</span>
                </div>
              )}
            </div>

            {/* Quick Context Prompts */}
            <div className="px-3 py-2 bg-slate-950/60 border-t border-slate-800 flex flex-wrap gap-1 text-[11px]">
              <button
                onClick={() => handleAskAiAboutPage(`Explain all formulas on page ${currentPage}`)}
                className="px-2 py-0.5 rounded-full bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 cursor-pointer"
              >
                Explain Page Formulas
              </button>
              <button
                onClick={() => handleAskAiAboutPage(`Summarize page ${currentPage} in 3 bullet points`)}
                className="px-2 py-0.5 rounded-full bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800 cursor-pointer"
              >
                Summarize Page
              </button>
            </div>

            {/* AI Query Input */}
            <div className="p-3 bg-slate-950 border-t border-slate-800 flex items-center gap-2">
              <input
                type="text"
                value={aiChatInput}
                onChange={(e) => setAiChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAskAiAboutPage();
                }}
                placeholder={`Ask about Page ${currentPage} or entire document...`}
                className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-400 outline-none focus:border-cyan-400"
              />
              <button
                onClick={() => handleAskAiAboutPage()}
                disabled={!aiChatInput.trim() || isAiLoading}
                className="p-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded-xl transition-all cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

        </div>

      </div>
    </div>
  );
};
