import React, { useState } from 'react';
import { Course, CourseTopic } from '../../types';
import { CheckCircle2, Circle, ChevronDown, ChevronRight, Plus, FileEdit, UploadCloud, BookOpen } from 'lucide-react';

interface SyllabusTrackerProps {
  courses: Course[];
  onUpdateCourses: (courses: Course[]) => void;
  onOpenImportModal: () => void;
  onSelectCourseForStudy?: (course: Course) => void;
}

export const SyllabusTracker: React.FC<SyllabusTrackerProps> = ({
  courses,
  onUpdateCourses,
  onOpenImportModal,
  onSelectCourseForStudy
}) => {
  const [selectedCourseId, setSelectedCourseId] = useState<string>(courses[0]?.id || '');
  const [expandedChapterIds, setExpandedChapterIds] = useState<Record<string, boolean>>({
    'c112-ch1': true,
    'c212-ch1': true,
    'c223-ch1': true
  });
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string>('');

  const selectedCourse = courses.find((c) => c.id === selectedCourseId) || courses[0];

  // Calculate stats
  const enrolledCourses = courses.filter((c) => c.isEnrolled);
  const allTopics: CourseTopic[] = enrolledCourses.flatMap((c) =>
    c.chapters.flatMap((ch) => ch.topics)
  );
  const totalTopicsCount = allTopics.length;
  const completedTopicsCount = allTopics.filter((t) => t.completed).length;
  const overallProgressPercent = totalTopicsCount > 0
    ? Math.round((completedTopicsCount / totalTopicsCount) * 100)
    : 0;

  const getCourseProgress = (course: Course): number => {
    const topics = course.chapters.flatMap((ch) => ch.topics);
    if (topics.length === 0) return 0;
    const done = topics.filter((t) => t.completed).length;
    return Math.round((done / topics.length) * 100);
  };

  const toggleTopicCompletion = (courseId: string, chapterId: string, topicId: string) => {
    const updated = courses.map((course) => {
      if (course.id !== courseId) return course;
      return {
        ...course,
        chapters: course.chapters.map((ch) => {
          if (ch.id !== chapterId) return ch;
          return {
            ...ch,
            topics: ch.topics.map((top) => {
              if (top.id !== topicId) return top;
              return {
                ...top,
                completed: !top.completed,
                lastReviewed: !top.completed ? new Date().toISOString() : top.lastReviewed
              };
            })
          };
        })
      };
    });
    onUpdateCourses(updated);
  };

  const saveTopicNote = (courseId: string, chapterId: string, topicId: string) => {
    const updated = courses.map((course) => {
      if (course.id !== courseId) return course;
      return {
        ...course,
        chapters: course.chapters.map((ch) => {
          if (ch.id !== chapterId) return ch;
          return {
            ...ch,
            topics: ch.topics.map((top) => {
              if (top.id !== topicId) return top;
              return { ...top, notes: noteDraft };
            })
          };
        })
      };
    });
    onUpdateCourses(updated);
    setEditingTopicId(null);
    setNoteDraft('');
  };

  const toggleCourseEnrollment = (courseId: string) => {
    const updated = courses.map((c) => (c.id === courseId ? { ...c, isEnrolled: !c.isEnrolled } : c));
    onUpdateCourses(updated);
  };

  const toggleChapter = (chapterId: string) => {
    setExpandedChapterIds((prev) => ({
      ...prev,
      [chapterId]: !prev[chapterId]
    }));
  };

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-sm">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-800 gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-slate-100 text-base">DIU CSE Syllabus Tracker</h3>
            <span className="text-[11px] text-slate-400">Sample Outline Model</span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Track chapters, completed competencies, and personal revision notes.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onOpenImportModal}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-lg text-xs font-medium text-slate-300 transition-colors cursor-pointer"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>Import / Custom Outline</span>
          </button>
        </div>
      </div>

      {/* Overall Progress Bar Strip */}
      <div className="mt-4 p-4 bg-slate-950/70 rounded-xl border border-slate-800/80">
        <div className="flex items-center justify-between text-xs mb-2">
          <span className="text-slate-300 font-medium">Overall Curriculum Completion</span>
          <span className="font-mono tabular-nums text-cyan-400 font-bold">
            {completedTopicsCount} / {totalTopicsCount} Topics ({overallProgressPercent}%)
          </span>
        </div>
        <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
          <div
            className="bg-gradient-to-r from-cyan-500 to-indigo-500 h-full transition-all duration-300"
            style={{ width: `${overallProgressPercent}%` }}
          />
        </div>
      </div>

      {/* Main Grid: Course List on Left, Chapters/Topics on Right */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Course Navigation List */}
        <div className="lg:col-span-4 space-y-2">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
            Courses ({courses.length})
          </div>

          <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
            {courses.map((course) => {
              const progress = getCourseProgress(course);
              const isSelected = course.id === selectedCourseId;
              return (
                <div
                  key={course.id}
                  onClick={() => setSelectedCourseId(course.id)}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-cyan-950/30 border-cyan-500/40'
                      : 'bg-slate-950/60 border-slate-800/80 hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-xs text-cyan-300">{course.code}</span>
                    <span className="text-[11px] text-slate-400 font-mono tabular-nums">{progress}%</span>
                  </div>
                  <h4 className="text-xs font-semibold text-slate-100 mt-1 line-clamp-1">{course.title}</h4>
                  
                  <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-800/60 text-[11px] text-slate-400">
                    <span>{course.semester} · {course.credits} Cr</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleCourseEnrollment(course.id);
                      }}
                      className={`text-[10px] font-medium px-2 py-0.5 rounded cursor-pointer ${
                        course.isEnrolled
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {course.isEnrolled ? 'Enrolled' : 'Add to Plan'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Selected Course Topics Detail View */}
        <div className="lg:col-span-8 bg-slate-950/60 border border-slate-800/80 rounded-xl p-5">
          {selectedCourse ? (
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-800 gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-cyan-400 font-bold text-sm">{selectedCourse.code}</span>
                    <span className="text-slate-400 text-xs">· {selectedCourse.semester}</span>
                    <span className="text-slate-400 text-xs">· {selectedCourse.category}</span>
                  </div>
                  <h3 className="font-bold text-slate-100 text-base mt-0.5">{selectedCourse.title}</h3>
                </div>

                <div className="flex items-center gap-2">
                  {onSelectCourseForStudy && (
                    <button
                      onClick={() => onSelectCourseForStudy(selectedCourse)}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold rounded-lg transition-colors cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Study in AI Lab</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Chapters & Topics List */}
              <div className="mt-4 space-y-4 max-h-[380px] overflow-y-auto pr-1">
                {selectedCourse.chapters.map((chapter) => {
                  const isExpanded = expandedChapterIds[chapter.id] ?? true;
                  const chapterTopics = chapter.topics;
                  const completedInChapter = chapterTopics.filter((t) => t.completed).length;

                  return (
                    <div key={chapter.id} className="border border-slate-800/80 rounded-xl overflow-hidden bg-slate-900/60">
                      {/* Chapter header */}
                      <button
                        onClick={() => toggleChapter(chapter.id)}
                        className="w-full flex items-center justify-between p-3 bg-slate-900 hover:bg-slate-850 text-left cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-2">
                          {isExpanded ? <ChevronDown className="w-4 h-4 text-cyan-400" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                          <span className="font-semibold text-xs text-slate-200">{chapter.title}</span>
                        </div>
                        <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                          {completedInChapter} / {chapterTopics.length} done
                        </span>
                      </button>

                      {/* Topic Rows */}
                      {isExpanded && (
                        <div className="divide-y divide-slate-800/60 p-2 space-y-1">
                          {chapterTopics.map((topic) => (
                            <div key={topic.id} className="p-2 hover:bg-slate-950/40 rounded-lg transition-colors">
                              <div className="flex items-start justify-between gap-3">
                                <button
                                  onClick={() => toggleTopicCompletion(selectedCourse.id, chapter.id, topic.id)}
                                  className="flex items-start gap-2.5 text-left cursor-pointer group"
                                >
                                  {topic.completed ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                                  ) : (
                                    <Circle className="w-4 h-4 text-slate-400 group-hover:text-slate-300 shrink-0 mt-0.5" />
                                  )}
                                  <span
                                    className={`text-xs ${
                                      topic.completed ? 'text-slate-400 line-through' : 'text-slate-200 font-medium'
                                    }`}
                                  >
                                    {topic.title}
                                  </span>
                                </button>

                                <button
                                  onClick={() => {
                                    setEditingTopicId(editingTopicId === topic.id ? null : topic.id);
                                    setNoteDraft(topic.notes || '');
                                  }}
                                  className="p-1 text-slate-400 hover:text-cyan-400 rounded transition-colors cursor-pointer"
                                  title="Add revision note"
                                >
                                  <FileEdit className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              {/* Personal note preview */}
                              {topic.notes && editingTopicId !== topic.id && (
                                <p className="mt-1.5 ml-6 text-[11px] text-cyan-300/80 bg-cyan-950/20 border border-cyan-900/30 rounded px-2 py-1 font-mono">
                                  Note: {topic.notes}
                                </p>
                              )}

                              {/* Edit note input */}
                              {editingTopicId === topic.id && (
                                <div className="mt-2 ml-6 p-2 bg-slate-950 border border-slate-800 rounded-lg">
                                  <input
                                    type="text"
                                    value={noteDraft}
                                    onChange={(e) => setNoteDraft(e.target.value)}
                                    placeholder="Enter your personal note, key formula, or revision tip..."
                                    className="w-full bg-transparent text-xs text-white outline-none border-b border-slate-800 pb-1"
                                  />
                                  <div className="flex justify-end gap-2 mt-2">
                                    <button
                                      onClick={() => setEditingTopicId(null)}
                                      className="px-2 py-0.5 text-[10px] text-slate-400 hover:text-white"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      onClick={() => saveTopicNote(selectedCourse.id, chapter.id, topic.id)}
                                      className="px-2.5 py-0.5 text-[10px] font-semibold bg-cyan-500 text-slate-950 rounded hover:bg-cyan-400"
                                    >
                                      Save Note
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-slate-400 text-xs">
              Select a course to view chapters and topics.
            </div>
          )}
        </div>

      </div>
    </div>
  );
};
