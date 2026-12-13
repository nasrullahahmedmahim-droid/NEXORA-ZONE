import React, { useEffect, useRef, useState } from 'react';
import { NexoraLogo } from '../branding/NexoraLogo';
import { UserProfile } from '../../types';
import { Menu, X, Sun, Moon, Sparkles, BookOpen, Gamepad2, MessageSquare, User, Info, Sliders, FolderOpen, GraduationCap, CalendarDays, Code2, Calculator, Presentation, PenTool, PanelLeftClose, PanelLeftOpen, Pin, PinOff, LogOut, LayoutGrid } from 'lucide-react';
import { appPathForTab } from '../../services/appRouting';
import { WhiteMusicPlayer } from '../audio/WhiteMusicPlayer';

interface NavbarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  profile: UserProfile;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenAuthModal: () => void;
  onOpenSettings?: () => void;
  onSignOut: () => void;
  isSigningOut?: boolean;
  unreadMessages?: number;
  onExpandedChange?: (expanded: boolean) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  onSelectTab,
  profile,
  theme,
  onToggleTheme,
  onOpenAuthModal,
  onOpenSettings,
  onSignOut,
  isSigningOut = false,
  unreadMessages = 0,
  onExpandedChange
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [wideViewport, setWideViewport] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  const [tabletMenuOpen, setTabletMenuOpen] = useState(false);
  const [pinned, setPinned] = useState(() => {
    try { return window.localStorage.getItem('nexora_sidebar_pinned') !== 'false'; } catch { return true; }
  });
  const [transientExpanded, setTransientExpanded] = useState(false);
  const expanded = wideViewport ? (pinned || transientExpanded) : tabletMenuOpen;
  const [accountMenuOpen, setAccountMenuOpen] = useState<'desktop' | 'mobile' | null>(null);
  const desktopAccountMenuRef = useRef<HTMLDivElement>(null);
  const mobileAccountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => { onExpandedChange?.(expanded); }, [expanded, onExpandedChange]);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const update = () => {
      setWideViewport(media.matches);
      if (media.matches) setTabletMenuOpen(false);
    };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    setAccountMenuOpen(null);
  }, [currentTab]);
  useEffect(() => {
    if (!accountMenuOpen) return;
    const accountMenuRef = accountMenuOpen === 'mobile' ? mobileAccountMenuRef : desktopAccountMenuRef;
    const onPointerDown = (event: PointerEvent) => {
      if (!accountMenuRef.current?.contains(event.target as Node)) setAccountMenuOpen(null);
    };
    const onEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setAccountMenuOpen(null); };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onEscape);
    return () => { document.removeEventListener('pointerdown', onPointerDown); window.removeEventListener('keydown', onEscape); };
  }, [accountMenuOpen]);
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMobileMenuOpen(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', closeOnEscape); };
  }, [mobileMenuOpen]);
  useEffect(() => {
    if (!tabletMenuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setTabletMenuOpen(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [tabletMenuOpen]);

  const togglePinned = () => {
    if (!wideViewport) { setTabletMenuOpen((open) => !open); return; }
    const next = !pinned;
    setPinned(next);
    setTransientExpanded(next);
    try { window.localStorage.setItem('nexora_sidebar_pinned', String(next)); } catch { /* Keep the in-memory state if storage is unavailable. */ }
  };
  const collapseSidebar = () => {
    setTabletMenuOpen(false);
    setPinned(false); setTransientExpanded(false);
    try { window.localStorage.setItem('nexora_sidebar_pinned', 'false'); } catch { /* Keep the in-memory state if storage is unavailable. */ }
  };

  const updatePointerGlow = (event: React.PointerEvent<HTMLAnchorElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty('--pointer-x', `${event.clientX - bounds.left}px`);
    event.currentTarget.style.setProperty('--pointer-y', `${event.clientY - bounds.top}px`);
  };

  const navLinks = [
    { id: 'home', label: 'Home', icon: BookOpen },
    { id: 'routine', label: 'Routine', icon: CalendarDays },
    { id: 'qbank', label: 'QBank', icon: GraduationCap },
    { id: 'workspace', label: 'Workspace', icon: FolderOpen },
    { id: 'features', label: 'Feature Pages', icon: LayoutGrid },
    { id: 'study', label: 'Study AI', icon: Sparkles },
    { id: 'coding-lab', label: 'Coding Lab', icon: Code2 },
    { id: 'calculator', label: 'Calculator', icon: Calculator },
    { id: 'games', label: 'Games', icon: Gamepad2 },
    { id: 'messages', label: 'Messages', icon: MessageSquare },
    { id: 'classroom', label: 'LIVE CLASS', icon: Presentation },
    { id: 'meet', label: 'SMART BOARD', icon: PenTool },
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'about', label: 'About', icon: Info }
  ];

  const isSignedIn = Boolean(profile && profile.id !== 'guest' && profile.email?.includes('@'));

  const renderNavigation = (mobile = false) => navLinks.map((link) => {
    const Icon = link.icon;
    const active = currentTab === link.id;
    return <a key={link.id} href={appPathForTab(link.id, window.location.pathname)} onPointerMove={updatePointerGlow}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); onSelectTab(link.id); if (mobile) setMobileMenuOpen(false); if (!wideViewport) setTabletMenuOpen(false);
      }} aria-current={active ? 'page' : undefined} aria-label={!mobile && !expanded ? link.label : undefined} title={!mobile && !expanded ? link.label : undefined}
      className={`group/nav relative isolate flex ${mobile ? 'h-11' : 'h-[clamp(1.75rem,calc((100dvh-12.5rem)/13),2.5rem)]'} shrink-0 ${mobile || expanded ? 'w-full justify-start gap-3 px-3' : 'w-full justify-center px-0'} items-center overflow-hidden rounded-xl text-sm font-medium outline-none transition-[color,background-color,transform] duration-200 motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${active ? 'text-cyan-100' : 'text-slate-300 hover:text-white hover:-translate-y-px'}`}>
      <span aria-hidden="true" className={`absolute inset-0 -z-10 rounded-xl transition-opacity duration-300 motion-reduce:transition-none ${active ? 'opacity-100 bg-gradient-to-r from-cyan-400/20 via-blue-500/10 to-transparent' : 'opacity-0 group-hover/nav:opacity-100'}`} />
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 opacity-0 transition-opacity duration-300 group-hover/nav:opacity-100 motion-reduce:transition-none" style={{ background: 'radial-gradient(150px circle at var(--pointer-x,50%) var(--pointer-y,50%), rgba(34,211,238,.20), transparent 80%)' }} />
      {active && <span aria-hidden="true" className="absolute bottom-2 left-0 top-2 w-0.5 rounded-full bg-cyan-300 shadow-[inset_0_0_6px_rgba(34,211,238,.9)]" />}
      <Icon aria-hidden="true" className={`h-[18px] w-[18px] shrink-0 transition-transform duration-300 motion-reduce:transition-none ${active ? 'text-cyan-300' : 'group-hover/nav:scale-110 group-hover/nav:-rotate-3'}`} />
      <span className={`${mobile || expanded ? 'min-w-0 flex-1 opacity-100' : 'hidden'} truncate transition-[opacity,width] duration-200 motion-reduce:transition-none`}>{link.label}</span>
      {link.id === 'messages' && unreadMessages > 0 && <span aria-label={`${unreadMessages} unread messages`} className="absolute right-3 top-1/2 h-2.5 w-2.5 -translate-y-1/2 animate-pulse rounded-full bg-yellow-400 ring-2 ring-slate-950 motion-reduce:animate-none" />}
    </a>;
  });

  const accountActions = (mobile = false) => {
    const menuLocation = mobile ? 'mobile' : 'desktop';
    const menuRef = mobile ? mobileAccountMenuRef : desktopAccountMenuRef;
    const isAccountMenuOpen = accountMenuOpen === menuLocation;
    return <div className={`grid grid-cols-2 justify-items-center gap-1 ${mobile ? 'w-full' : 'w-full'}`}>
      <button onClick={onToggleTheme} aria-label="Toggle theme" aria-pressed={theme === 'light'} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} className={`grid shrink-0 place-items-center rounded-xl border border-slate-700/70 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 ${mobile ? 'h-9 w-9' : 'h-7 w-7'}`}><Sun className="h-4 w-4 dark:hidden"/><Moon className="hidden h-4 w-4 dark:block"/></button>
      {onOpenSettings && <button onClick={onOpenSettings} aria-label="NEXORA Settings" title="Settings & Time Zone" className={`grid shrink-0 place-items-center rounded-xl border border-slate-700/70 text-slate-400 transition-colors hover:bg-slate-800 hover:text-cyan-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 ${mobile ? 'h-9 w-9' : 'h-7 w-7'}`}><Sliders className="h-4 w-4"/></button>}
      <WhiteMusicPlayer mobile={mobile} />
      {isSignedIn ? <div ref={menuRef} className={`relative flex ${mobile ? 'w-auto' : 'w-7'}`}>
        <button type="button" onClick={() => setAccountMenuOpen((open) => open === menuLocation ? null : menuLocation)} aria-label="Open account menu" aria-haspopup="dialog" aria-expanded={isAccountMenuOpen} title="Account" className={`grid shrink-0 place-items-center rounded-full border border-cyan-400/25 bg-slate-900/80 text-[10px] font-bold text-cyan-200 transition-colors hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 ${mobile ? 'h-9 w-9' : 'h-7 w-7'}`}>
          <span className="relative grid h-6 w-6 place-items-center overflow-hidden rounded-full">{profile.displayName.slice(0,1).toUpperCase()}{profile.avatarUrl && <img src={profile.avatarUrl} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full rounded-full object-cover" onError={(event) => { event.currentTarget.style.display = 'none'; }}/>}</span>
        </button>
        {isAccountMenuOpen && <div role="dialog" aria-label="Account menu" className={`absolute z-[100] w-64 rounded-2xl border border-slate-700/80 bg-slate-950/95 p-3 shadow-2xl backdrop-blur-xl ${mobile ? 'bottom-full left-0 mb-2' : 'bottom-0 left-full ml-3'}`}>
          <div className="mb-2 min-w-0 border-b border-slate-800 px-1 pb-3"><div className="truncate text-sm font-semibold text-slate-100">{profile.displayName}</div><div className="truncate text-xs text-slate-400">{profile.email}</div>{profile.studentId && <div className="mt-1 truncate text-[10px] text-slate-500">DIU ID: {profile.studentId}</div>}</div>
          <button type="button" onClick={() => { onSelectTab('profile'); setAccountMenuOpen(null); if (mobile) setMobileMenuOpen(false); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><User className="h-3.5 w-3.5"/>Profile</button>
          {onOpenSettings && <button type="button" onClick={() => { onOpenSettings(); setAccountMenuOpen(null); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><Sliders className="h-3.5 w-3.5"/>Settings</button>}
          <button type="button" onClick={() => { setAccountMenuOpen(null); onOpenAuthModal(); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"><User className="h-3.5 w-3.5"/>Account & sync</button>
          <button type="button" disabled={isSigningOut} onClick={() => { setAccountMenuOpen(null); void onSignOut(); }} aria-busy={isSigningOut} className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-rose-300 hover:bg-rose-950/40 disabled:cursor-wait disabled:opacity-60"><LogOut className="h-3.5 w-3.5"/>{isSigningOut ? 'Signing out…' : 'Sign out'}</button>
        </div>}
      </div> : <button onClick={onOpenAuthModal} className={`grid shrink-0 place-items-center rounded-xl bg-white text-xs font-bold text-slate-950 transition-colors hover:bg-cyan-100 ${mobile ? 'h-9 w-9' : 'h-7 w-7'}`} aria-label="Sign in" title="Sign in"><User className="h-4 w-4"/></button>}
  </div>;
  };

  return <>
    <header className="sticky top-0 z-40 flex items-center justify-between border-b border-slate-800/80 bg-slate-950/90 px-[max(1rem,env(safe-area-inset-left))] py-2.5 pr-[max(1rem,env(safe-area-inset-right))] pt-[max(.625rem,env(safe-area-inset-top))] backdrop-blur-md md:hidden">
      <button onClick={() => setMobileMenuOpen(true)} aria-label="Open NEXORA navigation"><NexoraLogo size="sm" showWordmark /></button>
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={() => isSignedIn ? onSelectTab('profile') : onOpenAuthModal()} aria-label={isSignedIn ? 'Open profile' : 'Sign in'} className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full border border-cyan-400/25 bg-slate-900 text-sm font-bold text-cyan-200">
          {isSignedIn && profile.avatarUrl ? <img src={profile.avatarUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : isSignedIn ? profile.displayName.slice(0, 1).toUpperCase() : <User className="h-5 w-5" />}
        </button>
        <button onClick={() => setMobileMenuOpen(true)} aria-label="Open navigation menu" aria-expanded={mobileMenuOpen} className="grid h-11 w-11 place-items-center rounded-lg text-slate-300 hover:bg-slate-800"><Menu className="h-5 w-5"/></button>
      </div>
    </header>
    {tabletMenuOpen && <button type="button" aria-label="Close navigation" onClick={() => setTabletMenuOpen(false)} className="fixed inset-0 z-30 hidden bg-black/35 backdrop-blur-[1px] md:max-lg:block" />}
    <aside onPointerEnter={() => { if (wideViewport && !pinned) setTransientExpanded(true); }} onPointerLeave={() => { if (wideViewport && !pinned) setTransientExpanded(false); }} className={`fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-slate-700/60 bg-slate-950/85 shadow-[0_0_50px_rgba(8,145,178,.08)] backdrop-blur-2xl transition-[width] duration-300 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none md:flex ${expanded ? 'w-64 md:max-lg:w-64' : 'w-[4.5rem] md:max-lg:w-[4.5rem]'}`}>
      <div className={`grid h-[3.25rem] shrink-0 items-center ${expanded ? 'grid-cols-[36px_minmax(0,1fr)_auto] gap-2 px-3' : 'grid-cols-1 justify-items-center px-2'}`}>
        <button type="button" aria-label={expanded ? 'NEXORA sidebar' : 'Expand NEXORA sidebar'} onClick={() => { if (!expanded) setTransientExpanded(true); }} className={`rounded-xl transition-transform duration-200 hover:scale-[1.02] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 ${expanded ? 'col-span-2 col-start-1 ml-1.5 w-fit' : 'justify-self-center'}`}><NexoraLogo size="sm" showWordmark={expanded}/></button>
      </div>
      {expanded && <div className="grid h-12 shrink-0 grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2 px-3"><button type="button" onClick={collapseSidebar} aria-label="Collapse sidebar" title="Collapse sidebar" className="col-start-1 grid h-11 w-11 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300"><PanelLeftClose className="h-4 w-4"/></button>{wideViewport && <button type="button" onClick={togglePinned} aria-label={pinned ? 'Unpin sidebar' : 'Pin sidebar open'} aria-pressed={pinned} title={pinned ? 'Unpin sidebar' : 'Pin sidebar open'} className={`col-start-3 grid h-11 w-11 place-items-center rounded-lg transition-colors hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 ${pinned ? 'text-cyan-300' : 'text-slate-400'}`}>{pinned ? <Pin className="h-4 w-4"/> : <PinOff className="h-4 w-4"/>}</button>}</div>}
      {!expanded && <button type="button" onClick={() => { if (wideViewport) setTransientExpanded(true); else setTabletMenuOpen(true); }} aria-label="Pin or expand sidebar" title="Expand NEXORA navigation" className="mx-auto mb-1 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-800 hover:text-cyan-200"><PanelLeftOpen size={18}/></button>}
      <div aria-hidden="true" className={`mx-3 h-px shrink-0 bg-gradient-to-r from-transparent via-slate-700/80 to-transparent ${expanded ? '' : 'my-1'}`} />
      <nav aria-label="Primary navigation" className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain px-2 py-1.5">{renderNavigation()}</nav>
      <div className="shrink-0 border-t border-slate-800/80 p-1">{accountActions()}</div>
    </aside>
    {mobileMenuOpen && <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm md:hidden" onClick={() => setMobileMenuOpen(false)} aria-hidden="true"/>}
    <aside aria-label="Mobile navigation" aria-hidden={!mobileMenuOpen} inert={!mobileMenuOpen} className={`fixed inset-y-0 left-0 z-[80] flex w-[min(86vw,18rem)] flex-col border-r border-slate-700/70 bg-slate-950/95 shadow-2xl backdrop-blur-2xl transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none md:hidden ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}`}>
      <div className="flex h-[4.5rem] shrink-0 items-center justify-between border-b border-slate-800 px-4"><NexoraLogo size="sm" showWordmark/><button onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation" className="rounded-lg p-2 text-slate-300 hover:bg-slate-800"><X size={19}/></button></div>
      <nav aria-label="Primary navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3">{renderNavigation(true)}</nav>
      <div className="border-t border-slate-800 p-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">{accountActions(true)}</div>
    </aside>
  </>;
};
