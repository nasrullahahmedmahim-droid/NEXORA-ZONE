import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { appPathForTab } from '../../services/appRouting';
import { NEXORA_FEATURE_GROUPS } from '../../services/nexoraFeatures';

type Props = { onOpen: (tab: string) => void };
export const NexoraFeatureCatalog: React.FC<Props> = ({ onOpen }) => <div className="mx-auto w-full max-w-6xl px-4 py-8">
  <header className="mb-6"><p className="text-xs font-semibold uppercase tracking-[.2em] text-cyan-300">Explore NEXORA</p><h1 className="mt-2 text-3xl font-bold text-white">All features</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">A guide to the learning, planning, collaboration and practice tools available in this project. Some cloud, AI and collaboration features need account setup, provider access or database migrations.</p></header>
  <div className="space-y-6">{NEXORA_FEATURE_GROUPS.map(({ title, icon: Icon, features }) => <section key={title} aria-labelledby={`catalog-${title}`}><h2 id={`catalog-${title}`} className="mb-3 flex items-center gap-2 text-lg font-semibold text-white"><Icon size={18} className="text-cyan-300"/>{title}</h2><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{features.map(({ tab, name, description }) => <button key={`${title}-${name}`} type="button" onClick={() => onOpen(tab)} className="group rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-left transition hover:border-cyan-400/40 hover:bg-slate-800/90"><span className="flex items-start justify-between gap-3"><span className="text-sm font-semibold text-cyan-100">{name}</span><ArrowUpRight size={15} className="shrink-0 text-slate-500 group-hover:text-cyan-200"/></span><span className="mt-2 block text-xs leading-5 text-slate-400">{description}</span><span className="mt-3 block text-[10px] text-slate-600">{appPathForTab(tab)}</span></button>)}</div></section>)}</div>
</div>;
