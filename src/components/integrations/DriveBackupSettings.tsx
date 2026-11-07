import React, { useEffect, useState } from 'react';
import { Cloud, Download, HardDrive, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import { driveBackupService, DriveBackupStatus } from '../../services/driveBackup';
import { storageService } from '../../services/storage';

export const DriveBackupSettings: React.FC<{ userId?: string }> = ({ userId }) => {
  const [status, setStatus] = useState<DriveBackupStatus | null>(null);
  const [busy, setBusy] = useState<'connect' | 'backup' | 'restore' | 'disconnect' | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(() => {
    const pending = sessionStorage.getItem('nexora_drive_error') || '';
    sessionStorage.removeItem('nexora_drive_error');
    return pending;
  });

  const refresh = async () => {
    try {
      const next = await driveBackupService.status();
      setStatus(next);
    } catch (e: any) {
      setError(e?.message || 'Could not check Google Drive connection.');
    }
  };

  useEffect(() => {
    if (userId) void refresh();
    else setStatus(null);
  }, [userId]);

  const runBackup = async () => {
    setBusy('backup'); setError(''); setMessage('');
    try {
      const result = await driveBackupService.backup();
      setMessage(result.updated.length
        ? `Backed up ${result.updated.length} updated section${result.updated.length === 1 ? '' : 's'}.`
        : 'Everything is already up to date.');
    } catch (e: any) { setError(e?.message || 'Backup did not finish.'); }
    finally { setBusy(null); }
  };

  const restore = async () => {
    if (!window.confirm('Restore your latest NEXORA backup? This replaces the matching study data in this browser.')) return;
    setBusy('restore'); setError(''); setMessage('');
    try {
      const result = await driveBackupService.restore();
      storageService.restoreBackupSnapshot(result.snapshot, userId);
      setMessage('Backup restored. Reloading NEXORA with your study data…');
      window.setTimeout(() => window.location.reload(), 1000);
    } catch (e: any) { setError(e?.message || 'Restore did not finish.'); }
    finally { setBusy(null); }
  };

  const disconnect = async () => {
    setBusy('disconnect'); setError(''); setMessage('');
    try {
      await driveBackupService.disconnect();
      setStatus((previous) => previous ? { ...previous, connected: false, email: undefined } : previous);
      setMessage('Drive access removed. Existing backup files stay in your Google Drive.');
    } catch (e: any) { setError(e?.message || 'Could not disconnect Google Drive.'); }
    finally { setBusy(null); }
  };

  const action = busy !== null;
  return (
    <section className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 space-y-3">
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-300 shrink-0">
          <HardDrive className="w-4 h-4" />
        </div>
        <div className="flex-1">
          <h3 className="text-xs font-semibold text-slate-100">Google Drive study backup</h3>
          <p className="text-[11px] leading-relaxed text-slate-400 mt-1">
            Keep your study materials in a private NEXORA folder. Drive access is requested separately from sign-in.
          </p>
        </div>
        {status?.connected && <span className="text-[10px] text-emerald-300 flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" /> Connected</span>}
      </div>

      <div className="text-[10px] leading-relaxed text-slate-500 pl-11">
        Includes flashcards, notes, course progress, study sessions, quiz results, plans, and question-bank progress. Document names only; uploads and extracted text, messages, and sign-in details are not included.
      </div>

      {status?.connected && status.email && <p className="text-[10px] text-slate-400 pl-11">Saving to {status.email}</p>}
      {status?.connected ? (
        <div className="flex flex-wrap gap-2 pl-11">
          <button disabled={action} onClick={runBackup} className="px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-50">
            {busy === 'backup' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />} Back up now
          </button>
          <button disabled={action} onClick={restore} className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-50">
            {busy === 'restore' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Restore backup
          </button>
          <button disabled={action} onClick={disconnect} className="px-2 py-2 text-slate-500 hover:text-rose-300 text-[10px] disabled:opacity-50">Disconnect</button>
        </div>
      ) : (
        <button disabled={action || !status?.configured} onClick={() => { setBusy('connect'); setError(''); void driveBackupService.connect().catch((e: any) => { setError(e?.message || 'Could not connect Google Drive.'); setBusy(null); }); }} className="ml-11 px-3 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-900 text-[11px] font-bold flex items-center gap-2 disabled:opacity-50">
          {busy === 'connect' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Cloud className="w-3.5 h-3.5" />} Connect Google Drive
        </button>
      )}
      {status && !status.configured && <p className="text-[10px] text-amber-300 pl-11">Drive backup needs Google OAuth and Supabase server settings. See the Drive setup guide.</p>}
      {!userId && <p className="text-[10px] text-amber-300 pl-11">Sign in to NEXORA with Google first. Then reopen Settings to connect Drive.</p>}
      {message && <p className="text-[10px] text-emerald-300 pl-11">{message}</p>}
      {error && <p className="text-[10px] text-rose-300 pl-11">{error}</p>}
      <p className="text-[10px] text-slate-600 pl-11">Backups update only when study data changes. NEXORA keeps the latest file for each section in Drive.</p>
    </section>
  );
};
