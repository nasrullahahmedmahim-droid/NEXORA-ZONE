import React from 'react';
import { ArrowLeft, ArrowRight, GraduationCap, ShieldCheck, Sparkles } from 'lucide-react';
import { NexoraLogo } from './NexoraLogo';

type Props = { onContinue: () => void; onExplore: () => void };
export const SignInPage: React.FC<Props> = ({ onContinue, onExplore }) => <main className="relative grid min-h-screen place-items-center overflow-hidden bg-transparent px-5 py-10 text-white">
  <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,rgba(30,110,255,.22),transparent_40%),radial-gradient(ellipse_at_90%_90%,rgba(164,48,255,.16),transparent_34%)]"/>
  <button onClick={onExplore} className="absolute left-5 top-5 inline-flex items-center gap-2 rounded-full border border-white/10 px-4 py-2 text-xs text-slate-300 transition hover:border-cyan-200/40 hover:text-white"><ArrowLeft size={14}/> Back to NEXORA Universe</button>
  <section className="relative w-full max-w-md rounded-[2rem] border border-cyan-200/15 bg-slate-950/70 p-7 text-center shadow-[0_35px_120px_rgba(0,0,0,.6),0_0_70px_rgba(40,130,255,.12)] backdrop-blur-2xl sm:p-10">
    <div className="mx-auto flex justify-center"><NexoraLogo size="lg" showTagline/></div>
    <div className="mx-auto mt-9 grid h-16 w-16 place-items-center rounded-2xl border border-cyan-200/20 bg-cyan-300/10 text-cyan-100 shadow-[0_0_40px_rgba(34,211,238,.12)]"><GraduationCap size={32}/></div>
    <p className="mt-6 inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-cyan-200"><Sparkles size={13}/>Your learning universe</p>
    <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Sign in to NEXORA</h1>
    <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-slate-400">Continue to your study tools, saved learning progress and student workspace.</p>
    <button onClick={onContinue} className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-cyan-300 via-sky-300 to-violet-300 px-5 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:-translate-y-0.5">Continue with Google <ArrowRight size={16}/></button>
    <div className="mt-5 flex items-start gap-2 rounded-xl border border-white/8 bg-white/[.025] p-3 text-left text-[10px] leading-5 text-slate-500"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-cyan-300"/>NEXORA continues to use its existing Google sign-in and account setup. Your saved account features remain behind sign-in.</div>
    <button onClick={onExplore} className="mt-5 text-xs text-slate-400 underline decoration-slate-600 underline-offset-4 hover:text-cyan-100">Explore the public feature universe</button>
  </section>
</main>;
