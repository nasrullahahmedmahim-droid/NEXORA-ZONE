import React from 'react';
import { DriveBackupSettings } from '../integrations/DriveBackupSettings';
import { X, Globe, Clock, Sparkles, Volume2, ShieldCheck, Moon, Sun, Play } from 'lucide-react';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  timeZone: string;
  onChangeTimeZone: (tz: string) => void;
  is24Hour: boolean;
  onToggle24Hour: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onPreviewWelcome: () => void;
  ambientParticles: boolean;
  onToggleAmbientParticles: () => void;
  userId?: string;
}

const TIME_ZONES = [
  { id: 'Asia/Dhaka', label: 'Asia/Dhaka (Dhaka, Bangladesh · BST +6)' },
  { id: 'UTC', label: 'UTC (Coordinated Universal Time · UTC +0)' },
  { id: 'America/New_York', label: 'America/New_York (Eastern Time · EST/EDT)' },
  { id: 'Europe/London', label: 'Europe/London (London, UK · GMT/BST)' },
  { id: 'Asia/Singapore', label: 'Asia/Singapore (Singapore · SGT +8)' },
  { id: 'Asia/Tokyo', label: 'Asia/Tokyo (Tokyo, Japan · JST +9)' },
  { id: 'Asia/Dubai', label: 'Asia/Dubai (Dubai, UAE · GST +4)' }
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  timeZone,
  onChangeTimeZone,
  is24Hour,
  onToggle24Hour,
  theme,
  onToggleTheme,
  onPreviewWelcome,
  ambientParticles,
  onToggleAmbientParticles,
  userId
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-3 [padding-top:max(.75rem,env(safe-area-inset-top))] [padding-bottom:max(.75rem,env(safe-area-inset-bottom))] bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative my-auto flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg min-w-0 flex-col overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 p-4 shadow-2xl sm:p-7">
        
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">NEXORA Settings</h2>
              <p className="text-xs text-slate-400">Cozy Study Zone & Interface Preferences</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Setting Groups */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-1">
          <DriveBackupSettings userId={userId} />
          
          {/* Time Zone Selection */}
          <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Globe className="w-4 h-4 text-cyan-400" />
              <span>Academic Time Zone</span>
            </div>
            <p className="text-[11px] text-slate-400">
              Default is Asia/Dhaka for Daffodil International University class timings.
            </p>
            <select
              value={timeZone}
              onChange={(e) => onChangeTimeZone(e.target.value)}
              className="w-full mt-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700/80 text-xs text-slate-200 focus:outline-none focus:border-cyan-400 cursor-pointer"
            >
              <option value={Intl.DateTimeFormat().resolvedOptions().timeZone}>
                Auto Device Time ({Intl.DateTimeFormat().resolvedOptions().timeZone})
              </option>
              {TIME_ZONES.map((tz) => (
                <option key={tz.id} value={tz.id}>
                  {tz.label}
                </option>
              ))}
            </select>
          </div>

          {/* Clock Format */}
          <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Clock className="w-4 h-4 text-cyan-400" />
                <span>Clock Hour Format</span>
              </div>
              <p className="text-[11px] text-slate-400">
                Switch between 12-hour AM/PM and 24-hour military format.
              </p>
            </div>

            <button
              onClick={onToggle24Hour}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold font-mono border transition-colors cursor-pointer ${
                is24Hour
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                  : 'bg-slate-900 text-slate-300 border-slate-800'
              }`}
            >
              {is24Hour ? '24-Hour' : '12-Hour'}
            </button>
          </div>

          {/* Ambient Particles & Animations */}
          <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Sparkles className="w-4 h-4 text-cyan-400" />
                <span>Cozy Ambient Visual Effects</span>
              </div>
              <p className="text-[11px] text-slate-400">
                Display gentle floating glow orbs and subtle background particles.
              </p>
            </div>

            <button
              onClick={onToggleAmbientParticles}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                ambientParticles
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                  : 'bg-slate-900 text-slate-400 border-slate-800'
              }`}
            >
              {ambientParticles ? 'Enabled' : 'Disabled'}
            </button>
          </div>

          {/* Theme Switch */}
          <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                {theme === 'dark' ? <Moon className="w-4 h-4 text-cyan-400" /> : <Sun className="w-4 h-4 text-amber-400" />}
                <span>Interface Theme</span>
              </div>
              <p className="text-[11px] text-slate-400">
                NEXORA is calibrated for deep focus in premium dark mode.
              </p>
            </div>

            <button
              onClick={onToggleTheme}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? 'Dark Mode' : 'Light Mode'}
            </button>
          </div>

          {/* Welcome Animation Preview */}
          <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-slate-200">
                Login Welcome Experience
              </div>
              <p className="text-[11px] text-slate-400">
                Preview the Cozy Study Zone animated entrance greeting.
              </p>
            </div>

            <button
              onClick={() => {
                onClose();
                onPreviewWelcome();
              }}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>Preview</span>
            </button>
          </div>

        </div>

        {/* Footer */}
        <div className="pt-2 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
          >
            Save & Close
          </button>
        </div>

      </div>
    </div>
  );
};
