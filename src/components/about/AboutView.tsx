import React from 'react';
import { NexoraLogo } from '../branding/NexoraLogo';
import {
  Sparkles,
  Compass,
  Target,
  ShieldCheck,
  Play,
  Users,
  GraduationCap,
  Cpu,
  Layers,
  Heart,
  Facebook,
  Instagram,
  Youtube,
  ExternalLink
} from 'lucide-react';

interface AboutViewProps {
  onReplayIntro: () => void;
  onPreviewWelcome?: () => void;
}

export const AboutView: React.FC<AboutViewProps> = ({ onReplayIntro, onPreviewWelcome }) => {
  return (
    <div className="space-y-10 max-w-4xl mx-auto pb-12">
      
      {/* Official Nexora Cozy Study Zone Artwork Banner */}
      <div className="relative rounded-3xl overflow-hidden border border-cyan-500/30 shadow-2xl bg-slate-950">
        <img
          src="/assets/aistudio/image_d5c48141.png"
          alt="NEXORA Cozy Study Zone Official Artwork"
          referrerPolicy="no-referrer"
          className="w-full h-64 sm:h-80 md:h-96 object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/40 to-transparent" />
        
        <div className="absolute bottom-6 left-6 right-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-xs font-bold uppercase tracking-wider">
              <Sparkles className="w-3 h-3 text-cyan-400" />
              <span>Cozy Study Zone</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight drop-shadow-md">
              NEXORA
            </h1>
            <p className="text-xs sm:text-sm text-cyan-200/90 font-medium">
              Knowledge Without Limits · Daffodil International University CSE
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onReplayIntro}
              className="px-3.5 py-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-cyan-500/40 text-xs font-semibold text-cyan-300 inline-flex items-center gap-1.5 backdrop-blur-md transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Replay Intro</span>
            </button>
            {onPreviewWelcome && (
              <button
                onClick={onPreviewWelcome}
                className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer"
              >
                <span>Welcome View</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Project team */}
      <div className="space-y-5">
        <div className="flex items-center gap-2.5">
          <Users className="w-5 h-5 text-cyan-400" />
          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
            Meet the Creator &amp; Team
          </h2>
        </div>
        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
          NEXORA was originated and created by Nasrullah Ahmed Mahim, who established the product vision and leads its development, coordination, strategy, and branding with contributions from the team.
        </p>

        <div className="grid grid-cols-1 gap-6">
          
          {/* Founder and original inventor: Nasrullah */}
          <div className="p-6 rounded-2xl bg-slate-900/90 border border-slate-800 hover:border-cyan-500/40 transition-all shadow-lg flex flex-col sm:flex-row gap-5 items-center sm:items-start text-center sm:text-left">
            <div className="relative shrink-0">
              <img
                src="/assets/aistudio/nasrullah_17925714.jpg"
                alt="Nasrullah Ahmed Mahim - Founder and Original Inventor of NEXORA"
                referrerPolicy="no-referrer"
                className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl object-cover object-top ring-2 ring-cyan-500/50 shadow-md"
              />
              <span className="absolute -bottom-1 -right-1 px-2 py-0.5 rounded-full bg-cyan-500 text-[10px] font-bold text-slate-950 font-mono">
                DIU 70
              </span>
            </div>

            <div className="space-y-2 flex-1">
              <div>
                <h3 className="text-lg font-bold text-white">NASRULLAH AHMED MAHIM</h3>
                <p className="mt-1 text-sm font-semibold text-cyan-300">Founder &amp; Original Inventor of NEXORA</p>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 text-xs text-cyan-400 font-mono mt-0.5">
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>Department: Computer Science &amp; Engineering</span>
                </div>
              </div>

              <div className="space-y-1 text-xs text-slate-300">
                <p><span className="text-slate-500">Registration ID:</span> 253-15-774</p>
                <p><span className="text-slate-500">University:</span> Daffodil International University</p>
              </div>
              <div className="pt-1">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">NEXORA responsibilities</h4>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">AI Builder · Project Manager · Lead Project Architect · AI Product Developer · Visionary &amp; Concept Creator · Project Strategist · Technology &amp; Innovation Lead · Marketing &amp; Branding Lead</p>
                <p className="mt-1 text-xs text-slate-400">Originated the NEXORA concept and established its vision; leads product direction and coordinates development with the team.</p>
              </div>
              <div className="pt-1">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Social profiles</h4>
                <div className="mt-2 flex flex-wrap justify-center gap-2 sm:justify-start">
                  <a href="https://www.facebook.com/share/1Dn5GiU9XY/" target="_blank" rel="noopener noreferrer" aria-label="Facebook profile" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-300"><Facebook size={14} />Facebook<ExternalLink size={11} /></a>
                  <a href="https://www.youtube.com/@NasrullahAhmed666" target="_blank" rel="noopener noreferrer" aria-label="YouTube main primary channel" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-300"><Youtube size={14} />YouTube · Main</a>
                  <a href="https://www.youtube.com/@Nasrullah-666" target="_blank" rel="noopener noreferrer" aria-label="YouTube secondary channel" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-300"><Youtube size={14} />YouTube · Secondary</a>
                  <a href="https://www.instagram.com/nasrullah_evaan?cnvx=MTMzNnZzaDdoZ25haA==" target="_blank" rel="noopener noreferrer" aria-label="Instagram profile" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-300"><Instagram size={14} />Instagram<ExternalLink size={11} /></a>
                </div>
              </div>
            </div>
          </div>

          {/* Contest teammate: Mehedi Hasan Rifat */}
          <div className="p-6 rounded-2xl bg-slate-900/90 border border-slate-800 hover:border-indigo-500/40 transition-all shadow-lg flex flex-col sm:flex-row gap-5 items-center sm:items-start text-center sm:text-left">
            <div className="relative shrink-0">
              <img
                src="/assets/aistudio/mehedi_hasan_rifat.jpeg"
                alt="Mehedi Hasan Rifat, Team-mate for the Contest"
                className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl object-cover object-top ring-2 ring-indigo-400/40 shadow-md"
              />
              <span className="absolute -bottom-1 -right-1 px-2 py-0.5 rounded-full bg-indigo-400 text-[10px] font-bold text-slate-950 font-mono">
                TEAMMATE
              </span>
            </div>

            <div className="space-y-2 flex-1">
              <div>
                <h3 className="text-lg font-bold text-white">Mehedi Hasan Rifat</h3>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 text-xs text-indigo-300 font-mono mt-0.5">
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>Computer Science &amp; Engineering · DIU Batch 70</span>
                </div>
              </div>

              <div className="space-y-1 text-xs text-slate-300">
                <p><span className="text-slate-500">Role:</span> Team-mate for the Contest</p>
                <p><span className="text-slate-500">University:</span> Daffodil International University</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mission & Vision Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-6 bg-slate-900/90 border border-slate-800 rounded-2xl space-y-2">
          <div className="flex items-center gap-2 text-cyan-400 mb-1">
            <Target className="w-5 h-5" />
            <h3 className="font-bold text-white text-base">Our Mission</h3>
          </div>
          <p className="text-xs md:text-sm text-slate-300 leading-relaxed">
            Make learning more accessible, organized, interactive, and effective. By consolidating syllabus competency tracking, AI problem-solving, and deliberate practice into a single unified space, students spend less time struggling with scattered notes and more time mastering concepts.
          </p>
        </div>

        <div className="p-6 bg-slate-900/90 border border-slate-800 rounded-2xl space-y-2">
          <div className="flex items-center gap-2 text-indigo-400 mb-1">
            <Compass className="w-5 h-5" />
            <h3 className="font-bold text-white text-base">Our Vision</h3>
          </div>
          <p className="text-xs md:text-sm text-slate-300 leading-relaxed">
            Create a flexible, boundless learning ecosystem that can expand seamlessly beyond a single university, curriculum, or academic department. Knowledge belongs to curious minds without artificial constraints.
          </p>
        </div>
      </div>

      {/* Core Architectural Pillars */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-2">
          <Cpu className="w-5 h-5 text-cyan-400" />
          <h3 className="font-bold text-slate-100 text-lg">Cozy Study Zone & Ecosystem Capabilities</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="p-4 bg-slate-950/70 border border-slate-800/80 rounded-xl space-y-1.5">
            <div className="font-bold text-cyan-400">1. Cozy Study Zone</div>
            <p className="text-slate-400 leading-relaxed">
              Ambient Web Audio sound generator (Rain, White Noise, Fireplace), live Dhaka clock with animated circular dial, and focus timer.
            </p>
          </div>

          <div className="p-4 bg-slate-950/70 border border-slate-800/80 rounded-xl space-y-1.5">
            <div className="font-bold text-cyan-400">2. AI Learning Lab</div>
            <p className="text-slate-400 leading-relaxed">
              @NEXORA AI supports tutoring, structured notes, spaced-repetition flashcards, and document Q&A.
            </p>
          </div>

          <div className="p-4 bg-slate-950/70 border border-slate-800/80 rounded-xl space-y-1.5">
            <div className="font-bold text-cyan-400">3. Playable Academic Games</div>
            <p className="text-slate-400 leading-relaxed">
              Tactical chess engine with legal move validation, competitive Quiz Battle, CS Memory Match, and real-time Typing Speed benchmark.
            </p>
          </div>
        </div>
      </div>

      {/* Disclaimer and Institutional Context */}
      <div className="p-5 bg-slate-950/60 border border-slate-800/80 rounded-xl text-xs text-slate-400 leading-relaxed space-y-2">
        <div className="flex items-center gap-2 text-slate-300 font-semibold">
          <ShieldCheck className="w-4 h-4 text-cyan-400" />
          <span>Academic Independence Notice</span>
        </div>
        <p>
          NEXORA is an independently architected student productivity tool built to support Daffodil International University (DIU) CSE students. NEXORA is not officially affiliated with or endorsed by Daffodil International University. Course syllabi, outlines, and benchmarks are curated reference frameworks and remain fully editable.
        </p>
      </div>

    </div>
  );
};
