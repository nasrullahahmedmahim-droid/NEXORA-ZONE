import React, { useRef, useState } from 'react';
import { ambientSoundEngine } from '../../services/ambientAudio';
import { BookOpen, CloudRain, Flame, Music, Pause, Play, Radio, Trees, Volume2 } from 'lucide-react';

interface SoundTrackState { id: string; name: string; icon: React.ElementType; enabled: boolean; volume: number }

const DEFAULT_TRACKS: SoundTrackState[] = [
  { id: 'rain', name: 'Rain', icon: CloudRain, enabled: false, volume: 50 },
  { id: 'white_noise', name: 'White Noise', icon: Radio, enabled: false, volume: 40 },
  { id: 'fireplace', name: 'Fireplace', icon: Flame, enabled: false, volume: 50 },
  { id: 'piano', name: 'Chimes & Piano', icon: Music, enabled: false, volume: 45 },
  { id: 'wildlife', name: 'Summer Night', icon: Trees, enabled: false, volume: 35 },
  { id: 'library', name: 'Library Breeze', icon: BookOpen, enabled: false, volume: 40 }
];

export const WhiteMusicPlayer: React.FC<{ mobile?: boolean }> = ({ mobile = false }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [masterVolume, setMasterVolume] = useState(65);
  const [tracks, setTracks] = useState(DEFAULT_TRACKS);
  const hoverCloseTimer = useRef<number | null>(null);
  const openMenu = () => {
    if (hoverCloseTimer.current !== null) window.clearTimeout(hoverCloseTimer.current);
    setIsHovered(true);
  };
  const closeMenuSoon = () => {
    if (hoverCloseTimer.current !== null) window.clearTimeout(hoverCloseTimer.current);
    hoverCloseTimer.current = window.setTimeout(() => setIsHovered(false), 350);
  };

  const togglePlay = () => {
    if (isPlaying) { ambientSoundEngine.stopAll(); setIsPlaying(false); return; }
    const selected = tracks.some((track) => track.enabled)
      ? tracks
      : tracks.map((track) => ({ ...track, enabled: track.id === 'rain' || track.id === 'white_noise' }));
    setTracks(selected);
    selected.filter((track) => track.enabled).forEach((track) => ambientSoundEngine.startTrack(track.id, track.volume / 100));
    ambientSoundEngine.setMasterVolume(masterVolume / 100);
    setIsPlaying(true);
  };

  const toggleTrack = (id: string) => {
    const updated = tracks.map((track) => {
      if (track.id !== id) return track;
      const enabled = !track.enabled;
      if (enabled) ambientSoundEngine.startTrack(track.id, track.volume / 100);
      else ambientSoundEngine.stopTrack(track.id);
      return { ...track, enabled };
    });
    setTracks(updated);
    setIsPlaying(updated.some((track) => track.enabled));
  };

  const setTrackVolume = (id: string, volume: number) => {
    setTracks((current) => current.map((track) => {
      if (track.id !== id) return track;
      if (track.enabled && isPlaying) ambientSoundEngine.setTrackVolume(id, volume / 100);
      return { ...track, volume };
    }));
  };

  return <div className="relative grid h-7 w-7 place-items-center" onMouseEnter={openMenu} onMouseLeave={closeMenuSoon} onFocusCapture={openMenu} onBlurCapture={closeMenuSoon}>
    {isHovered && <section onMouseEnter={openMenu} onMouseLeave={closeMenuSoon} aria-label="Cozy Mixer sounds" className={`absolute z-[90] max-h-[min(28rem,calc(100vh-2rem))] w-[min(18rem,calc(100vw-2rem))] overflow-y-auto rounded-3xl border border-white/20 bg-slate-900/95 p-3 shadow-[0_18px_70px_rgba(90,170,210,.3)] backdrop-blur-2xl animate-in fade-in duration-150 ${mobile ? 'bottom-full left-0 mb-2' : 'bottom-0 left-full ml-3'}`}>
      <header className="mb-2 flex items-center justify-between px-1">
        <div><p className="text-xs font-bold text-white">Cozy Mixer</p><p className="text-[10px] text-cyan-100/65">White music · {isPlaying ? 'Playing' : 'Ready'}</p></div>
        <label className="flex items-center gap-1.5 text-[10px] text-white/70" title="Master volume"><Volume2 className="h-3 w-3"/><input aria-label="Master volume" type="range" min="0" max="100" value={masterVolume} onChange={(event) => { const volume = Number(event.target.value); setMasterVolume(volume); ambientSoundEngine.setMasterVolume(volume / 100); }} className="w-16 accent-cyan-200"/></label>
      </header>
      <div className="space-y-1.5">
        {tracks.map((track) => { const Icon = track.icon; return <div key={track.id} className={`flex items-center gap-2 rounded-xl px-2 py-2 transition-colors ${track.enabled ? 'bg-cyan-100/10' : 'bg-white/[0.035] hover:bg-white/[0.08]'}`}>
          <button type="button" onClick={() => toggleTrack(track.id)} aria-pressed={track.enabled} className={`flex min-w-0 flex-1 items-center gap-2 text-left text-xs ${track.enabled ? 'text-cyan-100' : 'text-slate-200'}`}><Icon className="h-3.5 w-3.5 shrink-0"/><span className="truncate">{track.name}</span>{track.enabled && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-cyan-200 shadow-[0_0_9px_rgba(165,243,252,.9)]"/>}</button>
          <input aria-label={`${track.name} volume`} type="range" min="0" max="100" value={track.volume} onChange={(event) => setTrackVolume(track.id, Number(event.target.value))} className="w-14 accent-cyan-200"/>
        </div>; })}
      </div>
      <div className="mt-2 flex gap-1.5 border-t border-white/10 pt-2">
        {[{ name: 'Rainy', enabled: ['rain', 'white_noise'] }, { name: 'Piano', enabled: ['piano', 'library'] }, { name: 'Fireplace', enabled: ['fireplace', 'rain'] }].map((preset) => <button key={preset.name} type="button" onClick={() => {
          const next = tracks.map((track) => ({ ...track, enabled: preset.enabled.includes(track.id) }));
          tracks.filter((track) => track.enabled).forEach((track) => ambientSoundEngine.stopTrack(track.id));
          next.filter((track) => track.enabled).forEach((track) => ambientSoundEngine.startTrack(track.id, track.volume / 100));
          setTracks(next); setIsPlaying(true);
        }} className="flex-1 rounded-lg bg-white/[0.06] px-2 py-1.5 text-[10px] font-medium text-slate-200 hover:bg-cyan-100/15">{preset.name}</button>)}
      </div>
    </section>}
    <button type="button" onClick={togglePlay} aria-label={isPlaying ? 'Pause ambient sounds' : 'Play ambient sounds'} aria-pressed={isPlaying} title="Cozy Mixer · hover to choose white music" className="group grid h-7 w-7 place-items-center rounded-full border border-white/40 bg-[radial-gradient(circle_at_30%_25%,rgba(255,255,255,.72),rgba(197,242,255,.22)_38%,rgba(167,139,250,.18)_70%,rgba(255,255,255,.08))] text-slate-100 shadow-[0_4px_14px_rgba(114,207,239,.22),inset_0_1px_1px_rgba(255,255,255,.62)] backdrop-blur-2xl transition-all duration-300 hover:scale-105 hover:border-cyan-100/80 hover:shadow-[0_5px_18px_rgba(114,207,239,.35),inset_0_1px_1px_rgba(255,255,255,.75)] focus:outline-none focus:ring-2 focus:ring-cyan-200/70">
      {isPlaying ? <Pause className="h-3.5 w-3.5 fill-current drop-shadow"/> : <Play className="ml-0.5 h-3.5 w-3.5 fill-current drop-shadow"/>}
      {isPlaying && <span className="absolute inset-0 -z-10 animate-ping rounded-full border border-cyan-100/30"/>}
    </button>
  </div>;
};
