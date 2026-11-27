import React, { useState } from 'react';
import {
  FileText,
  Presentation,
  FileSpreadsheet,
  Save,
  Download,
  Plus,
  Trash2,
  Table,
  Bold,
  Italic,
  List,
  Code,
  Calculator,
  ExternalLink,
  Settings,
  CheckCircle2,
  Share2
} from 'lucide-react';
import { storageService } from '../../services/storage';
import { DocumentItem } from '../../types';

type EditorType = 'word' | 'presentation' | 'spreadsheet' | 'pdf';

interface Slide {
  id: string;
  title: string;
  bullets: string[];
  notes: string;
}

export const DocumentEditor: React.FC = () => {
  const [editorType, setEditorType] = useState<EditorType>('word');
  const [docTitle, setDocTitle] = useState<string>('CSE 223 - Algorithms Laboratory Report');
  const [wordContent, setWordContent] = useState<string>(() => `# Design & Analysis of Algorithms — Laboratory Report
**Author:** ${storageService.getProfile().studentId || 'Student'} · Daffodil International University (DIU CSE)
**Course:** CSE 223 | Semester: Spring 2026

---

## 1. Objective
To analyze the asymptotic bounds and practical implementation invariants of **Dijkstra's Single-Source Shortest Path Algorithm** and **AVL Tree Height Balancing** in C++.

## 2. Experimental Complexity Analysis
| Algorithm | Best Case | Average Case | Worst Case | Space Complexity |
| :--- | :--- | :--- | :--- | :--- |
| **Dijkstra (Min-Heap)** | O((V + E) log V) | O((V + E) log V) | O((V + E) log V) | O(V + E) |
| **AVL Tree Search** | O(1) | O(log N) | O(log N) | O(N) |
| **QuickSort** | O(N log N) | O(N log N) | O(N^2) | O(log N) |

## 3. Mathematical Recurrence Relation
The recurrence relation for Divide-and-Conquer partitions follows:
$$T(N) = 2T(N/2) + \\mathcal{O}(N)$$
By applying Case 2 of the Master Theorem, $T(N) = \\Theta(N \\log N)$.

## 4. Key Observations & Conclusion
- Memory allocation with binary heaps reduces distance update overhead compared to linear adjacency matrix scans.
- Boundary conditions (empty input graph, disconnected components) must be verified before node extraction.`);

  // Presentation slides state
  const [slides, setSlides] = useState<Slide[]>([
    {
      id: 'slide-1',
      title: 'Graph Algorithms & Shortest Path',
      bullets: [
        'Dijkstra Algorithm Mechanics & Non-Negative Edge Constraints',
        'Priority Queue (Min-Heap) Implementation Pattern',
        'Asymptotic Bound: O((V + E) log V)'
      ],
      notes: 'Introduce Dijkstra greedy choice property before proving relaxation invariant.'
    },
    {
      id: 'slide-2',
      title: 'AVL Tree Self-Balancing Invariants',
      bullets: [
        'Balance Factor: Height(Left) - Height(Right) in {-1, 0, 1}',
        'Single Rotations: Left-Left (LL) and Right-Right (RR)',
        'Double Rotations: Left-Right (LR) and Right-Left (RL)'
      ],
      notes: 'Demonstrate tree rotation diagram on whiteboard.'
    }
  ]);
  const [activeSlideIdx, setActiveSlideIdx] = useState<number>(0);

  // Spreadsheet state
  const [sheetData, setSheetData] = useState<string[][]>([
    ['Algorithm', 'Input Size (N)', 'Execution Time (ms)', 'Memory (KB)', 'Status'],
    ['Dijkstra', '10,000', '14.2', '512', 'Passed'],
    ['Bellman-Ford', '10,000', '182.5', '512', 'Passed'],
    ['AVL Tree Insert', '50,000', '8.4', '1,024', 'Passed'],
    ['MergeSort', '100,000', '22.1', '2,048', 'Passed']
  ]);

  // ONLYOFFICE Server Config
  const [showServerModal, setShowServerModal] = useState<boolean>(false);
  const [onlyOfficeUrl, setOnlyOfficeUrl] = useState<string>(
    () => localStorage.getItem('nexora_onlyoffice_url') || ''
  );
  const [saveStatus, setSaveStatus] = useState<string>('');

  const handleSaveToWorkspace = () => {
    let extractedText = '';
    let ext = 'docx';

    if (editorType === 'word') {
      extractedText = wordContent;
      ext = 'docx';
    } else if (editorType === 'presentation') {
      extractedText = slides.map((s, i) => `[Slide ${i + 1}: ${s.title}]\n${s.bullets.join('\n')}\nNotes: ${s.notes}`).join('\n\n');
      ext = 'pptx';
    } else {
      extractedText = sheetData.map((row) => row.join('\t')).join('\n');
      ext = 'xlsx';
    }

    const newDoc: DocumentItem = {
      id: `doc_edit_${Date.now()}`,
      studentId: storageService.getProfile().id,
      name: `${docTitle}.${ext}`,
      size: extractedText.length,
      type: ext,
      pageCount: editorType === 'presentation' ? slides.length : 1,
      pages: [
        {
          pageNumber: 1,
          title: docTitle,
          text: extractedText
        }
      ],
      extractedText,
      uploadedAt: new Date().toISOString()
    };

    storageService.addDocument(newDoc);
    setSaveStatus('Saved to Student Workspace!');
    setTimeout(() => setSaveStatus(''), 2500);
  };

  const handleDownload = () => {
    let content = '';
    let mime = 'text/plain';
    let fileExt = 'txt';

    if (editorType === 'word') {
      content = wordContent;
      mime = 'application/msword';
      fileExt = 'doc';
    } else if (editorType === 'presentation') {
      content = JSON.stringify(slides, null, 2);
      mime = 'application/json';
      fileExt = 'json';
    } else {
      content = sheetData.map((row) => row.map((c) => `"${c}"`).join(',')).join('\n');
      mime = 'text/csv';
      fileExt = 'csv';
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${docTitle.replace(/\s+/g, '_')}.${fileExt}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      
      {/* Top Banner & Suite Switcher */}
      <div className="p-6 sm:p-8 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl backdrop-blur-md flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 text-[11px] font-mono font-bold uppercase">
              ONLYOFFICE & Cloud Document Suite
            </span>
            <span className="text-xs text-slate-400">· DOCX, PPTX, XLSX, PDF</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white">
            Integrated Document & Presentation Studio
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
            Create and edit laboratory reports, presentation slide decks, and benchmark spreadsheets with full formatting, tables, formula notations, and cloud storage.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowServerModal(true)}
            className="p-2.5 rounded-2xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
            title="Configure ONLYOFFICE Document Server"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            onClick={handleSaveToWorkspace}
            className="px-4 py-2.5 rounded-2xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs inline-flex items-center gap-2 shadow-md cursor-pointer transition-transform active:scale-95"
          >
            <Save className="w-4 h-4" />
            <span>Save to Workspace</span>
          </button>
        </div>
      </div>

      {saveStatus && (
        <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4" />
          <span>{saveStatus}</span>
        </div>
      )}

      {/* Editor Applet Selector Tabs */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-slate-900 border border-slate-800 text-xs font-semibold">
          {[
            { id: 'word', label: 'Document Editor (DOCX)', icon: FileText },
            { id: 'presentation', label: 'Slide Deck (PPTX)', icon: Presentation },
            { id: 'spreadsheet', label: 'Spreadsheet (XLSX)', icon: FileSpreadsheet }
          ].map((app) => {
            const Icon = app.icon;
            const isActive = editorType === app.id;
            return (
              <button
                key={app.id}
                onClick={() => setEditorType(app.id as EditorType)}
                className={`px-4 py-2 rounded-xl inline-flex items-center gap-2 transition-all cursor-pointer ${
                  isActive
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{app.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleDownload}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            <span>Export File</span>
          </button>
        </div>
      </div>

      {/* Document Title Header Bar */}
      <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1">
          <span className="text-xs text-slate-400 font-mono">Title:</span>
          <input
            type="text"
            value={docTitle}
            onChange={(e) => setDocTitle(e.target.value)}
            className="bg-transparent border-none text-white font-bold text-sm outline-none flex-1 focus:ring-1 focus:ring-cyan-500 rounded px-1"
          />
        </div>
      </div>

      {/* Workspace Display */}
      {editorType === 'word' && (
        <div className="rounded-3xl border border-slate-800 bg-slate-900/90 overflow-hidden shadow-xl">
          {/* Quick Word Toolbar */}
          <div className="p-3 bg-slate-950/80 border-b border-slate-800 flex items-center gap-2 text-xs text-slate-400 overflow-x-auto">
            <span className="font-mono text-cyan-400 font-bold mr-2">Markdown / Rich Formatter:</span>
            <button
              onClick={() => setWordContent((prev) => prev + '\n\n**Bold Statement**')}
              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:text-white"
              title="Add Bold"
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setWordContent((prev) => prev + '\n\n*Italic Note*')}
              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:text-white"
              title="Add Italic"
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setWordContent((prev) => prev + '\n\n| Item | Complexity | Status |\n| :--- | :--- | :--- |\n| Binary Search | O(log N) | Verified |')}
              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:text-white"
              title="Insert Table"
            >
              <Table className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setWordContent((prev) => prev + '\n\n```cpp\n// C++ Implementation\n#include <vector>\n```')}
              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:text-white"
              title="Insert Code Block"
            >
              <Code className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setWordContent((prev) => prev + '\n\n$$T(N) = 2T(N/2) + O(N)$$')}
              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:text-white"
              title="Insert Math Formula"
            >
              <Calculator className="w-3.5 h-3.5" />
            </button>
          </div>

          <textarea
            rows={22}
            value={wordContent}
            onChange={(e) => setWordContent(e.target.value)}
            className="w-full p-6 bg-slate-950/70 border-none text-slate-100 font-mono text-xs sm:text-sm leading-relaxed outline-none resize-none"
          />
        </div>
      )}

      {editorType === 'presentation' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {/* Slides List (Col 4) */}
          <div className="md:col-span-4 p-4 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-300 pb-2 border-b border-slate-800">
              <span>Slides ({slides.length})</span>
              <button
                onClick={() => {
                  const newSlide: Slide = {
                    id: `slide_${Date.now()}`,
                    title: `Slide ${slides.length + 1}: Topic`,
                    bullets: ['Point 1', 'Point 2'],
                    notes: ''
                  };
                  setSlides([...slides, newSlide]);
                  setActiveSlideIdx(slides.length);
                }}
                className="p-1 rounded-lg bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Add Slide</span>
              </button>
            </div>

            <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
              {slides.map((s, idx) => (
                <div
                  key={s.id}
                  onClick={() => setActiveSlideIdx(idx)}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                    idx === activeSlideIdx
                      ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-300 shadow-sm'
                      : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:bg-slate-950'
                  }`}
                >
                  <div className="truncate text-xs font-bold">
                    <span className="font-mono text-slate-400 mr-2">{idx + 1}.</span>
                    {s.title}
                  </div>
                  {slides.length > 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setSlides(slides.filter((_, i) => i !== idx));
                        setActiveSlideIdx(0);
                      }}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Active Slide Canvas & Editor (Col 8) */}
          <div className="md:col-span-8 p-6 sm:p-8 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-6 shadow-xl">
            {slides[activeSlideIdx] && (
              <>
                <div className="space-y-2">
                  <label className="text-[11px] font-mono uppercase text-slate-400">Slide Heading:</label>
                  <input
                    type="text"
                    value={slides[activeSlideIdx].title}
                    onChange={(e) => {
                      const updated = [...slides];
                      updated[activeSlideIdx].title = e.target.value;
                      setSlides(updated);
                    }}
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl p-3 text-base font-bold text-white outline-none focus:border-cyan-400"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-[11px] font-mono uppercase text-slate-400">Bullet Points (One per line):</label>
                  <textarea
                    rows={6}
                    value={slides[activeSlideIdx].bullets.join('\n')}
                    onChange={(e) => {
                      const updated = [...slides];
                      updated[activeSlideIdx].bullets = e.target.value.split('\n');
                      setSlides(updated);
                    }}
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl p-3 text-xs sm:text-sm text-slate-200 outline-none focus:border-cyan-400 font-mono leading-relaxed resize-none"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-[11px] font-mono uppercase text-slate-400">Speaker Lecture Notes:</label>
                  <input
                    type="text"
                    value={slides[activeSlideIdx].notes}
                    onChange={(e) => {
                      const updated = [...slides];
                      updated[activeSlideIdx].notes = e.target.value;
                      setSlides(updated);
                    }}
                    placeholder="Speaking reminders for presentation defense..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl p-3 text-xs text-slate-300 outline-none focus:border-cyan-400"
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {editorType === 'spreadsheet' && (
        <div className="p-4 sm:p-6 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl overflow-x-auto">
          <div className="flex items-center justify-between pb-3 text-xs font-semibold text-slate-300">
            <span>Benchmark Data Matrix (XLSX Compatible)</span>
            <button
              onClick={() => {
                const newRow = new Array(sheetData[0].length).fill('0');
                setSheetData([...sheetData, newRow]);
              }}
              className="px-3 py-1 rounded-lg bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 cursor-pointer"
            >
              + Add Row
            </button>
          </div>

          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/80">
                {sheetData[0].map((header, cIdx) => (
                  <th key={cIdx} className="p-2.5 font-bold font-mono text-cyan-300 border border-slate-800">
                    <input
                      type="text"
                      value={header}
                      onChange={(e) => {
                        const updated = [...sheetData];
                        updated[0][cIdx] = e.target.value;
                        setSheetData(updated);
                      }}
                      className="bg-transparent font-bold outline-none w-full text-cyan-300"
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheetData.slice(1).map((row, rIdx) => (
                <tr key={rIdx} className="border-b border-slate-800/80 hover:bg-slate-950/40">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="p-2 border border-slate-800/80 font-mono">
                      <input
                        type="text"
                        value={cell}
                        onChange={(e) => {
                          const updated = [...sheetData];
                          updated[rIdx + 1][cIdx] = e.target.value;
                          setSheetData(updated);
                        }}
                        className="bg-transparent text-slate-200 outline-none w-full"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ONLYOFFICE Document Server Config Modal */}
      {showServerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-3 [padding-top:max(.75rem,env(safe-area-inset-top))] [padding-bottom:max(.75rem,env(safe-area-inset-bottom))] bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-150">
          <div className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl border border-slate-800 bg-slate-900 p-4 text-slate-100 shadow-2xl sm:p-6">
            <h3 className="font-bold text-white text-base">ONLYOFFICE Community Server Config</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              If your university or institution hosts a dedicated ONLYOFFICE Document Server, enter its public API endpoint below to embed real-time co-authoring.
            </p>

            <div>
              <label className="block text-slate-400 text-xs mb-1">Document Server Endpoint:</label>
              <input
                type="text"
                value={onlyOfficeUrl}
                onChange={(e) => setOnlyOfficeUrl(e.target.value)}
                placeholder="https://documentserver.diu.edu.bd/web-apps/apps/api/documents/api.js"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-cyan-400 font-mono"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setShowServerModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-950 border border-slate-800 text-slate-300 text-xs font-semibold"
              >
                Close
              </button>
              <button
                onClick={() => {
                  localStorage.setItem('nexora_onlyoffice_url', onlyOfficeUrl);
                  setShowServerModal(false);
                }}
                className="px-5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold"
              >
                Save Server Config
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
