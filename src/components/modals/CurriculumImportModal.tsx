import React, { useState } from 'react';
import { Course } from '../../types';
import { X, Plus, Upload, Check } from 'lucide-react';

interface CurriculumImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (newCourses: Course[]) => void;
  existingCourses: Course[];
}

export const CurriculumImportModal: React.FC<CurriculumImportModalProps> = ({
  isOpen,
  onClose,
  onImport,
  existingCourses
}) => {
  const [tab, setTab] = useState<'create' | 'json'>('create');
  const [courseCode, setCourseCode] = useState('');
  const [courseTitle, setCourseTitle] = useState('');
  const [credits, setCredits] = useState<number>(3);
  const [semester, setSemester] = useState('Semester 3');
  const [category, setCategory] = useState<'Core' | 'Major Elective' | 'Mathematics' | 'Basic Science' | 'General'>('Core');
  const [description, setDescription] = useState('');
  const [rawChapters, setRawChapters] = useState('Chapter 1: Foundations\n- Concept 1\n- Concept 2\n\nChapter 2: Core Applications\n- Topic A\n- Topic B');
  const [jsonInput, setJsonInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const handleCreateCourse = () => {
    if (!courseCode.trim() || !courseTitle.trim()) {
      setErrorMsg('Course code and course title are required.');
      return;
    }

    // Parse chapters and topics from structured text
    const lines = rawChapters.split('\n').map((l) => l.trim()).filter(Boolean);
    const chapters: any[] = [];
    let currentChapter: any = null;

    lines.forEach((line, idx) => {
      if (line.startsWith('Chapter') || line.endsWith(':')) {
        currentChapter = {
          id: `custom-ch-${Date.now()}-${idx}`,
          title: line.replace(/:$/, ''),
          topics: []
        };
        chapters.push(currentChapter);
      } else {
        const topicTitle = line.replace(/^-\s*/, '');
        if (!currentChapter) {
          currentChapter = {
            id: `custom-ch-${Date.now()}-0`,
            title: 'General Curriculum Outline',
            topics: []
          };
          chapters.push(currentChapter);
        }
        currentChapter.topics.push({
          id: `custom-t-${Date.now()}-${idx}`,
          title: topicTitle,
          completed: false
        });
      }
    });

    const newCourse: Course = {
      id: `custom-crs-${Date.now()}`,
      code: courseCode.trim().toUpperCase(),
      title: courseTitle.trim(),
      credits: Number(credits) || 3,
      semester,
      category,
      description: description.trim() || 'Custom academic course plan added by student.',
      isEnrolled: true,
      chapters: chapters.length > 0 ? chapters : [
        {
          id: `custom-ch-${Date.now()}`,
          title: 'Unit 1: Overview & Theory',
          topics: [{ id: `custom-t-1`, title: 'Syllabus Review & Key Definitions', completed: false }]
        }
      ]
    };

    onImport([...existingCourses, newCourse]);
    onClose();
  };

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(jsonInput);
      if (Array.isArray(parsed)) {
        onImport([...existingCourses, ...parsed]);
      } else if (parsed && parsed.code && parsed.title) {
        onImport([...existingCourses, parsed]);
      } else {
        throw new Error('JSON must be a Course object or Course array.');
      }
      onClose();
    } catch (e: any) {
      setErrorMsg(e.message || 'Invalid JSON format.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-3 [padding-top:max(.75rem,env(safe-area-inset-top))] [padding-bottom:max(.75rem,env(safe-area-inset-bottom))] bg-slate-950/80 backdrop-blur-sm">
      <div className="relative my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-slate-800 bg-slate-900 p-4 text-slate-100 shadow-2xl sm:p-6">
        
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div>
            <h3 className="text-base font-bold text-white">Curriculum Setup & Import</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Add verified DIU CSE course outlines or import custom academic syllabus data
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab switch */}
        <div className="flex items-center gap-2 mt-4 p-1 bg-slate-950 rounded-lg text-xs font-medium">
          <button
            onClick={() => { setTab('create'); setErrorMsg(''); }}
            className={`flex-1 py-1.5 rounded-md transition-colors cursor-pointer ${
              tab === 'create' ? 'bg-slate-800 text-white font-semibold' : 'text-slate-400 hover:text-white'
            }`}
          >
            Create Course
          </button>
          <button
            onClick={() => { setTab('json'); setErrorMsg(''); }}
            className={`flex-1 py-1.5 rounded-md transition-colors cursor-pointer ${
              tab === 'json' ? 'bg-slate-800 text-white font-semibold' : 'text-slate-400 hover:text-white'
            }`}
          >
            Import JSON Syllabus
          </button>
        </div>

        {errorMsg && (
          <div className="mt-3 p-2 bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs rounded-lg">
            {errorMsg}
          </div>
        )}

        {/* Content */}
        <div className="py-4 space-y-3.5 max-h-[60vh] overflow-y-auto pr-1">
          {tab === 'create' ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Course Code *</label>
                  <input
                    type="text"
                    placeholder="e.g. CSE 323"
                    value={courseCode}
                    onChange={(e) => setCourseCode(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Credits</label>
                  <input
                    type="number"
                    min="1"
                    max="6"
                    value={credits}
                    onChange={(e) => setCredits(Number(e.target.value))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Course Title *</label>
                <input
                  type="text"
                  placeholder="e.g. Computer Graphics & Visualization"
                  value={courseTitle}
                  onChange={(e) => setCourseTitle(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Semester</label>
                  <select
                    value={semester}
                    onChange={(e) => setSemester(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
                  >
                    <option value="Semester 1">Semester 1</option>
                    <option value="Semester 2">Semester 2</option>
                    <option value="Semester 3">Semester 3</option>
                    <option value="Semester 4">Semester 4</option>
                    <option value="Semester 5">Semester 5</option>
                    <option value="Semester 6">Semester 6</option>
                    <option value="Semester 7">Semester 7</option>
                    <option value="Semester 8">Semester 8</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as any)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
                  >
                    <option value="Core">Core</option>
                    <option value="Major Elective">Major Elective</option>
                    <option value="Mathematics">Mathematics</option>
                    <option value="Basic Science">Basic Science</option>
                    <option value="General">General</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Outline (Chapters & Topics)</label>
                <textarea
                  rows={4}
                  value={rawChapters}
                  onChange={(e) => setRawChapters(e.target.value)}
                  placeholder="Chapter 1: Title\n- Topic 1\n- Topic 2"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs text-slate-200 font-mono"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Prefix chapters with "Chapter [N]:" and topics with "- Topic name".
                </p>
              </div>
            </>
          ) : (
            <div>
              <label className="text-xs text-slate-400 block mb-1">Paste Course JSON Outline</label>
              <textarea
                rows={8}
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                placeholder='[{"code":"CSE 411","title":"Artificial Intelligence","credits":3,"chapters":[...]}]'
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs text-cyan-300 font-mono"
              />
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={tab === 'create' ? handleCreateCourse : handleImportJson}
            className="px-4 py-2 text-xs font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>Save Course</span>
          </button>
        </div>

      </div>
    </div>
  );
};
