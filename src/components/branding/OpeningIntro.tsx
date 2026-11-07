import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { NexoraLogo } from './NexoraLogo';
import { storageService } from '../../services/storage';

interface OpeningIntroProps {
  onComplete: () => void;
  forceShow?: boolean;
}

export const OpeningIntro: React.FC<OpeningIntroProps> = ({ onComplete, forceShow = false }) => {
  const [phase, setPhase] = useState<number>(0);
  const [visible, setVisible] = useState<boolean>(true);

  useEffect(() => {
    // If not forced and already seen, complete immediately
    if (!forceShow && storageService.hasSeenIntro()) {
      setVisible(false);
      onComplete();
      return;
    }

    // Sequence timer:
    // 0ms: background fades in & atmosphere
    // 600ms: symbol forms
    // 1400ms: wordmark & tagline
    // 2800ms: transition out
    const t1 = setTimeout(() => setPhase(1), 500);
    const t2 = setTimeout(() => setPhase(2), 1200);
    const t3 = setTimeout(() => setPhase(3), 2000);
    const t4 = setTimeout(() => {
      finishIntro();
    }, 3200);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
    };
  }, [forceShow]);

  const finishIntro = () => {
    storageService.setSeenIntro();
    setVisible(false);
    setTimeout(onComplete, 400);
  };

  if (!visible) return null;

  return (
    <AnimatePresence>
      <motion.div
        key="nexora-intro-overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.4 }}
        className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950 text-slate-100 overflow-hidden"
      >
        {/* Subtle digital atmosphere / grid lines */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(6,182,212,0.15),rgba(255,255,255,0))]" />
        <div className="absolute inset-0 bg-[radial-gradient(#1e293b_1px,transparent_1px)] [background-size:24px_24px] opacity-40" />

        {/* Ambient glow in center */}
        <motion.div
          animate={{
            scale: [1, 1.2, 1],
            opacity: [0.2, 0.45, 0.3]
          }}
          transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute w-96 h-96 rounded-full bg-cyan-500/10 blur-3xl pointer-events-none"
        />

        {/* Central Logo & Brand Animation */}
        <div className="relative z-10 flex flex-col items-center text-center px-4">
          <motion.div
            initial={{ scale: 0.6, opacity: 0, rotate: -15 }}
            animate={phase >= 1 ? { scale: 1, opacity: 1, rotate: 0 } : {}}
            transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          >
            <NexoraLogo size="xl" showWordmark={false} />
          </motion.div>

          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={phase >= 2 ? { y: 0, opacity: 1 } : {}}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className="mt-6"
          >
            <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight font-sans text-white">
              NEX<span className="bg-gradient-to-r from-cyan-400 via-sky-300 to-indigo-400 bg-clip-text text-transparent">ORA</span>
            </h1>
          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={phase >= 3 ? { opacity: 1 } : {}}
            transition={{ duration: 0.5 }}
            className="mt-3 flex items-center gap-2"
          >
            <span className="text-xs md:text-sm font-semibold tracking-widest uppercase text-cyan-400">
              Knowledge Without Limits
            </span>
          </motion.div>
        </div>

        {/* Skip button for user accessibility */}
        <button
          onClick={finishIntro}
          className="absolute bottom-8 right-8 z-20 px-4 py-2 text-xs font-medium text-slate-400 hover:text-white bg-slate-900/80 hover:bg-slate-800 border border-slate-800 rounded-lg transition-colors cursor-pointer"
        >
          Skip Intro
        </button>
      </motion.div>
    </AnimatePresence>
  );
};
