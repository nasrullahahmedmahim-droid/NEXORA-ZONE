import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Sparkles, BookOpen, ChevronRight, X } from 'lucide-react';

interface LoginWelcomeIntroProps {
  displayName?: string;
  onComplete: () => void;
  autoDismissMs?: number;
}

export const LoginWelcomeIntro: React.FC<LoginWelcomeIntroProps> = ({
  displayName = 'Scholar',
  onComplete,
  autoDismissMs = 4500
}) => {
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      handleClose();
    }, autoDismissMs);

    return () => clearTimeout(timer);
  }, [autoDismissMs]);

  const handleClose = () => {
    setIsVisible(false);
    setTimeout(() => {
      onComplete();
    }, 400);
  };

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.5 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 backdrop-blur-xl p-4 select-none"
        >
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-cover bg-center opacity-30"
            style={{ backgroundImage: "url('/assets/aistudio/image_d5c48141.png')" }}
          />
          <div aria-hidden="true" className="absolute inset-0 bg-slate-950/65" />

          {/* Subtle floating ambient background particles */}
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-cyan-500/10 rounded-full blur-[120px] animate-pulse" />
            <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-indigo-500/15 rounded-full blur-[140px] animate-pulse" style={{ animationDelay: '1.5s' }} />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 bg-purple-500/10 rounded-full blur-[100px]" />
          </div>

          {/* Skip Button in Top Right */}
          <div className="absolute top-6 right-6 z-20">
            <button
              onClick={handleClose}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700/60 text-xs font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              <span>Skip</span>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Central Welcome Card */}
          <motion.div
            initial={{ scale: 0.92, opacity: 0, y: 15 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: -10 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 max-w-lg w-full text-center space-y-6 px-6 py-10 rounded-3xl border border-cyan-500/20 bg-slate-900/70 shadow-2xl backdrop-blur-2xl"
          >
            {/* Ambient Room Graphic Accent */}
            <div className="mx-auto w-24 h-24 relative flex items-center justify-center">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-tr from-cyan-500/20 to-indigo-500/30 blur-md animate-pulse" />
              <div className="relative w-20 h-20 rounded-2xl bg-slate-950 border border-cyan-500/40 flex items-center justify-center shadow-inner">
                {/* Nexora Modern Monogram */}
                <span className="text-3xl font-black bg-gradient-to-br from-cyan-400 via-sky-300 to-indigo-400 bg-clip-text text-transparent">
                  N
                </span>
                <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-cyan-400 animate-ping opacity-75" />
              </div>
            </div>

            {/* Title & Cozy Study Zone Badge */}
            <div className="space-y-2">
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2, duration: 0.6 }}
                className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-xs font-bold tracking-widest uppercase"
              >
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                <span>COZY STUDY ZONE</span>
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.35, duration: 0.6 }}
                className="text-3xl sm:text-4xl font-black tracking-tight text-white drop-shadow-[0_2px_12px_rgba(6,182,212,0.3)]"
              >
                Welcome to NEXORA
              </motion.h1>

              {displayName && (
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.45, duration: 0.5 }}
                  className="text-base text-cyan-300 font-medium"
                >
                  Hello, {displayName}
                </motion.p>
              )}
            </div>

            {/* Tagline & Peaceful message */}
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.55, duration: 0.6 }}
              className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-sm mx-auto"
            >
              "Your personal space to learn, focus, explore, and grow."
            </motion.p>

            {/* Enter Button */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.7, duration: 0.5 }}
              className="pt-2"
            >
              <button
                onClick={handleClose}
                className="px-6 py-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 text-slate-950 font-bold text-sm inline-flex items-center gap-2 shadow-lg shadow-cyan-500/20 transition-all active:scale-95 cursor-pointer"
              >
                <span>Enter Your Study Space</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </motion.div>

          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
