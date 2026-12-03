import React, { useState } from 'react';
import { UserProfile } from '../../types';
import { supabase, isSupabaseConfigured, supabaseConfigurationError } from '../../services/supabase';
import { X, CheckCircle, ShieldCheck, LogOut, AlertTriangle } from 'lucide-react';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfile;
  onSignOut: () => void;
  isSigningOut?: boolean;
  syncError?: string;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  profile,
  onSignOut,
  isSigningOut = false,
  syncError
}) => {
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    setIsAuthenticating(true);
    setErrorMessage(null);
    if (!isSupabaseConfigured || !supabase) {
      setIsAuthenticating(false);
      setErrorMessage(supabaseConfigurationError || 'Google sign-in is not configured.');
      return;
    }

    try {
      // Google returns to the app root. Preserve deep links such as a classroom
      // invite or shared Smart Board so a second account lands back in the room.
      sessionStorage.setItem('nexora_oauth_return_to', JSON.stringify({
        path: `${window.location.pathname}${window.location.search}${window.location.hash}`,
        createdAt: Date.now()
      }));
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin }
      });
      if (error) throw error;
    } catch (err: any) {
      setIsAuthenticating(false);
      setErrorMessage(err?.message || 'Google sign-in could not be started. Check the Supabase Google provider settings.');
    }
  };

  const isSignedIn = Boolean(profile && profile.id !== 'guest' && profile.email?.includes('@'));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-3 [padding-top:max(.75rem,env(safe-area-inset-top))] [padding-bottom:max(.75rem,env(safe-area-inset-bottom))] bg-slate-950/80 backdrop-blur-sm">
      <div className="relative my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-slate-800 bg-slate-900 p-4 text-slate-100 shadow-2xl sm:p-6">
        
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-cyan-400" />
            <h3 className="text-base font-bold text-white">Google-Only Authentication</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="py-5 space-y-4">
          
          {errorMessage && (
            <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">{errorMessage}</p>
              </div>
            </div>
          )}

          {syncError && <p role="alert" className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs text-amber-300">{syncError}</p>}

          {isSignedIn ? (
            /* Current Authenticated User Card */
            <div className="p-4 bg-slate-950/70 rounded-xl border border-emerald-500/30 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-semibold uppercase text-emerald-400 flex items-center gap-1">
                  <CheckCircle className="w-3.5 h-3.5" />
                  <span>Google account connected</span>
                </span>
                <span className="text-[10px] bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 px-2 py-0.5 rounded font-mono">
                  Active account
                </span>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <img
                  src={profile.avatarUrl}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-full object-cover ring-2 ring-emerald-500/40"
                />
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-sm text-white truncate">{profile.displayName}</div>
                  <div className="text-xs text-slate-300 font-mono truncate">{profile.email}</div>
                  <div className="text-[11px] text-cyan-400 font-mono mt-0.5">
                    DIU ID: {profile.studentId} · {profile.department}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-3.5 bg-slate-950/60 rounded-xl border border-slate-800 text-xs text-slate-300 space-y-1">
              <p className="font-semibold text-white">Sign In to Save Academic Progress</p>
              <p className="text-slate-400 text-[11px]">
                NEXORA strictly uses Google authentication. No passwords or registration required.
              </p>
            </div>
          )}

          {!isSignedIn && <div className="space-y-2.5">
            <button
              onClick={handleGoogleSignIn}
              disabled={isAuthenticating}
              className="w-full flex items-center justify-center gap-3 px-4 py-3 bg-white hover:bg-slate-100 text-slate-900 font-semibold text-xs sm:text-sm rounded-xl transition-all shadow-md cursor-pointer disabled:opacity-70"
            >
              {/* Google Brand SVG Logo */}
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              <span>{isAuthenticating ? 'Connecting to Google...' : 'Continue with Google'}</span>
            </button>

          </div>}

        </div>

        {/* Footer */}
        <div className="flex items-center justify-between pt-4 border-t border-slate-800">
          {isSignedIn ? (
            <button
              onClick={onSignOut}
              disabled={isSigningOut}
              aria-busy={isSigningOut}
              className="flex items-center gap-1.5 text-xs text-rose-400 hover:text-rose-300 font-medium transition-colors cursor-pointer disabled:cursor-wait disabled:opacity-60"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{isSigningOut ? 'Signing out…' : 'Sign Out'}</span>
            </button>
          ) : (
            <div />
          )}

          <button
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
};
