import React, { useCallback, useEffect, useState } from 'react';
import { Download, ExternalLink, FileText, RefreshCw, Search, Trash2 } from 'lucide-react';
import { downloadStudyMaterial, StudyMaterial, studyLibraryService } from '../../services/studyLibrary';
import { storageService } from '../../services/storage';

function existingBrowserMaterials(): StudyMaterial[] {
  const notes = storageService.getNotes().map((note) => ({
    id: `local_note_${note.id}`, title: note.title, subject: note.subject,
    category: note.format === 'formula' ? 'Cheat Sheets' : 'Notes',
    description: `Existing ${note.format} note for ${note.topic}.`, mime_type: 'text/markdown',
    file_name: `${note.title.replace(/[^a-z0-9-_]+/gi, '_')}.md`, status: 'local_only' as const,
    content: note.content, created_at: note.createdAt, updated_at: note.updatedAt
  }));
  const grouped = new Map<string, any[]>();
  storageService.getFlashcards().forEach((card) => {
    const deck = card.deckName || card.topic || card.subject || 'Flashcards';
    grouped.set(deck, [...(grouped.get(deck) || []), card]);
  });
  const decks = [...grouped.entries()].map(([title, cards]) => ({
    id: `local_deck_${title.replace(/[^a-z0-9-_]+/gi, '_')}`, title, subject: cards[0]?.subject,
    category: 'Flashcards', description: `Existing ${cards.length}-card deck.`, mime_type: 'application/json',
    file_name: `${title.replace(/[^a-z0-9-_]+/gi, '_')}.json`, status: 'local_only' as const,
    content: JSON.stringify({ title, cards }, null, 2), created_at: '', updated_at: ''
  }));
  const exams = storageService.getExams().map((exam) => ({
    id: `local_exam_${exam.id}`, title: exam.examTitle, subject: exam.subject, category: 'Exams',
    description: `Existing practice attempt · ${exam.percentage}% score.`, mime_type: 'application/json',
    file_name: `${exam.examTitle.replace(/[^a-z0-9-_]+/gi, '_')}.json`, status: 'local_only' as const,
    content: JSON.stringify(exam, null, 2), created_at: exam.completedAt, updated_at: exam.completedAt
  }));
  return [...notes, ...decks, ...exams].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export const StudyLibrary: React.FC = () => {
  const [rows, setRows] = useState<StudyMaterial[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [offset, setOffset] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [opened, setOpened] = useState<StudyMaterial | null>(null);
  const [openedContent, setOpenedContent] = useState('');
  const [editing, setEditing] = useState(false);

  const load = useCallback(async (reset = true) => {
    setBusy(true); setError('');
    try {
      const page = await studyLibraryService.list(query, category, reset ? 0 : offset);
      setRows((old) => reset ? page.materials : [...old, ...page.materials]);
      setOffset(page.nextOffset || 0); setNextOffset(page.nextOffset);
    } catch (cause: any) {
      if (reset) {
        const local = existingBrowserMaterials().filter((item) =>
          (!category || item.category === category) &&
          (!query || `${item.title} ${item.subject || ''} ${item.description}`.toLowerCase().includes(query.toLowerCase()))
        );
        setRows(local);
        setNextOffset(null);
        setError(`${cause?.message || 'Could not load Study Library.'}${local.length ? ' Showing existing device copies below; these are not confirmed as saved to Google Drive.' : ''}`);
      }
    } finally { setBusy(false); }
  }, [query, category, offset]);

  useEffect(() => { void load(true); }, [query, category]);

  const open = async (item: StudyMaterial) => {
    try {
      if (item.status === 'history_only') { setOpened(item); setOpenedContent(item.description); setEditing(false); return; }
      if (item.status === 'local_only' && item.content !== undefined) { setOpened(item); setOpenedContent(item.content); setEditing(false); return; }
      const result = await studyLibraryService.open(item.id);
      setOpened(result.material); setOpenedContent(result.content); setEditing(false);
    } catch (cause: any) { setError(cause?.message || 'Could not retrieve the saved file from Drive.'); }
  };

  const download = async (item: StudyMaterial) => {
    try {
      if (item.status === 'local_only' && item.content !== undefined) { downloadStudyMaterial(item.file_name, item.content, item.mime_type); return; }
      const result = await studyLibraryService.open(item.id);
      downloadStudyMaterial(item.file_name, result.content, item.mime_type);
    } catch (cause: any) { setError(cause?.message || 'Could not download saved material.'); }
  };

  const saveLocalToDrive = async (item: StudyMaterial) => {
    if (item.content === undefined) return;
    setBusy(true);
    try {
      const result = await studyLibraryService.save({ idempotencyKey: item.id, title: item.title, subject: item.subject, category: item.category, description: item.description, fileName: item.file_name, mimeType: item.mime_type, content: item.content });
      setRows((current) => current.map((row) => row.id === item.id ? { ...result.material, content: item.content } : row));
      setOpened({ ...result.material, content: item.content });
    } catch (cause: any) { setError(cause?.message || 'Could not save this material to Drive.'); }
    finally { setBusy(false); }
  };

  const saveEdit = async () => {
    if (!opened) return;
    setBusy(true);
    try {
      const result = await studyLibraryService.update(opened.id, openedContent);
      setRows((current) => current.map((row) => row.id === opened.id ? result.material : row));
      setOpened(result.material); setEditing(false);
    } catch (cause: any) { setError(cause?.message || 'Could not update the saved material.'); }
    finally { setBusy(false); }
  };

  const remove = async (item: StudyMaterial) => {
    if (item.status === 'local_only') return;
    if (!window.confirm(`Delete “${item.title}” and its Google Drive file?`)) return;
    try { await studyLibraryService.remove(item.id); setRows((current) => current.filter((row) => row.id !== item.id)); }
    catch (cause: any) { setError(cause?.message || 'Could not delete material.'); }
  };

  const statusLabel = (item: StudyMaterial) => {
    if (item.status === 'saved') return 'Saved to Google Drive';
    if (item.status === 'local_only') return 'On this device only · Not saved to Google Drive';
    if (item.status === 'history_only') return 'History only · Full content unavailable';
    if (item.status === 'failed') return `${item.drive_file_id ? 'Latest save failed; previous Drive version remains available.' : 'Upload failed; full content is not in this history record.'} ${item.last_error || ''}`;
    return item.last_error || item.status;
  };

  return <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-6">
    <header>
      <h2 className="text-lg font-bold text-white">Study Library</h2>
      <p className="mt-1 text-xs text-slate-400">A searchable history of your generated study materials.</p>
    </header>
    <div className="flex flex-col gap-2 sm:flex-row">
      <label className="flex flex-1 items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3"><Search className="h-4 w-4 text-slate-400"/><input className="w-full bg-transparent py-2.5 text-sm text-white outline-none" placeholder="Search your materials" value={query} onChange={(event) => setQuery(event.target.value)}/></label>
      <select aria-label="Filter by material type" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All types</option>{['Notes','Flashcards','Exams','Cheat Sheets','Study Guides','Documents','Study Packs','Coding','Exports'].map((type) => <option key={type}>{type}</option>)}</select>
    </div>
    {error && <div role="alert" className="flex flex-col gap-2 rounded-lg border border-amber-500/30 bg-amber-950/30 p-3 text-xs leading-relaxed text-amber-100 sm:flex-row sm:items-center sm:justify-between"><span>{error}</span><button onClick={() => void load(true)} disabled={busy} className="self-start rounded-lg border border-amber-300/30 px-3 py-1.5 font-semibold text-amber-100 hover:bg-amber-900/40 disabled:opacity-50 sm:self-auto">{busy ? 'Retrying…' : 'Try again'}</button></div>}
    <div className="space-y-2">
      {rows.map((item) => <article key={item.id} className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3 sm:flex-row sm:items-center">
        <FileText className="hidden h-4 w-4 shrink-0 text-cyan-300 sm:block"/>
        <div className="min-w-0 flex-1"><h3 className="truncate text-sm font-semibold text-slate-100">{item.title}</h3><p className="mt-1 text-[11px] text-slate-400">{item.subject || 'No subject'} · {item.category}{item.created_at ? ` · ${new Date(item.created_at).toLocaleString()}` : ''}</p><p className={`mt-1 text-[11px] ${item.status === 'saved' ? 'text-emerald-300' : item.status === 'failed' ? 'text-rose-300' : 'text-amber-300'}`}>{statusLabel(item)}</p></div>
        <div className="flex flex-wrap gap-2">
          <button disabled={!item.drive_file_id && !item.content && item.status !== 'history_only'} onClick={() => void open(item)} className="rounded-lg bg-slate-800 px-3 py-2 text-xs text-white disabled:opacity-40" title="Open material"><ExternalLink className="mr-1 inline h-3.5 w-3.5"/>Open</button>
          <button disabled={!item.drive_file_id && item.status !== 'local_only'} onClick={() => void download(item)} className="rounded-lg bg-slate-800 px-3 py-2 text-xs text-white disabled:opacity-40" title="Download material"><Download className="h-3.5 w-3.5"/></button>
          {item.status === 'local_only' ? <button onClick={() => void saveLocalToDrive(item)} disabled={busy} className="rounded-lg bg-cyan-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50">Save to Drive</button> : <button onClick={() => void remove(item)} className="rounded-lg bg-slate-800 px-3 py-2 text-xs text-rose-300" title="Delete"><Trash2 className="h-3.5 w-3.5"/></button>}
        </div>
      </article>)}
      {!rows.length && !busy && !error && <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center"><p className="text-sm font-semibold text-slate-200">Your Study Library is ready</p><p className="mt-1 text-xs text-slate-400">Materials will appear here after they are saved.</p></div>}
      {busy && !rows.length && <div role="status" className="rounded-xl border border-slate-800 bg-slate-950/60 p-8 text-center text-sm text-cyan-200"><RefreshCw className="mr-2 inline h-4 w-4 animate-spin"/>Loading your materials…</div>}
    </div>
    {nextOffset !== null && <button onClick={() => void load(false)} disabled={busy} className="rounded-lg bg-slate-800 px-4 py-2 text-xs text-slate-100 disabled:opacity-50">{busy ? 'Loading…' : 'Load more'}</button>}
    {opened && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={opened.title}><div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-700 bg-slate-950 p-4 shadow-2xl sm:p-6"><div className="flex items-start justify-between gap-3"><div><h3 className="text-base font-bold text-white">{opened.title}</h3><p className="mt-1 text-xs text-slate-400">{opened.status === 'local_only' ? 'On this device only · Not saved to Google Drive' : opened.status === 'history_only' ? 'History only · Full material was not saved' : `${opened.category} · ${opened.subject || 'No subject'}`}</p></div><button onClick={() => setOpened(null)} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-white">Close</button></div>{opened.status === 'history_only' ? <p className="mt-4 whitespace-pre-wrap rounded-xl border border-amber-500/20 bg-amber-950/20 p-4 text-sm text-amber-100">{openedContent}</p> : <textarea readOnly={!editing} value={openedContent} onChange={(event) => setOpenedContent(event.target.value)} className="mt-4 min-h-64 flex-1 resize-y rounded-xl border border-slate-800 bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-200 outline-none focus:border-cyan-500"/>}{opened.status === 'saved' && <div className="mt-3 flex justify-end gap-2"><button onClick={() => setEditing((value) => !value)} className="rounded-lg bg-slate-800 px-4 py-2 text-xs text-white">{editing ? 'Cancel edit' : 'Edit'}</button>{editing ? <button onClick={() => void saveEdit()} disabled={busy} className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950">Save changes to Drive</button> : <button onClick={() => downloadStudyMaterial(opened.file_name, openedContent, opened.mime_type)} className="rounded-lg bg-slate-800 px-4 py-2 text-xs text-white"><Download className="mr-1 inline h-3.5 w-3.5"/>Download</button>}</div>}{opened.status === 'local_only' && <div className="mt-3 flex justify-end gap-2"><button onClick={() => downloadStudyMaterial(opened.file_name, openedContent, opened.mime_type)} className="rounded-lg bg-slate-800 px-4 py-2 text-xs text-white"><Download className="mr-1 inline h-3.5 w-3.5"/>Download</button><button onClick={() => void saveLocalToDrive(opened)} disabled={busy} className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950">Save to Drive</button></div>}</div></div>}
  </div>;
};
