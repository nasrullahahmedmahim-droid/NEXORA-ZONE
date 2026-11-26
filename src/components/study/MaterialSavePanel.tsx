import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Cloud, Download, History, RefreshCw } from 'lucide-react';
import { downloadStudyMaterial, studyLibraryService } from '../../services/studyLibrary';

interface Props { title: string; subject?: string; category: string; description: string; fileName: string; mimeType: string; content: string; idempotencyKey?: string; autoSave?: boolean; }
export const MaterialSavePanel: React.FC<Props> = (props) => {
  const [status, setStatus] = useState<'ready'|'saving'|'saved'|'full'|'failed'|'history'>('ready');
  const [message, setMessage] = useState('');
  const contentHash = Array.from(props.content).reduce((hash, character) => Math.imul(hash ^ character.charCodeAt(0), 16777619), 2166136261).toString(36);
  const id = `${props.idempotencyKey || crypto.randomUUID()}_${contentHash}`;
  const save = async (allowHistoryRetry = false) => {
    setStatus('saving'); setMessage('Saving to your Google Drive…');
    for (let attempt = 0; attempt < 3; attempt++) {
      try { await studyLibraryService.save({ idempotencyKey: id, title: props.title, subject: props.subject, category: props.category, description: props.description.slice(0, 240), fileName: props.fileName, mimeType: props.mimeType, content: props.content, allowHistoryRetry }); setStatus('saved'); setMessage('Saved and verified in Google Drive.'); return; }
      catch (error: any) {
        if (error?.code === 'historyOnly') { setStatus('history'); setMessage('History saved only. The full material was not saved to Google Drive.'); return; }
        const transient = error?.code === 'rateLimitExceeded' || error?.code === 'uploadInterrupted' || error?.status === 429 || error?.status >= 500;
        if (transient && attempt < 2) { setMessage(`Temporary Drive issue. Retrying save (${attempt + 1}/2)…`); await new Promise((resolve) => window.setTimeout(resolve, 500 * (2 ** attempt) + Math.random() * 400)); continue; }
        setStatus(error?.code === 'storageQuotaExceeded' ? 'full' : 'failed'); setMessage(error?.message || 'Could not save to Google Drive.'); return;
      }
    }
  };
  useEffect(() => { if (props.autoSave !== false) void save(); }, [props.autoSave, props.content]);
  const saveHistory = async () => {
    try { await studyLibraryService.saveHistory({ id, description: props.description.slice(0, 240) }); setStatus('history'); setMessage('History saved only. The full material was not saved to Google Drive.'); }
    catch (e: any) { setMessage(e?.message || 'Could not save history.'); }
  };
  return <section className="my-3 rounded-xl border border-slate-700 bg-slate-950/70 p-3 text-xs" aria-live="polite">
    <div className="flex flex-wrap items-center gap-2 text-slate-200">
      {status === 'saved' ? <CheckCircle2 className="h-4 w-4 text-emerald-400"/> : status === 'full' ? <AlertTriangle className="h-4 w-4 text-amber-300"/> : <Cloud className="h-4 w-4 text-cyan-300"/>}
      <span className={status === 'saved' ? 'text-emerald-300' : status === 'full' ? 'text-amber-200' : ''}>{message || 'Save this generated material to your connected Google Drive.'}</span>
    </div>
    <div className="mt-2 flex flex-wrap gap-2">
      {status === 'ready' && <button onClick={() => void save()} className="rounded-lg bg-cyan-500 px-3 py-1.5 font-bold text-slate-950">Save to Drive</button>}
      {status === 'saving' && <button disabled className="rounded-lg bg-slate-800 px-3 py-1.5 text-slate-300"><RefreshCw className="mr-1 inline h-3 w-3 animate-spin"/>Saving…</button>}
      {(status === 'failed' || status === 'full') && <>
        <button onClick={() => void save()} className="rounded-lg bg-cyan-500 px-3 py-1.5 font-bold text-slate-950">Retry Save</button>
        <button onClick={() => void saveHistory()} className="rounded-lg bg-slate-800 px-3 py-1.5 text-slate-100"><History className="mr-1 inline h-3 w-3"/>Save history only</button>
        <button onClick={() => downloadStudyMaterial(props.fileName, props.content, props.mimeType)} className="rounded-lg bg-slate-800 px-3 py-1.5 text-slate-100"><Download className="mr-1 inline h-3 w-3"/>Download</button>
      </>}
      {status === 'ready' && <button onClick={() => downloadStudyMaterial(props.fileName, props.content, props.mimeType)} className="rounded-lg bg-slate-800 px-3 py-1.5 text-slate-100"><Download className="mr-1 inline h-3 w-3"/>Download</button>}
      {status === 'saved' && <button onClick={() => downloadStudyMaterial(props.fileName, props.content, props.mimeType)} className="rounded-lg bg-slate-800 px-3 py-1.5 text-slate-100"><Download className="mr-1 inline h-3 w-3"/>Download</button>}
      {status === 'history' && <><button onClick={() => void save(true)} className="rounded-lg bg-slate-800 px-3 py-1.5 text-slate-100"><Cloud className="mr-1 inline h-3 w-3"/>Retry full Drive save</button><button onClick={() => downloadStudyMaterial(props.fileName, props.content, props.mimeType)} className="rounded-lg bg-slate-800 px-3 py-1.5 text-slate-100"><Download className="mr-1 inline h-3 w-3"/>Download</button></>}
    </div>
    {status === 'full' && <p className="mt-2 text-amber-200">Your Google Drive storage is full. NEXORA could not save this material to your Drive. Free space and retry, save a short history entry, or download your material.</p>}
  </section>;
};
