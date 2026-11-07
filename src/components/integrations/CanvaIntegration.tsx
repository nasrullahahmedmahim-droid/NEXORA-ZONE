import React, { useState } from 'react';
import {
  ExternalLink,
  Sparkles,
  Layout,
  Presentation,
  FileSpreadsheet,
  Image,
  Share2,
  Download,
  Upload,
  CheckCircle2,
  Lock
} from 'lucide-react';

interface CanvaTemplate {
  id: string;
  title: string;
  category: 'Presentation' | 'Infographic' | 'Mindmap' | 'Flashcards';
  thumbnailUrl: string;
  canvaUrl: string;
  description: string;
}

const CANVA_TEMPLATES: CanvaTemplate[] = [
  {
    id: 'tmpl-1',
    title: 'Computer Science Academic Slide Deck',
    category: 'Presentation',
    thumbnailUrl: 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=600&auto=format&fit=crop&q=80',
    canvaUrl: 'https://www.canva.com/templates/presentations/',
    description: '16:9 presentation slides tailored for algorithm defenses, software engineering project pitches, and seminar lectures.'
  },
  {
    id: 'tmpl-2',
    title: 'Data Structures Visual Mindmap & Tree Hierarchy',
    category: 'Mindmap',
    thumbnailUrl: 'https://images.unsplash.com/photo-1558494949-ef010cbdcc31?w=600&auto=format&fit=crop&q=80',
    canvaUrl: 'https://www.canva.com/templates/mind-maps/',
    description: 'Visual breakdown template for balanced trees, graph nodes, memory paging, and network topology.'
  },
  {
    id: 'tmpl-3',
    title: 'Algorithm Complexity & Big-O Cheat Sheet Infographic',
    category: 'Infographic',
    thumbnailUrl: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=600&auto=format&fit=crop&q=80',
    canvaUrl: 'https://www.canva.com/templates/infographics/',
    description: 'High-impact reference graphic comparing time and space complexity matrices across sorting and searching algorithms.'
  },
  {
    id: 'tmpl-4',
    title: 'Exam Flashcards & Formulas Print Kit',
    category: 'Flashcards',
    thumbnailUrl: 'https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?w=600&auto=format&fit=crop&q=80',
    canvaUrl: 'https://www.canva.com/templates/flashcards/',
    description: 'Print-ready double-sided flashcard template for hardware definitions, discrete math axioms, and calculus derivations.'
  }
];

export const CanvaIntegration: React.FC = () => {
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [connectedWorkspace, setConnectedWorkspace] = useState<boolean>(true);

  const filtered = CANVA_TEMPLATES.filter(
    (t) => activeCategory === 'All' || t.category === activeCategory
  );

  const openCanvaDesign = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-6">
      
      {/* Header Banner */}
      <div className="p-6 sm:p-8 rounded-3xl bg-slate-900/90 border border-slate-800 shadow-xl backdrop-blur-md flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20 text-[11px] font-mono font-bold uppercase">
              Canva Connect Workspace
            </span>
            <span className="text-xs text-slate-400">· Official Design Integration</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white">
            Canva Academic Design Suite
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
            Create professional slide presentations, algorithm mindmaps, study infographics, and revision posters with Canva. Directly launch project templates and export presentation assets into your NEXORA workspace.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-3 shrink-0">
          <button
            onClick={() => openCanvaDesign('https://www.canva.com/create/presentations/')}
            className="px-5 py-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-slate-950 font-bold text-xs inline-flex items-center gap-2 transition-transform active:scale-95 cursor-pointer shadow-lg shadow-cyan-500/20"
          >
            <Presentation className="w-4 h-4" />
            <span>Launch Canva Studio</span>
          </button>
        </div>
      </div>

      {/* Categories Filter Strip */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs font-semibold">
        {['All', 'Presentation', 'Mindmap', 'Infographic', 'Flashcards'].map((cat) => (
          <button
            key={cat}
            onClick={() => setActiveCategory(cat)}
            className={`px-4 py-2 rounded-xl transition-colors cursor-pointer shrink-0 ${
              activeCategory === cat
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            {cat} Templates
          </button>
        ))}
      </div>

      {/* Templates Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {filtered.map((tmpl) => (
          <div
            key={tmpl.id}
            className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-cyan-500/40 transition-all shadow-lg flex flex-col justify-between space-y-4 group"
          >
            <div className="relative h-44 rounded-2xl overflow-hidden border border-slate-800">
              <img
                src={tmpl.thumbnailUrl}
                alt={tmpl.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
              <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-slate-950/80 backdrop-blur-md text-[10px] font-mono text-cyan-300 font-bold border border-slate-700">
                {tmpl.category}
              </span>
            </div>

            <div className="space-y-1.5 flex-1">
              <h3 className="text-base font-bold text-white group-hover:text-cyan-300 transition-colors">
                {tmpl.title}
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                {tmpl.description}
              </p>
            </div>

            <div className="pt-2 flex items-center justify-between border-t border-slate-800">
              <span className="text-[11px] text-slate-400 font-mono">
                Free Academic Template
              </span>
              <button
                onClick={() => openCanvaDesign(tmpl.canvaUrl)}
                className="px-4 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 border border-cyan-500/30 text-xs font-bold text-cyan-300 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>Edit in Canva</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>

    </div>
  );
};
