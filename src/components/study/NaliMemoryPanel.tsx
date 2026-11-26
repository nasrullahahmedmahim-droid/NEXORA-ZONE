import React, { useEffect, useState } from 'react';
import { Brain, Check, Loader2, Trash2, X } from 'lucide-react';
import { learningIntelligence, PersistentStudentMemory } from '../../services/learningIntelligence';
import { storageService } from '../../services/storage';

export const NaliMemoryPanel: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const [memories, setMemories] = useState<PersistentStudentMemory[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const studentId = storageService.getProfile()?.id || '';

  const refresh = async () => {
    const next = await learningIntelligence.getPersistentMemories(30);
    setMemories(next);
    setDrafts(Object.fromEntries(next.map((memory) => [memory.id, memory.content])));
  };

  useEffect(() => { if (open) void refresh(); }, [open]);
  if (!open) return null;

  const save = async (memory: PersistentStudentMemory) => {
    setBusyId(memory.id);
    const ok = await learningIntelligence.updatePersistentMemory({ studentId, memoryId: memory.id, content: drafts[memory.id] || '' });
    if (ok) { setStatus('Memory updated for your account.'); await refresh(); }
    else setStatus('Could not update memory. Check your sign-in and try again.');
    setBusyId(null);
  };

  const remove = async (memory: PersistentStudentMemory) => {
    setBusyId(memory.id);
    const ok = await learningIntelligence.deletePersistentMemory({ studentId, memoryId: memory.id });
    if (ok) { setMemories((current) => current.filter((item) => item.id !== memory.id)); setStatus('Memory deleted.'); }
    else setStatus('Could not delete memory. Check your sign-in and try again.');
    setBusyId(null);
  };

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4" role="dialog" aria-modal="true" aria-labelledby="nali-memory-title">
    <section className="w-full max-w-2xl max-h-[85vh] overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
      <header className="flex items-center gap-3 border-b border-slate-800 p-4">
        <Brain className="h-5 w-5 text-cyan-300" />
        <div className="flex-1"><h2 id="nali-memory-title" className="font-semibold text-white">Your NALI learning memories</h2><p className="text-xs text-slate-400">Private to your signed-in account. Review, correct, or remove any saved item.</p></div>
        <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800" aria-label="Close memory settings"><X className="h-4 w-4" /></button>
      </header>
      <div className="max-h-[65vh] space-y-3 overflow-y-auto p-4">
        {!studentId && <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">Sign in to inspect or manage cloud memories.</p>}
        {studentId && !memories.length && <p className="rounded-lg border border-slate-800 p-3 text-sm text-slate-400">No persistent learning memories are saved yet.</p>}
        {memories.map((memory) => <article key={memory.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="mb-2 flex items-center justify-between text-[10px] uppercase tracking-wide text-cyan-300"><span>{memory.memory_type} · confidence {Math.round(memory.confidence * 100)}%</span><span>{new Date(memory.updated_at).toLocaleDateString()}</span></div>
          <textarea aria-label={`Edit ${memory.memory_type} memory`} value={drafts[memory.id] ?? memory.content} onChange={(event) => setDrafts((value) => ({ ...value, [memory.id]: event.target.value }))} maxLength={1200} rows={3} className="w-full resize-y rounded-lg border border-slate-700 bg-slate-900 p-2 text-sm text-slate-100 outline-none focus:border-cyan-500" />
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => void remove(memory)} disabled={Boolean(busyId)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-rose-300 hover:bg-rose-500/10 disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" />Delete</button>
            <button type="button" onClick={() => void save(memory)} disabled={Boolean(busyId) || drafts[memory.id] === memory.content || !drafts[memory.id]?.trim()} className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 px-2 py-1 text-xs text-cyan-200 disabled:opacity-40">{busyId === memory.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}Save correction</button>
          </div>
        </article>)}
        {status && <p role="status" className="text-xs text-slate-400">{status}</p>}
      </div>
    </section>
  </div>;
};
