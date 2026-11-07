import React, { useState, useEffect } from 'react';
import { ambientSoundEngine } from '../../services/ambientAudio';
import {
  Volume2,
  VolumeX,
  Play,
  Pause,
  CloudRain,
  Radio,
  Flame,
  Music,
  Trees,
  BookOpen,
  Sliders,
  ChevronDown,
  Sparkles,
  Maximize2,
  Minimize2
} from 'lucide-react';

interface SoundTrackState {
  id: string;
  name: string;
  icon: any;
  enabled: boolean;
  volume: number;
}

const DEFAULT_TRACKS: SoundTrackState[] = [
  { id: 'rain', name: 'Rain', icon: CloudRain, enabled: false, volume: 50 },
  { id: 'white_noise', name: 'White Noise', icon: Radio, enabled: false, volume: 40 },
  { id: 'fireplace', name: 'Fireplace', icon: Flame, enabled: false, volume: 50 },
  { id: 'piano', name: 'Chimes & Piano', icon: Music, enabled: false, volume: 45 },
  { id: 'wildlife', name: 'Summer Night', icon: Trees, enabled: false, volume: 35 },
  { id: 'library', name: 'Library Breeze', icon: BookOpen, enabled: false, volume: 40 }
];

export const WhiteMusicPlayer: React.FC = () => {
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [masterVolume, setMasterVolume] = useState<number>(65);
  const [tracks, setTracks] = useState<SoundTrackState[]>(DEFAULT_TRACKS);
  const [activePreset, setActivePreset] = useState<string>('Custom');

  // Master Volume handler
  const handleMasterVolume = (val: number) => {
    setMasterVolume(val);
    ambientSoundEngine.setMasterVolume(val / 100);
  };

  // Toggle master play/pause
  const togglePlay = () => {
    if (isPlaying) {
      ambientSoundEngine.stopAll();
      setIsPlaying(false);
    } else {
      // If no tracks enabled, enable rain & white noise by default
      const hasActive = tracks.some((t) => t.enabled);
      let updatedTracks = [...tracks];
      if (!hasActive) {
        updatedTracks = updatedTracks.map((t) =>
          t.id === 'rain' || t.id === 'white_noise' ? { ...t, enabled: true } : t
        );
        setTracks(updatedTracks);
      }

      updatedTracks.forEach((t) => {
        if (t.enabled) {
          ambientSoundEngine.startTrack(t.id, t.volume / 100);
        }
      });
      ambientSoundEngine.setMasterVolume(masterVolume / 100);
      setIsPlaying(true);
    }
  };

  // Toggle individual track
  const toggleTrack = (id: string) => {
    const nextTracks = tracks.map((t) => {
      if (t.id === id) {
        const nextEnabled = !t.enabled;
        if (nextEnabled) {
          ambientSoundEngine.startTrack(t.id, t.volume / 100);
          if (!isPlaying) setIsPlaying(true);
        } else {
          ambientSoundEngine.stopTrack(t.id);
        }
        return { ...t, enabled: nextEnabled };
      }
      return t;
    });

    setTracks(nextTracks);
    setActivePreset('Custom');

    // If all tracks disabled, stop playing
    if (!nextTracks.some((t) => t.enabled)) {
      setIsPlaying(false);
    }
  };

  // Update track volume
  const handleTrackVolume = (id: string, vol: number) => {
    setTracks((prev) =>
      prev.map((t) => {
        if (t.id === id) {
          if (t.enabled && isPlaying) {
            ambientSoundEngine.setTrackVolume(t.id, vol / 100);
          }
          return { ...t, volume: vol };
        }
        return t;
      })
    );
  };

  // Presets
  const applyPreset = (name: string, trackConfigs: Record<string, number | undefined>) => {
    setActivePreset(name);
    const updated = tracks.map((t) => {
      const vol = trackConfigs[t.id];
      const isEnabled = vol !== undefined && vol > 0;
      if (isEnabled) {
        ambientSoundEngine.startTrack(t.id, vol / 100);
      } else {
        ambientSoundEngine.stopTrack(t.id);
      }
      return {
        ...t,
        enabled: isEnabled,
        volume: vol !== undefined ? vol : t.volume
      };
    });
    setTracks(updated);
    setIsPlaying(true);
  };

  return (
    <>
      {/* Floating Pill Mini-Player (Bottom-Right, fixed, inspired by image_08f3184b.png) */}
      <div className="fixed bottom-5 right-5 z-40 select-none">
        <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-full bg-slate-900/95 border border-cyan-500/40 shadow-2xl backdrop-blur-xl">
          
          {/* Animated Neon Waveform indicator */}
          <div className="flex items-center gap-1 h-5 px-1 cursor-pointer" onClick={() => setIsExpanded(true)}>
            {[
              { h: 'h-2', a: 'animate-pulse' },
              { h: 'h-4', a: 'animate-bounce' },
              { h: 'h-3', a: 'animate-pulse' },
              { h: 'h-5', a: 'animate-bounce' },
              { h: 'h-2', a: 'animate-pulse' }
            ].map((bar, i) => (
              <span
                key={i}
                className={`w-0.5 rounded-full bg-gradient-to-t from-cyan-400 to-indigo-400 transition-all ${
                  isPlaying ? `${bar.h} ${bar.a}` : 'h-1.5 opacity-40'
                }`}
                style={{ animationDelay: `${i * 150}ms` }}
              />
            ))}
          </div>

          {/* Title & Status */}
          <button
            onClick={() => setIsExpanded(true)}
            className="text-left cursor-pointer focus:outline-none"
          >
            <div className="text-[11px] font-bold text-white flex items-center gap-1.5">
              <span>Cozy Mixer</span>
              {isPlaying && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
              )}
            </div>
            <div className="text-[9px] font-mono text-cyan-400/90 truncate max-w-[90px]">
              {isPlaying ? `${activePreset} Ambient` : 'Sounds Paused'}
            </div>
          </button>

          {/* Master Play/Pause Quick Action */}
          <button
            onClick={togglePlay}
            className="w-7 h-7 rounded-full bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center justify-center transition-transform active:scale-95 cursor-pointer shadow-sm"
            aria-label={isPlaying ? 'Pause ambient sounds' : 'Play ambient sounds'}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
          </button>

          {/* Expand Toggle */}
          <button
            onClick={() => setIsExpanded(!isExpanded)}
            className="p-1 text-slate-400 hover:text-white transition-colors cursor-pointer"
            aria-label="Expand sound mixer"
          >
            {isExpanded ? <ChevronDown className="w-4 h-4" /> : <Sliders className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Expanded Cozy Soundscape Studio Drawer / Modal (inspired by image_c5c5aad0.png Mixer panel) */}
      {isExpanded && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:justify-end p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="relative w-full max-w-md rounded-3xl border border-cyan-500/30 bg-slate-900/95 shadow-2xl backdrop-blur-2xl p-6 space-y-5 animate-in fade-in slide-in-from-bottom-4 duration-200">
            
            {/* Top Mac-style bar */}
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-rose-500/80 inline-block cursor-pointer" onClick={() => setIsExpanded(false)} />
                <span className="w-3 h-3 rounded-full bg-amber-500/80 inline-block" />
                <span className="w-3 h-3 rounded-full bg-emerald-500/80 inline-block" />
                <span className="text-xs font-bold text-slate-300 ml-2">Cozy Study Soundscape</span>
              </div>

              <button
                onClick={() => setIsExpanded(false)}
                className="text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Done
              </button>
            </div>

            {/* Presets Row */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Focus Presets
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {[
                  { name: 'Rainy Dhaka', config: { rain: 65, white_noise: 30, library: 25 } },
                  { name: 'Deep Coding', config: { white_noise: 60, piano: 40 } },
                  { name: 'Warm Hearth', config: { fireplace: 70, rain: 35, piano: 30 } },
                  { name: 'Quiet Library', config: { library: 55, white_noise: 25 } }
                ].map((p) => (
                  <button
                    key={p.name}
                    onClick={() => applyPreset(p.name, p.config)}
                    className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                      activePreset === p.name
                        ? 'bg-cyan-500 text-slate-950 font-bold shadow-sm'
                        : 'bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300'
                    }`}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Master Volume Strip */}
            <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800/80 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                {masterVolume === 0 ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-cyan-400" />}
                <span>Master Volume</span>
              </div>
              <div className="flex items-center gap-3 flex-1 max-w-[180px]">
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={masterVolume}
                  onChange={(e) => handleMasterVolume(Number(e.target.value))}
                  className="w-full accent-cyan-400 cursor-pointer h-1.5 bg-slate-800 rounded-lg"
                />
                <span className="text-[11px] font-mono text-cyan-400 w-8 text-right font-bold">
                  {masterVolume}%
                </span>
              </div>
            </div>

            {/* Multi-Track Independent Mixer Sliders (matching image_c5c5aad0.png) */}
            <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1 scrollbar-thin">
              {tracks.map((track) => {
                const Icon = track.icon;
                return (
                  <div
                    key={track.id}
                    className={`p-2.5 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
                      track.enabled
                        ? 'bg-slate-950/90 border-cyan-500/40'
                        : 'bg-slate-950/40 border-slate-800/60 opacity-60'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-[120px]">
                      <button
                        onClick={() => toggleTrack(track.id)}
                        className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                          track.enabled
                            ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/40'
                            : 'bg-slate-900 text-slate-500 border border-slate-800 hover:text-slate-300'
                        }`}
                        aria-label={`Toggle ${track.name}`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-xs font-semibold text-slate-200">
                        {track.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 flex-1">
                      <input
                        type="range"
                        min="0"
                        max="100"
                        disabled={!track.enabled}
                        value={track.volume}
                        onChange={(e) => handleTrackVolume(track.id, Number(e.target.value))}
                        className="w-full accent-cyan-400 cursor-pointer h-1.5 bg-slate-800 rounded-lg disabled:opacity-40"
                      />
                      <span className="text-[11px] font-mono text-slate-400 w-7 text-right">
                        {track.volume}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bottom Play/Pause All Action */}
            <div className="pt-2 flex items-center justify-between border-t border-slate-800/80">
              <p className="text-[11px] text-slate-400 leading-tight">
                Synthesized live via Web Audio API. Zero external audio downloads.
              </p>
              <button
                onClick={togglePlay}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5 fill-current" />
                    <span>Pause Soundscape</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Play Ambient</span>
                  </>
                )}
              </button>
            </div>

          </div>
        </div>
      )}
    </>
  );
};
