import React, { useState, useEffect, useMemo } from 'react';
import { Clock, Globe, Sparkles, Moon, Sun, Sunrise, Sunset, Sliders } from 'lucide-react';

interface LiveClockProps {
  timeZone?: string;
  is24Hour?: boolean;
  onOpenSettings?: () => void;
  showGreeting?: boolean;
  className?: string;
}

export const LiveClockWidget: React.FC<LiveClockProps> = ({
  timeZone = 'Asia/Dhaka',
  is24Hour: initial24Hour = false,
  onOpenSettings,
  showGreeting = true,
  className = ''
}) => {
  const [now, setNow] = useState<Date>(new Date());
  const [is24Hour, setIs24Hour] = useState<boolean>(initial24Hour);
  const [currentTimeZone, setCurrentTimeZone] = useState<string>(timeZone);
  const [clockMode, setClockMode] = useState<'digital' | 'circular'>('circular');

  useEffect(() => {
    setCurrentTimeZone(timeZone);
  }, [timeZone]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Format parts according to selected time zone
  const timeData = useMemo(() => {
    try {
      const options: Intl.DateTimeFormatOptions = {
        timeZone: currentTimeZone,
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
        hour12: !is24Hour,
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      };

      const formatter = new Intl.DateTimeFormat('en-US', options);
      const parts = formatter.formatToParts(now);

      const partMap: Record<string, string> = {};
      parts.forEach((p) => {
        partMap[p.type] = p.value;
      });

      // Raw hours for greeting calculation (0 - 23 in target timezone)
      const hourFormatter = new Intl.DateTimeFormat('en-US', {
        timeZone: currentTimeZone,
        hour: 'numeric',
        hour12: false
      });
      const rawHour = parseInt(hourFormatter.format(now), 10) || now.getHours();

      // Seconds for circular ring (0 - 59)
      const secVal = parseInt(partMap.second || '0', 10);
      const minVal = parseInt(partMap.minute || '0', 10);
      const hrVal = parseInt(partMap.hour || '0', 10);

      // Nice timezone label
      const tzLabel = currentTimeZone === 'Asia/Dhaka' 
        ? 'Dhaka, Bangladesh (BST +6)' 
        : currentTimeZone.replace('_', ' ');

      return {
        hours: partMap.hour || '00',
        minutes: partMap.minute || '00',
        seconds: partMap.second || '00',
        dayPeriod: partMap.dayPeriod || '',
        weekday: partMap.weekday || '',
        month: partMap.month || '',
        day: partMap.day || '',
        year: partMap.year || '',
        fullDateStr: `${partMap.weekday}, ${partMap.day} ${partMap.month} ${partMap.year}`,
        numericDateStr: `${partMap.day}.${String(now.getMonth() + 1).padStart(2, '0')}.${partMap.year}`,
        rawHour,
        secVal,
        minVal,
        hrVal,
        tzLabel
      };
    } catch {
      // Fallback to local time
      const secVal = now.getSeconds();
      const minVal = now.getMinutes();
      const hrVal = is24Hour ? now.getHours() : (now.getHours() % 12 || 12);
      const dayPeriod = now.getHours() >= 12 ? 'PM' : 'AM';
      return {
        hours: String(hrVal).padStart(2, '0'),
        minutes: String(minVal).padStart(2, '0'),
        seconds: String(secVal).padStart(2, '0'),
        dayPeriod,
        weekday: now.toLocaleDateString('en-US', { weekday: 'long' }),
        month: now.toLocaleDateString('en-US', { month: 'long' }),
        day: String(now.getDate()),
        year: String(now.getFullYear()),
        fullDateStr: now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
        numericDateStr: `${String(now.getDate()).padStart(2, '0')}.${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear()}`,
        rawHour: now.getHours(),
        secVal,
        minVal,
        hrVal,
        tzLabel: 'Local Device Time'
      };
    }
  }, [now, currentTimeZone, is24Hour]);

  // Contextual academic greeting & suggestion
  const { greeting, suggestion, icon: GreetingIcon, accentColor } = useMemo(() => {
    const h = timeData.rawHour;
    if (h >= 5 && h < 12) {
      return {
        greeting: 'Good morning',
        suggestion: 'Prime time for high-cognitive tasks: Algorithm design, Discrete Math, and logic trees.',
        icon: Sunrise,
        accentColor: 'text-amber-400'
      };
    } else if (h >= 12 && h < 17) {
      return {
        greeting: 'Good afternoon',
        suggestion: 'Maintain momentum with coding lab exercises, review lecture notes, or solve MCQ sets.',
        icon: Sun,
        accentColor: 'text-cyan-400'
      };
    } else if (h >= 17 && h < 21) {
      return {
        greeting: 'Good evening',
        suggestion: 'Time to consolidate today\'s progress, review flashcard decks, and plan tomorrow.',
        icon: Sunset,
        accentColor: 'text-indigo-400'
      };
    } else {
      return {
        greeting: 'Good night',
        suggestion: 'Cozy study hours: Ambient soundscapes active for deep focus, quiet problem solving, and reflection.',
        icon: Moon,
        accentColor: 'text-purple-400'
      };
    }
  }, [timeData.rawHour]);

  // SVG Circular seconds indicator calculations (matching uploaded reference image_1f6c11c3.png)
  const radius = 96;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (timeData.secVal / 60) * circumference;

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-slate-800/80 bg-slate-900/90 backdrop-blur-md p-6 sm:p-7 shadow-lg transition-all ${className}`}>
      
      {/* Background radial glow */}
      <div className="absolute -right-16 -top-16 w-56 h-56 rounded-full bg-cyan-500/10 blur-3xl pointer-events-none" />
      <div className="absolute -left-16 -bottom-16 w-56 h-56 rounded-full bg-indigo-500/10 blur-3xl pointer-events-none" />

      {/* Top Header Row with Time Zone & Format Controls */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800/60 text-xs">
        <div className="flex items-center gap-2 text-slate-300 font-medium">
          <Globe className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
          <span className="font-mono text-cyan-400/90 font-semibold">{timeData.tzLabel}</span>
        </div>

        <div className="flex items-center gap-2">
          {/* 12h / 24h Toggle */}
          <button
            onClick={() => setIs24Hour(!is24Hour)}
            className="px-2 py-1 rounded-md bg-slate-950/80 hover:bg-slate-800 border border-slate-800 text-[11px] font-mono text-slate-300 hover:text-white transition-colors cursor-pointer"
            title="Toggle 12h / 24h format"
          >
            {is24Hour ? '24-Hour' : '12-Hour'}
          </button>

          {/* Clock Style Toggle */}
          <button
            onClick={() => setClockMode(clockMode === 'circular' ? 'digital' : 'circular')}
            className="px-2 py-1 rounded-md bg-slate-950/80 hover:bg-slate-800 border border-slate-800 text-[11px] font-mono text-slate-300 hover:text-white transition-colors cursor-pointer"
            title="Toggle Clock Dial View"
          >
            {clockMode === 'circular' ? 'Circular Dial' : 'Digital Minimal'}
          </button>

          {onOpenSettings && (
            <button
              onClick={onOpenSettings}
              className="p-1 rounded-md bg-slate-950/80 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-cyan-400 transition-colors cursor-pointer"
              title="Clock and Study Settings"
            >
              <Sliders className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Middle: Clock Display */}
      <div className="relative z-10 py-5">
        {clockMode === 'circular' ? (
          /* Circular Visual Dial inspired by image_1f6c11c3.png */
          <div className="flex flex-col md:flex-row items-center justify-around gap-6">
            
            {/* The Animated Circular Seconds Dial */}
            <div className="relative w-56 h-56 sm:w-60 sm:h-60 flex items-center justify-center shrink-0">
              {/* Outer tick marks container */}
              <div className="absolute inset-0 flex items-center justify-center">
                {Array.from({ length: 48 }).map((_, i) => {
                  const angle = (i * 360) / 48;
                  const isActive = (i / 48) <= (timeData.secVal / 60);
                  const isMajor = i % 4 === 0;
                  return (
                    <div
                      key={i}
                      className="absolute origin-center w-full h-full flex justify-center"
                      style={{ transform: `rotate(${angle}deg)` }}
                    >
                      <div
                        className={`transition-colors duration-200 ${
                          isMajor
                            ? isActive ? 'w-1 h-3.5 bg-cyan-300 rounded-full shadow-[0_0_8px_rgba(6,182,212,0.8)]' : 'w-1 h-3 bg-slate-700/60 rounded-full'
                            : isActive ? 'w-0.5 h-2 bg-indigo-400 rounded-full shadow-[0_0_4px_rgba(129,140,248,0.6)]' : 'w-0.5 h-1.5 bg-slate-800 rounded-full'
                        }`}
                        style={{ marginTop: '4px' }}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Smooth Circular Progress Arc SVG */}
              <svg className="w-48 h-48 -rotate-90 transform" viewBox="0 0 220 220">
                {/* Background Track Ring */}
                <circle
                  cx="110"
                  cy="110"
                  r={radius}
                  stroke="currentColor"
                  strokeWidth="4"
                  fill="transparent"
                  className="text-slate-800/50"
                />
                {/* Animated Seconds Glow Arc */}
                <circle
                  cx="110"
                  cy="110"
                  r={radius}
                  stroke="url(#clockGlowGradient)"
                  strokeWidth="5"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  strokeLinecap="round"
                  fill="transparent"
                  className="transition-[stroke-dashoffset] duration-500 ease-linear"
                />
                <defs>
                  <linearGradient id="clockGlowGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#06b6d4" />
                    <stop offset="50%" stopColor="#818cf8" />
                    <stop offset="100%" stopColor="#c084fc" />
                  </linearGradient>
                </defs>
              </svg>

              {/* Center Digital Readout */}
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none select-none">
                <div className="flex items-baseline justify-center gap-1">
                  <span className="text-3xl sm:text-4xl font-extrabold tracking-tight font-mono text-white drop-shadow-[0_2px_12px_rgba(6,182,212,0.3)]">
                    {timeData.hours}:{timeData.minutes}
                  </span>
                  {!is24Hour && (
                    <span className="text-xs font-bold text-cyan-400 font-mono tracking-wider ml-0.5">
                      {timeData.dayPeriod}
                    </span>
                  )}
                </div>

                {/* Animated seconds number */}
                <div className="text-[11px] font-mono text-cyan-300 font-semibold tracking-wider flex items-center gap-1 mt-0.5">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
                  <span>:{timeData.seconds}s</span>
                </div>

                <div className="text-[11px] font-medium text-slate-400 mt-1">
                  {timeData.numericDateStr}
                </div>
                <div className="text-xs font-semibold text-slate-200">
                  {timeData.weekday}
                </div>
              </div>
            </div>

            {/* Right Side: Detailed Date & Academic Suggestions */}
            <div className="flex-1 space-y-3 max-w-md">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <GreetingIcon className={`w-5 h-5 ${accentColor}`} />
                  <span className="text-lg font-bold text-white">
                    {greeting}, Scholar
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {suggestion}
                </p>
              </div>

              {/* Date Badge Banner */}
              <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800/80 flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-[10px] uppercase font-mono tracking-wider text-slate-400">
                    DIU Academic Calendar
                  </div>
                  <div className="text-xs sm:text-sm font-semibold text-cyan-300">
                    {timeData.fullDateStr}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-mono font-bold text-slate-200">
                    Week {(Math.ceil((now.getDate() + 6) / 7))}
                  </div>
                  <div className="text-[10px] text-emerald-400 font-medium">
                    Semester In Session
                  </div>
                </div>
              </div>

              {/* Quick Time zone switch pills */}
              <div className="flex items-center gap-2 pt-1 text-[11px]">
                <span className="text-slate-400 font-mono">Zones:</span>
                <button
                  onClick={() => setCurrentTimeZone('Asia/Dhaka')}
                  className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                    currentTimeZone === 'Asia/Dhaka'
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-semibold'
                      : 'text-slate-400 hover:text-white bg-slate-950'
                  }`}
                >
                  Dhaka (Default)
                </button>
                <button
                  onClick={() => setCurrentTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone)}
                  className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                    currentTimeZone === Intl.DateTimeFormat().resolvedOptions().timeZone && currentTimeZone !== 'Asia/Dhaka'
                      ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-semibold'
                      : 'text-slate-400 hover:text-white bg-slate-950'
                  }`}
                >
                  My Device
                </button>
                <button
                  onClick={() => setCurrentTimeZone('UTC')}
                  className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                    currentTimeZone === 'UTC'
                      ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40 font-semibold'
                      : 'text-slate-400 hover:text-white bg-slate-950'
                  }`}
                >
                  UTC
                </button>
              </div>
            </div>

          </div>
        ) : (
          /* Digital Minimal Mode */
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="text-4xl sm:text-5xl font-black font-mono tracking-tight text-white drop-shadow-[0_2px_14px_rgba(6,182,212,0.4)]">
                  {timeData.hours}:{timeData.minutes}:{timeData.seconds}
                </span>
                {!is24Hour && (
                  <span className="text-base font-bold text-cyan-400 font-mono tracking-wider">
                    {timeData.dayPeriod}
                  </span>
                )}
              </div>

              <div className="text-right">
                <div className="text-sm sm:text-base font-semibold text-slate-200">
                  {timeData.fullDateStr}
                </div>
                <div className="text-xs font-mono text-cyan-400">
                  {timeData.tzLabel}
                </div>
              </div>
            </div>

            {showGreeting && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-slate-950/70 border border-slate-800/80 text-xs sm:text-sm text-slate-300">
                <GreetingIcon className={`w-4 h-4 shrink-0 ${accentColor}`} />
                <span><strong className="text-white">{greeting}!</strong> {suggestion}</span>
              </div>
            )}
          </div>
        )}
      </div>

    </div>
  );
};
