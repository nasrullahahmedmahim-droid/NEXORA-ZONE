import React, { useEffect, useState } from 'react';
import { BookOpen, Bot, EyeOff, FileCode, FileText, FolderOpen, HelpCircle, Layers, PanelRightClose, PanelRightOpen, Pin, PinOff, Presentation, Sparkles, X } from 'lucide-react';

export type StudyToolId = 'tutor' | 'document' | 'flashcards' | 'notes' | 'mcq' | 'library' | 'editor' | 'canva';

const studyTools: Array<{ id: StudyToolId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'tutor', label: 'AI Study Assistant', icon: Bot },
  { id: 'document', label: 'Docling & RAG Engine', icon: FolderOpen },
  { id: 'flashcards', label: 'SM-2 Flashcards Studio', icon: Layers },
  { id: 'notes', label: 'AI Notes & Cheat Sheets', icon: FileText },
  { id: 'mcq', label: 'Exam Arena & Mistake Drill', icon: HelpCircle },
  { id: 'library', label: 'Study Library', icon: BookOpen },
  { id: 'editor', label: 'ONLYOFFICE & Document Suite', icon: FileCode },
  { id: 'canva', label: 'Canva Design Studio', icon: Presentation }
];

interface StudyAISidebarProps {
  activeTool: StudyToolId;
  onSelectTool: (tool: StudyToolId) => void;
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
  onLayoutWidthChange: (width: 0 | 64 | 256) => void;
}

export const StudyAISidebar: React.FC<StudyAISidebarProps> = ({ activeTool, onSelectTool, mobileOpen, onMobileOpenChange, onLayoutWidthChange }) => {
  const [pinned, setPinned] = useState(() => {
    try { return window.localStorage.getItem('nexora_study_sidebar_pinned') !== 'false'; } catch { return true; }
  });
  const [visible, setVisible] = useState(() => {
    try { return window.localStorage.getItem('nexora_study_sidebar_visible') !== 'false'; } catch { return true; }
  });
  const [transientExpanded, setTransientExpanded] = useState(false);
  const expanded = pinned || transientExpanded;
  const desktopWidth: 0 | 64 | 256 = !visible ? 0 : expanded ? 256 : 64;

  useEffect(() => { onLayoutWidthChange(desktopWidth); }, [desktopWidth, onLayoutWidthChange]);
  useEffect(() => {
    if (!mobileOpen) return;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onMobileOpenChange(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => { document.body.style.overflow = oldOverflow; window.removeEventListener('keydown', closeOnEscape); };
  }, [mobileOpen, onMobileOpenChange]);

  const setPinnedPreference = (next: boolean) => {
    setPinned(next);
    setTransientExpanded(next);
    try { window.localStorage.setItem('nexora_study_sidebar_pinned', String(next)); } catch { /* Keep the in-memory preference. */ }
  };
  const collapse = () => setPinnedPreference(false);
  const hide = () => {
    setVisible(false);
    setTransientExpanded(false);
    try { window.localStorage.setItem('nexora_study_sidebar_visible', 'false'); } catch { /* Keep the in-memory preference. */ }
  };
  const reopen = () => {
    setVisible(true);
    try { window.localStorage.setItem('nexora_study_sidebar_visible', 'true'); } catch { /* Keep the in-memory preference. */ }
  };
  const chooseTool = (tool: StudyToolId) => {
    onSelectTool(tool);
    onMobileOpenChange(false);
  };
  const setPointerGlow = (event: React.PointerEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty('--pointer-x', `${event.clientX - rect.left}px`);
    event.currentTarget.style.setProperty('--pointer-y', `${event.clientY - rect.top}px`);
  };

  const toolList = (isMobile = false) => <nav aria-label="Study AI tools" className={`flex min-h-0 flex-1 flex-col gap-1 overflow-x-hidden overflow-y-auto overscroll-contain ${isMobile ? 'p-2.5' : 'px-2 py-2'}`}>
    {studyTools.map(({ id, label, icon: Icon }) => {
      const active = id === activeTool;
      return <button key={id} type="button" onPointerMove={setPointerGlow} onClick={() => chooseTool(id)} aria-current={active ? 'page' : undefined} aria-label={label} title={!isMobile && !expanded ? label : undefined}
        className={`group/studytool relative isolate flex h-[38px] w-full shrink-0 items-center overflow-hidden rounded-xl text-left text-[12px] font-medium outline-none transition-[color,background-color] duration-200 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${isMobile || expanded ? 'gap-2.5 px-2.5' : 'justify-center px-0'} ${active ? 'text-cyan-100' : 'text-slate-300 hover:text-white'}`}>
        <span aria-hidden="true" className={`pointer-events-none absolute inset-0 -z-10 rounded-xl transition-opacity duration-200 motion-reduce:transition-none ${active ? 'bg-gradient-to-l from-violet-400/20 via-cyan-500/10 to-transparent opacity-100' : 'bg-slate-800/70 opacity-0 group-hover/studytool:opacity-100'}`} />
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 opacity-0 transition-opacity duration-200 group-hover/studytool:opacity-100 motion-reduce:transition-none" style={{ background: 'radial-gradient(140px circle at var(--pointer-x,50%) var(--pointer-y,50%), rgba(139,92,246,.18), transparent 78%)' }} />
        {active && <span aria-hidden="true" className="absolute bottom-2 right-0 top-2 w-0.5 rounded-full bg-violet-300 shadow-[inset_0_0_6px_rgba(196,181,253,.9)]" />}
        <Icon aria-hidden="true" className={`h-[17px] w-[17px] shrink-0 transition-transform duration-200 motion-reduce:transition-none ${active ? 'text-violet-200' : 'group-hover/studytool:-translate-y-px'}`} />
        {(isMobile || expanded) && <span className="min-w-0 flex-1 truncate">{label}</span>}
      </button>;
    })}
  </nav>;

  const header = (isMobile = false) => <div className={`flex h-14 shrink-0 items-center border-b border-slate-800/80 ${isMobile ? 'justify-between px-3' : expanded ? 'justify-between px-3' : 'justify-center px-2'}`}>
    {(isMobile || expanded) && <div className="flex min-w-0 items-center gap-2.5"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-violet-400/20 bg-violet-500/10 text-violet-200"><Sparkles className="h-4 w-4"/></span><div className="min-w-0"><div className="truncate text-[11px] font-bold tracking-[.14em] text-slate-100">STUDY AI</div><div className="text-[10px] text-slate-500">Workspace tools</div></div></div>}
    {!isMobile && expanded && <div className="flex items-center gap-1">
      <button type="button" onClick={() => setPinnedPreference(!pinned)} aria-label={pinned ? 'Unpin Study AI sidebar' : 'Pin Study AI sidebar open'} aria-pressed={pinned} title={pinned ? 'Unpin Study AI sidebar' : 'Pin Study AI sidebar open'} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-violet-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300">{pinned ? <Pin className="h-3.5 w-3.5"/> : <PinOff className="h-3.5 w-3.5"/>}</button>
      <button type="button" onClick={expanded ? collapse : () => setTransientExpanded(true)} aria-label={expanded ? 'Collapse Study AI sidebar' : 'Expand Study AI sidebar'} title={expanded ? 'Collapse Study AI sidebar' : 'Expand Study AI sidebar'} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300">{expanded ? <PanelRightClose className="h-4 w-4"/> : <PanelRightOpen className="h-4 w-4"/>}</button>
      <button type="button" onClick={hide} aria-label="Hide Study AI sidebar" title="Hide Study AI sidebar" className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-800 hover:text-rose-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300"><EyeOff className="h-4 w-4"/></button>
    </div>}
    {!isMobile && !expanded && <button type="button" onClick={() => setTransientExpanded(true)} aria-label="Expand Study AI sidebar" title="Expand Study AI sidebar" className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-violet-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300"><PanelRightOpen className="h-4 w-4"/></button>}
    {isMobile && <button type="button" onClick={() => onMobileOpenChange(false)} aria-label="Close Study AI tools" className="rounded-lg p-2 text-slate-300 hover:bg-slate-800"><X className="h-4 w-4"/></button>}
  </div>;

  return <>
    <aside aria-label="Study AI sidebar" onPointerEnter={() => { if (!pinned && visible) setTransientExpanded(true); }} onPointerLeave={() => { if (!pinned) setTransientExpanded(false); }} className={`fixed inset-y-0 right-0 z-40 hidden flex-col border-l border-violet-300/10 bg-slate-950/90 shadow-[-14px_0_42px_rgba(76,29,149,.08)] backdrop-blur-2xl transition-[width,transform] duration-300 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none lg:flex ${!visible ? 'translate-x-full border-transparent' : expanded ? 'w-64' : 'w-16'}`}>
      {visible && <>{header()}{toolList()}{expanded
        ? <div className="shrink-0 border-t border-slate-800/80 px-3 py-2 text-center text-[9px] tracking-[.12em] text-slate-600">NEXORA</div>
        : <div className="flex shrink-0 flex-col items-center gap-1 border-t border-slate-800/80 px-2 py-2"><button type="button" onClick={() => setPinnedPreference(!pinned)} aria-label={pinned ? 'Unpin Study AI sidebar' : 'Pin Study AI sidebar open'} aria-pressed={pinned} title={pinned ? 'Unpin Study AI sidebar' : 'Pin Study AI sidebar open'} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-violet-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300">{pinned ? <Pin className="h-4 w-4"/> : <PinOff className="h-4 w-4"/>}</button><button type="button" onClick={hide} aria-label="Hide Study AI sidebar" title="Hide Study AI sidebar" className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-rose-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300"><EyeOff className="h-4 w-4"/></button></div>}</>}
    </aside>
    {!visible && <button type="button" onClick={reopen} aria-label="Reopen Study AI sidebar" title="Show Study AI tools" className="fixed right-3 top-1/2 z-40 hidden -translate-y-1/2 rounded-xl border border-violet-300/20 bg-slate-950/90 p-2.5 text-violet-200 shadow-lg backdrop-blur-xl hover:bg-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300 lg:grid"><PanelRightOpen className="h-4 w-4"/></button>}
    <div className={`fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm lg:hidden ${mobileOpen ? 'block' : 'hidden'}`} onClick={() => onMobileOpenChange(false)} aria-hidden="true" />
    <aside aria-label="Study AI tools drawer" aria-hidden={!mobileOpen} inert={!mobileOpen} className={`fixed inset-y-0 right-0 z-[80] flex w-[min(86vw,20rem)] flex-col border-l border-violet-300/20 bg-slate-950/95 shadow-2xl backdrop-blur-2xl transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none lg:hidden ${mobileOpen ? 'translate-x-0' : 'translate-x-full'}`}>
      {header(true)}{toolList(true)}<div className="shrink-0 border-t border-slate-800/80 px-3 py-2 text-right text-[9px] tracking-[.12em] text-slate-600">NEXORA · STUDY AI</div>
    </aside>
  </>;
};
