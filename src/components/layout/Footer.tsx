import React from 'react';
import { NexoraLogo } from '../branding/NexoraLogo';

interface FooterProps {
  onSelectTab: (tab: string) => void;
}

export const Footer: React.FC<FooterProps> = ({ onSelectTab }) => {
  return (
    <footer className="w-full border-t border-slate-800/80 bg-slate-950 text-slate-400 py-10 px-4 sm:px-6">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6 text-sm">
        <div className="flex flex-col items-center md:items-start gap-1">
          <NexoraLogo size="sm" showWordmark={true} />
          <p className="text-xs text-slate-400 mt-1">
            Personal learning, productivity, and academic collaboration ecosystem.
          </p>
          <p className="text-[11px] text-slate-400">
            Designed for Daffodil International University (DIU) CSE students. Independent project.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-6 text-xs text-slate-400 font-medium">
          <button onClick={() => onSelectTab('home')} className="hover:text-slate-200 transition-colors cursor-pointer">
            Home
          </button>
          <button onClick={() => onSelectTab('study')} className="hover:text-slate-200 transition-colors cursor-pointer">
            Study AI Lab
          </button>
          <button onClick={() => onSelectTab('coding-lab')} className="hover:text-slate-200 transition-colors cursor-pointer">
            Coding Lab
          </button>
          <button onClick={() => onSelectTab('games')} className="hover:text-slate-200 transition-colors cursor-pointer">
            Academic Games
          </button>
          <button onClick={() => onSelectTab('messages')} className="hover:text-slate-200 transition-colors cursor-pointer">
            Messages
          </button>
          <button onClick={() => onSelectTab('profile')} className="hover:text-slate-200 transition-colors cursor-pointer">
            Profile
          </button>
          <button onClick={() => onSelectTab('about')} className="hover:text-slate-200 transition-colors cursor-pointer">
            About & Architecture
          </button>
        </div>

        <div className="text-xs text-slate-400 text-center md:text-right">
          <span>&copy; {new Date().getFullYear()} NEXORA. Knowledge Without Limits.</span>
        </div>
      </div>
    </footer>
  );
};
