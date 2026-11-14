import React, { useState } from 'react';
import { NexoraLogo } from '../branding/NexoraLogo';
import { UserProfile } from '../../types';
import { Menu, X, Sun, Moon, Sparkles, BookOpen, Gamepad2, MessageSquare, User, Info, CheckCircle2, Sliders, FolderOpen, GraduationCap, CalendarDays, Code2, Calculator, Presentation } from 'lucide-react';
import { appPathForTab } from '../../services/appRouting';

interface NavbarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  profile: UserProfile;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenAuthModal: () => void;
  onOpenSettings?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  onSelectTab,
  profile,
  theme,
  onToggleTheme,
  onOpenAuthModal,
  onOpenSettings
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navLinks = [
    { id: 'home', label: 'Home', icon: BookOpen },
    { id: 'routine', label: 'Routine', icon: CalendarDays },
    { id: 'qbank', label: 'QBank', icon: GraduationCap },
    { id: 'workspace', label: 'Workspace', icon: FolderOpen },
    { id: 'study', label: 'Study AI', icon: Sparkles },
    { id: 'coding-lab', label: 'Coding Lab', icon: Code2 },
    { id: 'calculator', label: 'Calculator', icon: Calculator },
    { id: 'games', label: 'Games', icon: Gamepad2 },
    { id: 'messages', label: 'Messages', icon: MessageSquare },
    { id: 'classroom', label: 'LIVE CLASS', icon: Presentation },
    { id: 'meet', label: 'SMART BOARD', icon: Presentation },
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'about', label: 'About', icon: Info }
  ];

  const isSignedIn = Boolean(profile && profile.id !== 'guest' && profile.email?.includes('@'));

  return (
    <header className="sticky top-0 z-40 w-full bg-slate-950/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-800/80">
      {/* Strict 3-Zone Top Bar Contract */}
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-8 px-4 sm:px-6 py-3.5">
        
        {/* Zone 1: Single text element Brand Wordmark */}
        <a
          href="/"
          onClick={(event) => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); onSelectTab('home'); setMobileMenuOpen(false); }}
          className="flex items-center gap-2 text-left cursor-pointer shrink-0"
        >
          <NexoraLogo size="sm" showWordmark={true} />
        </a>

        {/* Zone 2: 5–6 concise single-line text navigation links */}
        <nav className="hidden lg:flex items-center gap-5 xl:gap-7 text-sm font-medium text-slate-300 overflow-x-auto">
          {navLinks.map((link) => {
            const isActive = currentTab === link.id;
            return (
              <a
                key={link.id}
                href={appPathForTab(link.id, window.location.pathname)}
                onClick={(event) => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); onSelectTab(link.id); }}
                className={`transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 font-medium cursor-pointer ${
                  isActive
                    ? 'text-cyan-400 border-cyan-400'
                    : 'text-slate-300 hover:text-white border-transparent'
                }`}
              >
                {link.label}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: 1 Primary Action (Profile / Google Sign In + Theme toggle) */}
        <div className="flex items-center gap-3 shrink-0">
          {/* Theme switch */}
          <button
            onClick={onToggleTheme}
            aria-label="Toggle theme"
            aria-pressed={theme === 'light'}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-900 rounded-lg transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Cozy Settings switch */}
          {onOpenSettings && (
            <button
              onClick={onOpenSettings}
              aria-label="NEXORA Settings"
              className="p-2 text-slate-400 hover:text-cyan-400 hover:bg-slate-900 rounded-lg transition-colors cursor-pointer"
              title="Settings & Time Zone"
            >
              <Sliders className="w-4 h-4" />
            </button>
          )}

          {/* User Account / Google Sign-in Trigger */}
          {isSignedIn ? (
            <button
              onClick={onOpenAuthModal}
              className="flex items-center gap-2 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            >
              <div className="relative">
                <img
                  src={profile.avatarUrl}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 rounded-full object-cover ring-1 ring-cyan-500/50"
                  onError={(e) => {
                    (e.currentTarget as HTMLElement).style.display = 'none';
                  }}
                />
                <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-1 ring-slate-950" />
              </div>
              <span className="hidden sm:inline font-mono truncate max-w-[120px]">
                {profile.studentId || profile.displayName}
              </span>
            </button>
          ) : (
            <button
              onClick={onOpenAuthModal}
              className="flex items-center gap-2 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-950 font-semibold text-xs rounded-lg transition-colors cursor-pointer shadow-sm"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24">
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
              <span>Sign In</span>
            </button>
          )}

          {/* Mobile hamburger toggle */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2 text-slate-400 hover:text-white hover:bg-slate-900 rounded-lg transition-colors cursor-pointer"
            aria-label="Open mobile navigation menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-slate-800/80 bg-slate-950 px-4 py-3 space-y-1">
          {navLinks.map((link) => {
            const Icon = link.icon;
            const isActive = currentTab === link.id;
            return (
              <a
                key={link.id}
                href={appPathForTab(link.id, window.location.pathname)}
                onClick={(event) => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  onSelectTab(link.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer text-left ${
                  isActive
                    ? 'bg-cyan-500/10 text-cyan-400'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{link.label}</span>
              </a>
            );
          })}
        </div>
      )}
    </header>
  );
};
