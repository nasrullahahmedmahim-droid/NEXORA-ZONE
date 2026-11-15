import React, { useState, useRef, useEffect } from 'react';
import { DocumentItem, DocumentPage } from '../../types';
import { storageService } from '../../services/storage';
import { apiService } from '../../services/api';
import { documentService } from '../../services/documents';
import { MathText } from './MathText';
import { learningIntelligence } from '../../services/learningIntelligence';
import { NaliRecommendation } from '../../services/nali';
import { buildDocumentOutline, continueDocumentWalkthrough, DocumentWalkthrough, ExplanationDepth, isCompleteDocumentRequest, readDocumentWalkthrough } from '../../services/documentWalkthrough';
import { getStudyAiContext } from '../../services/studyAiContext';
import { MaterialSavePanel } from './MaterialSavePanel';
import { StudyNoteRenderer } from './StudyNoteRenderer';
import {
  UploadCloud,
  FileText,
  Sparkles,
  BookOpen,
  Layers,
  CheckCircle2,
  RefreshCw,
  Trash2,
  FileCode,
  FileSpreadsheet,
  Image as ImageIcon,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Search,
  MessageSquare,
  Bookmark,
  Share2,
  HelpCircle,
  FileCheck
} from 'lucide-react';

interface DocumentWorkspaceProps {
  onNavigateToFlashcards?: () => void;
  onNavigateToExam?: () => void;
  onNavigateToNotes?: () => void;
}

export const DocumentWorkspace: React.FC<DocumentWorkspaceProps> = ({
  onNavigateToFlashcards,
  onNavigateToExam,
  onNavigateToNotes
}) => {
  const [documents, setDocuments] = useState<DocumentItem[]>(documentService.list(storageService.getProfile().id));
  const [selectedDocId, setSelectedDocId] = useState<string>(documents[0]?.id || '');
  const [activePageNum, setActivePageNum] = useState<number>(1);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [processStatus, setProcessStatus] = useState<string>('');
  const [uploadError, setUploadError] = useState<string>('');
  const [ragError, setRagError] = useState<string>('');

  // RAG Query states
  const [ragQuery, setRagQuery] = useState<string>('');
  const [targetPageInput, setTargetPageInput] = useState<string>('');
  const [explanationDepth, setExplanationDepth] = useState<ExplanationDepth>('normal');
  const [walkthrough, setWalkthrough] = useState<DocumentWalkthrough>();
  const [ragAnswers, setRagAnswers] = useState<
    Array<{
      id: string;
      query: string;
      targetPage?: number;
      answer: string;
      sources: Array<{ docTitle: string; pageNumber: number; section: string; citation?: string }>;
      timestamp: string;
    }>
  >([]);

  // Search filter
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [naliRecommendations, setNaliRecommendations] = useState<NaliRecommendation[]>(() => learningIntelligence.getRecommendations().slice(0, 3));
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedDoc = documents.find((d) => d.id === selectedDocId) || documents[0];
  const ownerId = storageService.getProfile().id;
  useEffect(() => {
    setWalkthrough(selectedDoc ? readDocumentWalkthrough(window.localStorage, ownerId, selectedDoc.id) : undefined);
  }, [selectedDoc?.id, ownerId]);
  const activePage: DocumentPage | undefined = selectedDoc?.pages?.find(
    (p) => p.pageNumber === activePageNum
  ) || selectedDoc?.pages?.[0];
  const documentOutline = selectedDoc ? buildDocumentOutline(selectedDoc) : [];

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setIsProcessing(true);
    setUploadError('');
    try {
      for (const file of files) {
        setProcessStatus(`Validating ${file.name}…`);
        const result = await documentService.upload(file, storageService.getProfile().id, (stage) => {
          setProcessStatus(stage === 'reading' ? `Reading ${file.name}…` : stage === 'extracting' ? `Extracting ${file.name}…` : stage === 'done' ? `Ready: ${file.name}` : `Processing ${file.name}…`);
        });
        if (result.error || !result.document) throw new Error(result.error || `Could not process ${file.name}.`);
        const parsed = result.document;
        setDocuments((current) => {
          const next = [parsed, ...current.filter((item) => item.id !== parsed.id)];
          storageService.saveDocuments(next);
          return next;
        });
        setSelectedDocId(parsed.id);
        setActivePageNum(1);
        setProcessStatus(parsed.parsedStructure?.extractionStatus === 'partial'
          ? `Partially ready: ${file.name}. ${parsed.parsedStructure.extractionNote || ''}`
          : `Ready: ${parsed.pageCount} pages, slides, or sheets from ${file.name}.`);
        learningIntelligence.recordEvent({ studentId: storageService.getProfile().id, eventType: 'document_opened', module: 'documents', relatedResourceId: parsed.id, metadata: { type: parsed.type, pageCount: parsed.pageCount, extractedCharacters: parsed.extractedText.length } });
      }
    } catch (err: any) {
      setUploadError(err?.message || 'Document extraction failed. Please try another file.');
      setProcessStatus('');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRagQuery = async (e?: React.FormEvent, customPrompt?: string) => {
    if (e) e.preventDefault();
    const query = (customPrompt || ragQuery).trim();
    if (!query && !targetPageInput) return;

    setIsProcessing(true);
    setRagError('');
    setProcessStatus('Finding relevant passages and asking the study AI…');

    try {
      const pageNum = targetPageInput ? parseInt(targetPageInput, 10) : undefined;
      const wantsWalkthrough = explanationDepth === 'complete' || isCompleteDocumentRequest(query);
      if (wantsWalkthrough && selectedDoc) {
        const record = await continueDocumentWalkthrough({
          storage: window.localStorage, doc: selectedDoc, ownerId,
          depth: explanationDepth === 'complete' ? 'deep' : explanationDepth,
          onProgress: setProcessStatus,
          explainPage: async (page, position, total) => {
            const result = await apiService.queryDocumentRag({
              query: `${query || 'Teach this material'}\n\nExplain this page in detail as part ${position} of ${total} in the complete document. Identify the page topic, explain each important point and term, clarify formulas/tables/visual descriptions present in the text, give a labeled example where useful, and connect only to relationships supported by this page. Preserve uncertainty and cite the exact source location.`,
              docId: selectedDoc.id, studentId: ownerId, targetPage: page.pageNumber,
              docTitle: selectedDoc.name, sourceType: selectedDoc.type, pages: [page],
              academicContext: getStudyAiContext(), depth: explanationDepth === 'complete' ? 'deep' : explanationDepth
            });
            return { answer: result.answer, citations: (result.sources || []).map(source => source.citation || `[Source: ${source.docTitle} | ${source.section}]`) };
          }
        });
        setWalkthrough(record);
        const event = learningIntelligence.recordEvent({ studentId: ownerId, eventType: 'document_studied', module: 'rag', relatedResourceId: selectedDoc.id,
          metadata: { walkthrough: true, explainedPages: record.pages.filter(page => page.status === 'complete').length, unavailablePages: record.pages.filter(page => page.status === 'unavailable').length, retrievalOnly: true } });
        void learningIntelligence.saveMemory({ studentId: ownerId, memoryType: 'episodic',
          content: `Completed a document walkthrough session for ${selectedDoc.name}; covered ${record.pages.filter(page => page.status === 'complete').length} locations. This is activity history, not a mastery result.`,
          sourceEventId: event.id, confidence: 1 });
        setRagQuery('');
        return;
      }
      const res = await apiService.queryDocumentRag({
        query,
        docId: selectedDoc?.id,
        targetPage: pageNum,
        studentId: storageService.getProfile().id,
        mode: 'qa',
        docTitle: selectedDoc?.name,
        sourceType: selectedDoc?.type,
        sourceText: selectedDoc?.extractedText,
        pages: selectedDoc?.pages,
        academicContext: getStudyAiContext(),
        depth: explanationDepth === 'complete' ? 'deep' : explanationDepth
      });

      const newAnswer = {
        id: `ans_${Date.now()}`,
        query: query || `Analysis of Page ${pageNum}`,
        targetPage: pageNum,
        answer: res.answer,
        sources: res.sources || [],
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };

      if (selectedDoc) {
        const event = learningIntelligence.recordEvent({ studentId: storageService.getProfile().id, eventType: 'document_studied', module: 'rag', relatedResourceId: selectedDoc.id, metadata: { queryLength: query.length, page: pageNum || 0, retrievalOnly: true } });
        // Document retrieval is an episodic study record, not a mastery result.
        void learningIntelligence.saveMemory({ studentId: storageService.getProfile().id, memoryType: 'episodic',
          content: `Studied ${selectedDoc.name}${pageNum ? ` around page ${pageNum}` : ''}; document retrieval only, no mastery result.`,
          sourceEventId: event.id, confidence: 1 });
        setNaliRecommendations(learningIntelligence.getRecommendations().slice(0, 3));
      }

      setRagAnswers((prev) => [newAnswer, ...prev]);
      setRagQuery('');
      setTargetPageInput('');
    } catch (err: any) {
      console.error(err);
      setWalkthrough(selectedDoc ? readDocumentWalkthrough(window.localStorage, ownerId, selectedDoc.id) : undefined);
      setRagError(err?.message || 'Document analysis failed. Please try again.');
    } finally {
      setIsProcessing(false);
      setProcessStatus('');
    }
  };

  const handleDelete = (id: string) => {
    documentService.remove(id);
    const updated = documentService.list(storageService.getProfile().id);
    setDocuments(updated);
    if (selectedDocId === id) {
      setSelectedDocId(updated[0]?.id || '');
      setActivePageNum(1);
    }
  };

  const getDocIcon = (type: string) => {
    const t = type.toLowerCase();
    if (t.includes('pdf')) return <FileText className="w-5 h-5 text-rose-400" />;
    if (t.includes('doc')) return <FileCode className="w-5 h-5 text-cyan-400" />;
    if (t.includes('ppt')) return <Layers className="w-5 h-5 text-amber-400" />;
    if (t.includes('sheet') || t.includes('xls')) return <FileSpreadsheet className="w-5 h-5 text-emerald-400" />;
    return <ImageIcon className="w-5 h-5 text-indigo-400" />;
  };

  return (
    <div className="space-y-6">
      {uploadError && <p role="alert" className="text-sm text-rose-300">{uploadError}</p>}
      
      {/* Top Banner & Multi-format Uploader */}
      <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl backdrop-blur-md flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 text-[11px] font-mono font-bold uppercase">
              Docling Parsing Engine & RAG
            </span>
            <span className="text-xs text-slate-400">· PDF, PPTX, DOCX, TXT, CSV, XLSX, images</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white">
            Document Intelligence & Semantic RAG
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
            Upload textbooks, lecture slides, and handwritten notes. NEXORA extracts structure, page numbers, formulas, and enables precise page-cited semantic questioning without hallucinations.
          </p>
        </div>

        {/* Upload Trigger */}
        <div className="flex flex-col sm:flex-row items-center gap-3 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.pptx,.docx,.txt,.md,.markdown,.csv,.xlsx,.png,.jpg,.jpeg,.webp"
            className="hidden"
            onChange={handleFileUpload}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={isProcessing}
            className="px-5 py-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-slate-950 font-bold text-xs inline-flex items-center gap-2 transition-transform active:scale-95 cursor-pointer shadow-lg shadow-cyan-500/20"
          >
            <UploadCloud className="w-4 h-4" />
            <span>Add course documents</span>
          </button>
        </div>
      </div>

      {/* Main Split Grid: Left Document Browser / Right RAG Intelligence */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* Left: Document List & Page Viewer (Col 5) */}
        <div className="lg:col-span-5 space-y-4">
          
          {/* Document Selector Pills */}
          <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
              <span className="flex items-center gap-1.5">
                <Bookmark className="w-3.5 h-3.5 text-cyan-400" />
                <span>My Library ({documents.length})</span>
              </span>
              <span className="text-[11px] text-slate-400 font-mono">
                {documents.reduce((acc, d) => acc + (d.pageCount || 1), 0)} Pages Indexed
              </span>
            </div>

            {/* Document list chips */}
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {documents.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400 bg-slate-950/40 rounded-xl border border-slate-800">
                  No documents uploaded yet. Upload a PDF, PPTX, or DOCX above to begin.
                </div>
              ) : (
                documents.map((doc) => {
                  const isSelected = doc.id === selectedDoc?.id;
                  return (
                    <div
                      key={doc.id}
                      onClick={() => {
                        setSelectedDocId(doc.id);
                        setActivePageNum(1);
                      }}
                      className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        isSelected
                          ? 'bg-cyan-500/10 border-cyan-500/40 shadow-sm'
                          : 'bg-slate-950/60 border-slate-800/80 hover:bg-slate-950 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-3 overflow-hidden">
                        {getDocIcon(doc.type)}
                        <div className="overflow-hidden">
                          <div className={`text-xs font-bold truncate ${isSelected ? 'text-cyan-300' : 'text-white'}`}>
                            {doc.name}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono flex items-center gap-2">
                            <span>{doc.pageCount || 1} {doc.type === 'pptx' ? 'slides' : 'pages'}</span>
                            <span>·</span>
                            <span>{(doc.size / 1024).toFixed(0)} KB</span>
                          </div>
                        </div>
                      </div>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(doc.id);
                        }}
                        className="p-1 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                        title="Delete document"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {selectedDoc && (
            <details className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4">
              <summary className="cursor-pointer text-xs font-bold text-cyan-200">Document outline & extraction coverage ({documentOutline.length} locations)</summary>
              <p className="mt-2 text-[10px] text-slate-400">Titles come from extracted source structure. Badges mark detected content types; they do not claim visual understanding where extraction warnings say otherwise.</p>
              {selectedDoc.parsedStructure?.extractionNote && <p className="mt-2 text-[10px] text-amber-200">{selectedDoc.parsedStructure.extractionNote}</p>}
              <ol className="mt-3 space-y-1.5 max-h-64 overflow-y-auto">
                {documentOutline.map(entry => (
                  <li key={`${selectedDoc.id}:${entry.pageNumber}`}>
                    <button type="button" onClick={() => setActivePageNum(entry.pageNumber)} className="w-full rounded-lg hover:bg-slate-950/80 px-2 py-1.5 text-left">
                      <span className="text-[11px] font-semibold text-slate-200">{entry.citationLabel}: {entry.heading}</span>
                      <span className="ml-2 text-[9px] font-mono text-slate-400">{entry.hasReadableText ? 'text extracted' : 'text unavailable'}{entry.hasTables ? ' · table' : ''}{entry.hasFormula ? ' · formula signal' : ''}{entry.hasVisualContent ? ' · embedded visual' : ''}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </details>
          )}

          {/* Active Page / Slide Inspector (Docling Structure) */}
          {selectedDoc && (
            <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-cyan-400" />
                    <span>{selectedDoc.type === 'pptx' ? 'Slide' : 'Page'} Inspector</span>
                  </h3>
                  <p className="text-[10px] text-slate-400 font-mono">
                    {selectedDoc.name}
                  </p>
                  <p className={`text-[10px] mt-1 ${selectedDoc.parsedStructure?.extractionStatus === 'failed' ? 'text-rose-300' : selectedDoc.parsedStructure?.extractionStatus === 'partial' ? 'text-amber-300' : 'text-emerald-300'}`}>
                    {selectedDoc.parsedStructure?.extractionNote || `${(selectedDoc.extractedText || '').length.toLocaleString()} extracted characters. Scanned or complex content may need review.`}
                  </p>
                </div>

                {/* Page Navigation */}
                <div className="flex items-center gap-1.5 text-xs font-mono">
                  <button
                    disabled={activePageNum <= 1}
                    onClick={() => setActivePageNum((prev) => Math.max(1, prev - 1))}
                    className="p-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-cyan-300 font-bold">
                    {activePageNum} / {selectedDoc.pageCount || 1}
                  </span>
                  <button
                    disabled={activePageNum >= (selectedDoc.pageCount || 1)}
                    onClick={() => setActivePageNum((prev) => Math.min(selectedDoc.pageCount || 1, prev + 1))}
                    className="p-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Page Title & Extracted Text Preview */}
              <div className="space-y-2">
                {activePage?.title && (
                  <div className="text-xs font-bold text-cyan-400 font-mono">
                    {activePage.title}
                  </div>
                )}
                <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 text-xs text-slate-300 leading-relaxed max-h-64 overflow-y-auto font-mono">
                  <MathText>{activePage?.text || selectedDoc.extractedText}</MathText>
                </div>
              </div>

              {/* Quick Actions Strip */}
              <div className="pt-2 flex flex-wrap gap-2 text-xs">
                <button
                  onClick={() => {
                    setTargetPageInput(String(activePageNum));
                    setRagQuery(`Explain the key formulas and concepts on page ${activePageNum}`);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-semibold cursor-pointer"
                >
                  Ask AI About Page {activePageNum}
                </button>
                <button
                  onClick={() => {
                    setRagQuery(`Summarize all major topics across this document.`);
                    handleRagQuery(undefined, `Summarize all major topics across this document.`);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 font-semibold cursor-pointer"
                >
                  Summarize Chapter
                </button>
              </div>
            </div>
          )}

        </div>

        {/* Right: RAG Semantic Intelligence Engine (Col 7) */}
        <div className="lg:col-span-7 space-y-4">
          
          {/* RAG Query Box */}
          <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-4 shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Ask RAG Document Intelligence</h3>
                  <p className="text-[11px] text-slate-400">Grounded semantic retrieval across your learning materials</p>
                </div>
              </div>

              {selectedDoc && (
                <span className="px-2 py-1 rounded-md bg-slate-950 border border-slate-800 text-[10px] font-mono text-cyan-300 truncate max-w-[150px]">
                  {selectedDoc.name}
                </span>
              )}
            </div>

            <label className="flex items-center gap-2 text-[11px] text-slate-300">
              <span>Explanation depth</span>
              <select value={explanationDepth} onChange={(event) => setExplanationDepth(event.target.value as ExplanationDepth)}
                className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white">
                <option value="quick">Quick answer</option>
                <option value="normal">Normal explanation</option>
                <option value="detailed">Detailed explanation</option>
                <option value="deep">Deep academic</option>
                <option value="complete">Complete walkthrough</option>
                <option value="exam">Exam preparation</option>
                <option value="critical">Critical analysis</option>
              </select>
            </label>

            {ragError && <p role="alert" className="text-sm text-rose-300">{ragError}</p>}
            <form onSubmit={handleRagQuery} className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={ragQuery}
                  onChange={(e) => setRagQuery(e.target.value)}
                  placeholder="Ask any question about this document (e.g. 'What is on page 25?', 'Explain table 1')..."
                  className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-400 outline-none focus:border-cyan-400"
                />

                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1"
                    placeholder="Page #"
                    value={targetPageInput}
                    onChange={(e) => setTargetPageInput(e.target.value)}
                    className="w-20 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-400 outline-none focus:border-cyan-400 text-center font-mono"
                    title="Target specific page"
                  />
                  <button
                    type="submit"
                    disabled={isProcessing || (!ragQuery.trim() && !targetPageInput)}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-md"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Ask RAG</span>
                  </button>
                </div>
              </div>
            </form>

            {/* Quick Starters */}
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span className="text-slate-400 font-mono">Suggested:</span>
              <button
                onClick={() => {
                  setTargetPageInput('25');
                  setRagQuery('What specific algorithm invariants and proofs are explained on page 25?');
                }}
                className="px-2.5 py-0.5 rounded-full bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 cursor-pointer"
              >
                Page 25 Questions
              </button>
              <button
                onClick={() => setRagQuery('Explain all tables, mathematical formulas, and diagrams in this chapter.')}
                className="px-2.5 py-0.5 rounded-full bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 cursor-pointer"
              >
                Explain Tables & Formulas
              </button>
              <button
                onClick={() => setRagQuery('Compare the algorithms discussed in this document with respect to Big-O bounds.')}
                className="px-2.5 py-0.5 rounded-full bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 cursor-pointer"
              >
                Compare Algorithms
              </button>
            </div>

            {naliRecommendations.length > 0 && (
              <section aria-label="NALI study recommendations" className="rounded-xl border border-violet-500/25 bg-violet-500/5 p-3 space-y-2">
                <div className="flex items-center gap-2 text-[11px] font-bold text-violet-200">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Next steps from your verified practice</span>
                </div>
                {naliRecommendations.map((item) => (
                  <button key={item.conceptId} type="button" onClick={() => {
                    const prompt = `Find relevant passages in ${selectedDoc?.name || 'my course documents'} about ${item.conceptId} and explain them with citations.`;
                    setRagQuery(prompt);
                    if (selectedDoc) void handleRagQuery(undefined, prompt);
                  }} className="w-full text-left rounded-lg bg-slate-950/70 hover:bg-slate-950 px-3 py-2 text-[11px] text-slate-200 transition-colors">
                    <span className="font-semibold text-violet-200">{item.conceptId}</span>
                    <span className="block text-slate-400 mt-0.5">{item.reason}</span>
                  </button>
                ))}
              </section>
            )}
          </div>

          {/* Processing Indicator */}
          {isProcessing && (
            <div className="p-4 rounded-2xl bg-slate-950/90 border border-cyan-500/30 flex items-center gap-3 text-xs text-cyan-300 animate-pulse">
              <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
              <span>{processStatus || 'Retrieving document vectors and generating grounded citations...'}</span>
            </div>
          )}

          {selectedDoc && walkthrough?.documentId === selectedDoc.id && (
            <section aria-label="Document walkthrough coverage" className="rounded-2xl bg-slate-900/90 border border-violet-500/30 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-violet-200">Complete document walkthrough</h3>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {walkthrough.pages.filter(page => page.status === 'complete').length} of {walkthrough.pages.length} locations explained · {walkthrough.pages.filter(page => page.status === 'unavailable').length} unavailable for extraction
                  </p>
                </div>
                {walkthrough.pages.some(page => page.status === 'pending') && (
                  <button type="button" disabled={isProcessing} onClick={() => void handleRagQuery(undefined, 'Explain every page of this complete document in original order.')}
                    className="px-3 py-2 rounded-lg bg-violet-500/15 border border-violet-400/30 text-violet-100 text-xs font-semibold disabled:opacity-50">
                    {isProcessing ? 'Working…' : `Continue (${walkthrough.pages.find(page => page.status === 'pending')?.citationLabel})`}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {walkthrough.pages.map(page => (
                  <button key={page.pageNumber} type="button" onClick={() => { setActivePageNum(page.pageNumber); }}
                    title={page.note || page.citationLabel}
                    className={`rounded-md border px-2 py-1 text-[10px] font-mono ${page.status === 'complete' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200' : page.status === 'unavailable' ? 'bg-amber-500/10 border-amber-500/30 text-amber-200' : 'bg-slate-950 border-slate-700 text-slate-400'}`}>
                    {page.citationLabel}
                  </button>
                ))}
              </div>
              <div className="max-h-[55vh] overflow-y-auto space-y-4 pr-1">
                {walkthrough.pages.filter(page => page.status !== 'pending').map(page => (
                  <article key={page.pageNumber} className="border-t border-slate-800 pt-3">
                    <h4 className="text-xs font-bold text-cyan-200">{page.citationLabel}{page.title ? ` · ${page.title}` : ''}</h4>
                    {page.answer ? <div className="mt-2 text-xs sm:text-sm text-slate-200 leading-relaxed"><StudyNoteRenderer content={page.answer} /></div>
                      : <p className="mt-2 text-xs text-amber-200">{page.note}</p>}
                    {page.citations.map((citation, index) => <p key={index} className="mt-1 text-[10px] font-mono text-cyan-300">{citation}</p>)}
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Answers Feed */}
          <div className="space-y-4">
            {ragAnswers.map((ans) => (
              <div
                key={ans.id}
                className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3 shadow-md animate-in fade-in duration-200"
              >
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <div className="text-xs font-bold text-cyan-300 flex items-center gap-2">
                    <HelpCircle className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Q: {ans.query}</span>
                  </div>
                  <span className="text-[10px] text-slate-400 font-mono">{ans.timestamp}</span>
                </div>

                {/* Grounded Answer Body */}
                <div className="text-xs sm:text-sm text-slate-200 leading-relaxed font-sans">
                  <StudyNoteRenderer content={ans.answer} />
                </div>
                <MaterialSavePanel key={ans.id} idempotencyKey={`document_${ans.id}`} title={`${ans.query.slice(0, 100)}${ans.query.length > 100 ? '…' : ''}`} subject={selectedDoc?.name || 'Uploaded material'} category="Documents" description={`Document study response for: ${ans.query}`} fileName={`document_answer_${ans.id}.md`} mimeType="text/markdown" content={`# ${ans.query}\n\n${ans.answer}\n\nSources: ${(ans.sources || []).map((source: any) => source.citation || `Page ${source.pageNumber}`).join('; ')}`} />

                {/* Grounded Source Citations */}
                {ans.sources && ans.sources.length > 0 && (
                  <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-2">
                    <span className="text-[10px] uppercase font-mono text-slate-400 font-semibold">
                      Verified Citations:
                    </span>
                    {ans.sources.map((s, idx) => (
                      <span
                        key={idx}
                        onClick={() => setActivePageNum(s.pageNumber)}
                        className="px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-[10px] font-mono text-cyan-300 font-bold hover:bg-cyan-500/20 cursor-pointer transition-colors"
                        title={`Click to jump to ${s.section || `page ${s.pageNumber}`}`}
                      >
                        📄 {s.citation || `[Source: ${s.docTitle} | ${s.section || `Page ${s.pageNumber}`}]`}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

        </div>

      </div>

    </div>
  );
};
