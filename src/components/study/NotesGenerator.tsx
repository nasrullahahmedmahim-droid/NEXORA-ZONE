import React, { useState } from 'react';
import { StudyNote, DocumentItem } from '../../types';
import { storageService } from '../../services/storage';
import { apiService } from '../../services/api';
import { DocumentSourcePicker } from './DocumentSourcePicker';
import { StudyNoteRenderer } from './StudyNoteRenderer';
import { learningIntelligence } from '../../services/learningIntelligence';
import { getStudyAiContext } from '../../services/studyAiContext';
import { MaterialSavePanel } from './MaterialSavePanel';
import { formatStudyNoteExport, studyMaterialMarkdownFilename } from '../../services/studyMaterialExport';
import { StudyJobActivity, useStudyJobs } from '../../services/useStudyJobs';
import type { PersistentStudyJob } from '../../services/api';
import {
  FileText,
  Plus,
  Trash2,
  Edit3,
  Save,
  Sparkles,
  Copy,
  Check,
  RefreshCw,
  Download,
  Printer,
  Table,
  Calculator,
  List,
  BookOpen,
  Award,
  Layers
} from 'lucide-react';

type NoteFormat = 'revision' | 'detailed' | 'bullet' | 'definitions' | 'formula' | 'tables' | 'exam';

export const NotesGenerator: React.FC = () => {
  const [notes, setNotes] = useState<StudyNote[]>(storageService.getNotes());
  const [selectedNoteId, setSelectedNoteId] = useState<string>(notes[0]?.id || '');
  const subject = 'Uploaded material';
  const [topic, setTopic] = useState<string>('');
  const [format, setFormat] = useState<NoteFormat>('detailed');
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [editTitle, setEditTitle] = useState<string>('');
  const [editContent, setEditContent] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  const [documents, setDocuments] = useState<DocumentItem[]>(storageService.getDocuments());
  const [generationError, setGenerationError] = useState('');
  const selectedNote = notes.find((n) => n.id === selectedNoteId) || notes[0];
  const studyJobs = useStudyJobs('notes', (job: PersistentStudyJob) => {
    const content = job.result_data?.content;
    if (typeof content !== 'string' || !content.trim()) return;
    const input = job.input_data || {};
    const noteTopic = String(input.topic || 'Uploaded chapter');
    const restored: StudyNote = {
      id: job.id, title: `${noteTopic} (${String(input.format || 'detailed').toUpperCase()})`,
      subject: String(input.subject || 'Uploaded material'), topic: noteTopic,
      format: (input.format || 'detailed') as NoteFormat, content,
      createdAt: job.created_at, updatedAt: job.completed_at || job.updated_at,
      sourceDocumentId: Array.isArray(job.document_ids) ? job.document_ids[0] : undefined
    };
    setNotes((current) => {
      if (current.some((note) => note.id === restored.id)) return current;
      const next = [restored, ...current];
      storageService.saveNotes(next);
      return next;
    });
    setSelectedNoteId(job.id);
  });

  const handleGenerate = async () => {
    if ((!topic.trim() && !selectedDocId) || isGenerating) {
      setGenerationError('Add a document or enter a topic to generate notes.');
      return;
    }
    setIsGenerating(true);
    setGenerationError('');

    try {
      let sourceText = '';
      if (selectedDocId) {
        const doc = documents.find((d) => d.id === selectedDocId);
        if (doc) sourceText = doc.extractedText;
      }

      const sourceDoc = documents.find((d) => d.id === selectedDocId);
      const noteTopic = topic.trim() || sourceDoc?.name.replace(/\.[^.]+$/, '') || 'Uploaded chapter';
      const academicContext = getStudyAiContext(noteTopic);
      const content = await apiService.generateNotes({
        subject: sourceDoc ? 'Uploaded material' : subject,
        topic: noteTopic,
        format,
        sourceText: sourceText || undefined,
        sourceDocumentId: sourceDoc?.id,
        academicContext
      });

      const newNote: StudyNote = {
        id: `note_${Date.now()}`,
        title: `${noteTopic} (${format.toUpperCase()})`,
        subject: sourceDoc ? 'Uploaded material' : subject,
        topic: noteTopic,
        format,
        content,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        sourceDocumentId: selectedDocId || undefined
      };

      const updated = [newNote, ...notes];
      setNotes(updated);
      storageService.saveNotes(updated);
      setSelectedNoteId(newNote.id);
      setIsEditing(false);
      learningIntelligence.recordEvent({ studentId: storageService.getProfile().id, eventType: 'note_generated', module: 'notes', relatedResourceId: newNote.id, metadata: { format, sourceDocument: sourceDoc?.id || '' } });
    } catch (e) {
      console.error(e);
      setGenerationError(e instanceof Error ? e.message : 'Note generation failed. Please try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleStartEdit = () => {
    if (!selectedNote) return;
    setEditTitle(selectedNote.title);
    setEditContent(selectedNote.content);
    setIsEditing(true);
  };

  const handleSaveEdit = () => {
    if (!selectedNote) return;
    const updated = notes.map((n) => {
      if (n.id !== selectedNote.id) return n;
      return {
        ...n,
        title: editTitle.trim() || n.title,
        content: editContent,
        updatedAt: new Date().toISOString()
      };
    });
    setNotes(updated);
    storageService.saveNotes(updated);
    setIsEditing(false);
  };

  const handleDelete = (id: string) => {
    const updated = notes.filter((n) => n.id !== id);
    setNotes(updated);
    storageService.saveNotes(updated);
    if (selectedNoteId === id) {
      setSelectedNoteId(updated[0]?.id || '');
    }
  };

  const copyContent = () => {
    if (!selectedNote) return;
    navigator.clipboard.writeText(selectedNote.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadMarkdown = () => {
    if (!selectedNote) return;
    const blob = new Blob([selectedNote.content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedNote.title.replace(/\s+/g, '_')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadDocx = () => {
    if (!selectedNote) return;
    const currentProfile = storageService.getProfile();
    const departmentName = storageService.getAcademicProfile(currentProfile.id)?.departmentName || currentProfile.department || 'DIU';
    // Word-compatible HTML formatted blob
    const htmlContent = `
      <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
      <head><title>${selectedNote.title}</title>
      <style>body { font-family: Calibri, sans-serif; line-height: 1.6; } h1, h2, h3 { color: #003366; } pre { background: #f4f4f4; padding: 8px; }</style>
      </head>
      <body>
      <h1>${selectedNote.title}</h1>
      <p><b>Subject:</b> ${selectedNote.subject} | <b>Department:</b> Daffodil International University ${departmentName}</p>
      <hr/>
      <pre style="white-space: pre-wrap;">${selectedNote.content.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>
      </body>
      </html>
    `;
    const blob = new Blob([htmlContent], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedNote.title.replace(/\s+/g, '_')}.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printPdf = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      
      {/* Top Banner & Multi-Format Generator */}
      <div className="p-6 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl backdrop-blur-md space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 text-[11px] font-mono font-bold uppercase">
                AI Structured Lecture Notes
              </span>
              <span className="text-xs text-slate-400">· PDF / DOCX Exportable</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-white">
              AI Notes & Study Sheets Generator
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-xl">
              Synthesize detailed chapter lectures, formula cheat-sheets, comparison tables, and exam-focused revision summaries from your syllabus or uploaded materials.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                const blankNote: StudyNote = {
                  id: `note_blank_${Date.now()}`,
                  title: 'New Study Note',
                  subject,
                  topic: 'Custom Topic',
                  format: 'detailed',
                  content: '# New Lecture Note\n\nWrite your concepts, proofs, and definitions here...',
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString()
                };
                setNotes([blankNote, ...notes]);
                setSelectedNoteId(blankNote.id);
                setEditTitle(blankNote.title);
                setEditContent(blankNote.content);
                setIsEditing(true);
              }}
              className="px-4 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-cyan-400" />
              <span>Blank Note</span>
            </button>
          </div>
        </div>

        {/* 8 Specialized Format Selectors */}
        <div className="space-y-2">
          <label className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Note Format & Structure:
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 text-xs">
            {[
              { id: 'detailed', label: 'Detailed Chapter', icon: BookOpen },
              { id: 'revision', label: 'Short Revision', icon: Sparkles },
              { id: 'bullet', label: 'Bullet Points', icon: List },
              { id: 'definitions', label: 'Definitions', icon: FileText },
              { id: 'formula', label: 'Formula Sheet', icon: Calculator },
              { id: 'tables', label: 'Comparison Tables', icon: Table },
              { id: 'exam', label: 'Exam Focus', icon: Award }
            ].map((fmt) => {
              const Icon = fmt.icon;
              const isActive = format === fmt.id;
              return (
                <button
                  key={fmt.id}
                  onClick={() => setFormat(fmt.id as NoteFormat)}
                  className={`p-2.5 rounded-xl border flex flex-col items-center justify-center gap-1.5 text-center transition-all cursor-pointer ${
                    isActive
                      ? 'bg-cyan-500/10 border-cyan-500/50 text-cyan-300 font-bold shadow-sm'
                      : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white hover:bg-slate-950'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-[11px]">{fmt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <StudyJobActivity jobs={studyJobs.jobs} error={studyJobs.error} retry={studyJobs.retry} cancel={studyJobs.cancel} />
        {generationError && <p role="alert" className="text-sm text-rose-300">{generationError}</p>}
        {isGenerating && <p role="status" className="text-xs text-cyan-200">Creating {format === 'formula' ? 'a formula sheet with symbol explanations' : format === 'tables' ? 'structured comparison tables' : format === 'definitions' ? 'a glossary of source terms' : `${format} notes`} from the selected source…</p>}
        {/* Generator Inputs Strip */}
        <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Optional topic focus (or generate from the full document)..."
              className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-slate-200 placeholder-slate-400 outline-none flex-1 min-w-[200px]"
            />

            <DocumentSourcePicker documents={documents} selectedDocId={selectedDocId} onSelect={setSelectedDocId} onDocumentsChange={setDocuments} />
          </div>

          <button
            onClick={handleGenerate}
            disabled={isGenerating || (!topic.trim() && !selectedDocId)}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-slate-950 font-bold inline-flex items-center gap-2 shadow-md transition-transform active:scale-95 cursor-pointer disabled:opacity-50"
          >
            {isGenerating ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>Generate Notes</span>
          </button>
        </div>
      </div>

      {selectedNote && <MaterialSavePanel key={selectedNote.id} idempotencyKey={`note_${selectedNote.id}`} title={selectedNote.title} subject={selectedNote.subject} category={selectedNote.format === 'formula' ? 'Cheat Sheets' : 'Notes'} description={`Created ${selectedNote.format} notes for ${selectedNote.topic}.`} fileName={studyMaterialMarkdownFilename(selectedNote.title, selectedNote.format === 'formula' ? 'Cheat_Sheet' : 'AI_Notes')} mimeType="text/markdown; charset=utf-8" content={formatStudyNoteExport({ title: selectedNote.title, subject: selectedNote.subject, topic: selectedNote.topic, content: selectedNote.content })} />}

      {/* Split Grid: Left Notes Library / Right Editor & Reader */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* Left: Notes Drawer (Col 4) */}
        <div className="lg:col-span-4 space-y-3 p-4 rounded-3xl bg-slate-900/90 border border-slate-800">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-300 pb-2 border-b border-slate-800">
            <span>My Notes ({notes.length})</span>
            <span className="text-[11px] text-cyan-400 font-mono">DIU Study Vault</span>
          </div>

          <div className="space-y-2 max-h-[550px] overflow-y-auto pr-1">
            {notes.map((note) => {
              const isSelected = note.id === selectedNote?.id;
              return (
                <div
                  key={note.id}
                  onClick={() => {
                    setSelectedNoteId(note.id);
                    setIsEditing(false);
                  }}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'bg-cyan-500/10 border-cyan-500/40 shadow-sm'
                      : 'bg-slate-950/60 border-slate-800 hover:bg-slate-950'
                  }`}
                >
                  <div className="overflow-hidden space-y-0.5">
                    <div className={`text-xs font-bold truncate ${isSelected ? 'text-cyan-300' : 'text-white'}`}>
                      {note.title}
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono flex items-center gap-1.5">
                      <span className="text-cyan-400 font-semibold">{note.subject}</span>
                      <span>·</span>
                      <span className="uppercase">{note.format}</span>
                    </div>
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(note.id);
                    }}
                    className="p-1 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer shrink-0"
                    title="Delete note"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Active Note Reader & Editor (Col 8) */}
        <div className="lg:col-span-8 p-6 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-4 shadow-xl">
          {selectedNote ? (
            <>
              {/* Header Actions Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  {isEditing ? (
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="text-lg font-bold bg-slate-950 border border-slate-700 rounded-xl px-3 py-1 text-white outline-none"
                    />
                  ) : (
                    <h3 className="text-lg font-bold text-white">
                      {selectedNote.title}
                    </h3>
                  )}
                  <div className="flex items-center gap-2 text-xs text-slate-400 font-mono mt-0.5">
                    <span className="text-cyan-400 font-semibold">{selectedNote.subject}</span>
                    <span>·</span>
                    <span>{new Date(selectedNote.updatedAt).toLocaleDateString()}</span>
                  </div>
                </div>

                {/* Toolbar */}
                <div className="flex items-center gap-2">
                  {isEditing ? (
                    <button
                      onClick={handleSaveEdit}
                      className="px-3.5 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Save Changes</span>
                    </button>
                  ) : (
                    <button
                      onClick={handleStartEdit}
                      className="p-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition-colors cursor-pointer"
                      title="Edit note"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    onClick={copyContent}
                    className="p-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-cyan-400 transition-colors cursor-pointer"
                    title="Copy Markdown"
                  >
                    {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  </button>

                  <button
                    onClick={downloadMarkdown}
                    className="p-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-cyan-400 transition-colors cursor-pointer"
                    title="Download Markdown (.md)"
                  >
                    <Download className="w-4 h-4" />
                  </button>

                  <button
                    onClick={downloadDocx}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs text-slate-300 hover:text-cyan-400 font-mono font-semibold cursor-pointer"
                    title="Export as Microsoft Word (.doc)"
                  >
                    DOCX
                  </button>

                  <button
                    onClick={printPdf}
                    className="p-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-cyan-400 transition-colors cursor-pointer"
                    title="Print / Save PDF"
                  >
                    <Printer className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Note Content Viewport */}
              {isEditing ? (
                <textarea
                  rows={20}
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl p-4 text-xs sm:text-sm text-slate-200 font-mono outline-none focus:border-cyan-400 resize-none leading-relaxed"
                />
              ) : (
                <div className="p-6 rounded-2xl bg-slate-950/70 border border-slate-800/80 text-xs sm:text-sm text-slate-200 leading-relaxed font-sans max-h-[580px] overflow-y-auto">
                  <StudyNoteRenderer content={selectedNote.content} />
                </div>
              )}
            </>
          ) : (
            <div className="p-12 text-center text-slate-400 text-xs">
              No note selected. Generate a note above or choose from your library.
            </div>
          )}
        </div>

      </div>

    </div>
  );
};
