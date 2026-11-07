import React from 'react';

interface NexoraLogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showWordmark?: boolean;
  showTagline?: boolean;
}

export const NexoraLogo: React.FC<NexoraLogoProps> = ({
  className = '',
  size = 'md',
  showWordmark = true,
  showTagline = false
}) => {
  const iconDimensions = {
    sm: 'w-6 h-6',
    md: 'w-8 h-8',
    lg: 'w-10 h-10',
    xl: 'w-16 h-16'
  }[size];

  const textSize = {
    sm: 'text-base',
    md: 'text-lg',
    lg: 'text-2xl',
    xl: 'text-4xl'
  }[size];

  return (
    <div className={`flex items-center gap-2.5 select-none ${className}`}>
      {/* NEXORA Hex-Diamond Geometric Sigil */}
      <div className={`relative ${iconDimensions} flex items-center justify-center shrink-0`}>
        <div className="absolute inset-0 bg-gradient-to-tr from-cyan-500 to-indigo-600 rounded-lg rotate-6 opacity-30 blur-[2px]" />
        <svg
          viewBox="0 0 36 36"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full relative z-10 drop-shadow-[0_2px_8px_rgba(6,182,212,0.4)]"
        >
          {/* Outer Prism Hexagon */}
          <path
            d="M18 3L32 10.5V25.5L18 33L4 25.5V10.5L18 3Z"
            stroke="url(#nexora-grad-1)"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          {/* Core Central Neural Diamond */}
          <path
            d="M18 10L25 18L18 26L11 18L18 10Z"
            fill="url(#nexora-grad-2)"
            opacity="0.85"
          />
          {/* Inner Quantum Core Point */}
          <circle cx="18" cy="18" r="2.2" fill="#38bdf8" />
          <defs>
            <linearGradient id="nexora-grad-1" x1="4" y1="3" x2="32" y2="33" gradientUnits="userSpaceOnUse">
              <stop stopColor="#06b6d4" />
              <stop offset="0.5" stopColor="#38bdf8" />
              <stop offset="1" stopColor="#818cf8" />
            </linearGradient>
            <linearGradient id="nexora-grad-2" x1="11" y1="10" x2="25" y2="26" gradientUnits="userSpaceOnUse">
              <stop stopColor="#0284c7" />
              <stop offset="1" stopColor="#6366f1" />
            </linearGradient>
          </defs>
        </svg>
      </div>

      {showWordmark && (
        <div className="flex flex-col leading-none">
          <span className={`font-extrabold tracking-tight font-sans text-slate-100 ${textSize}`}>
            NEX<span className="bg-gradient-to-r from-cyan-400 to-indigo-400 bg-clip-text text-transparent">ORA</span>
          </span>
          {showTagline && (
            <span className="text-[10px] uppercase tracking-wider text-cyan-400 font-semibold mt-1">
              Knowledge Without Limits
            </span>
          )}
        </div>
      )}
    </div>
  );
};
