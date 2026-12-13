/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { lazy, Suspense, useState, useEffect, useRef, useCallback } from 'react';
import type { User } from '@supabase/supabase-js';
import { UserProfile, Course, StudySession, DocumentItem, AcademicCourseSelection } from './types';
import { DEFAULT_PROFILE, storageService } from './services/storage';
import { supabase, syncAccountData, startAccountDataSync, flushAccountData, clearSignedInAccountData } from './services/supabase';
import { appPathForTab, resolveAppRoute } from './services/appRouting';
import { messagingService } from './services/messaging';

// Layout & Branding
import { Navbar } from './components/layout/Navbar';
import { LiquidMotionLayer } from './components/layout/LiquidMotionLayer';
import { StudyAtmosphereBackground } from './components/layout/StudyAtmosphereBackground';
import { Footer } from './components/layout/Footer';
import { OpeningIntro } from './components/branding/OpeningIntro';
import { LoginWelcomeIntro } from './components/branding/LoginWelcomeIntro';
import { PublicLandingPage } from './components/branding/PublicLandingPage';
import { SignInPage } from './components/branding/SignInPage';
import { NexoraLogo } from './components/branding/NexoraLogo';

// Modals
import { AuthModal } from './components/modals/AuthModal';
import { CurriculumImportModal } from './components/modals/CurriculumImportModal';
import { SettingsModal } from './components/modals/SettingsModal';
import { driveBackupService } from './services/driveBackup';
import { PdfReaderModal } from './components/study/PdfReaderModal';

// Home Section Components
import { LiveClockWidget } from './components/home/LiveClockWidget';
import { StudyTimer } from './components/home/StudyTimer';
import { CurriculumPlanner } from './components/home/CurriculumPlanner';
import { TodayLearning } from './components/home/TodayLearning';
import { ProgressOverview } from './components/home/ProgressOverview';
import { EngagementTracker } from './components/home/EngagementTracker';
import { StudyMode } from './components/home/StudyMode';

// Student Workspace
import { StudentWorkspace } from './components/workspace/StudentWorkspace';
import { StudyWorkspace } from './components/workspace/StudyWorkspace';
import { DedicatedFeaturePage, type DedicatedFeatureId } from './components/workspace/DedicatedFeaturePage';
import { NexoraFeatureCatalog } from './components/workspace/NexoraFeatureCatalog';

// Study AI Components
import { AiTutor } from './components/study/AiTutor';
import { NotesGenerator } from './components/study/NotesGenerator';
import { FlashcardsDeck } from './components/study/FlashcardsDeck';
import { McqPractice } from './components/study/McqPractice';
import { DocumentWorkspace } from './components/study/DocumentWorkspace';
import { StudyLibrary } from './components/study/StudyLibrary';
import { StudyAISidebar, type StudyToolId } from './components/study/StudyAISidebar';

// Integrations (Canva & ONLYOFFICE Document Editor)
import { CanvaIntegration } from './components/integrations/CanvaIntegration';
import { DocumentEditor } from './components/integrations/DocumentEditor';

// Games Components
import { GamesLanding } from './components/games/GamesLanding';
import { ChessGame } from './components/games/ChessGame';
import { QuizBattleGame } from './components/games/QuizBattleGame';
import { MemoryMatchGame } from './components/games/MemoryMatchGame';
import { TypingSpeedGame } from './components/games/TypingSpeedGame';

// Messages, Profile & About
import { RealMessagesView as MessagesView } from './components/messages/RealMessagesView';
import { ProfileView } from './components/profile/ProfileView';
import { StudentDirectory } from './components/profile/StudentDirectory';
import { AboutView } from './components/about/AboutView';

// DIU Ecosystem: Question Bank, Routine & Student Dashboard
import { QuestionBankView } from './components/qbank/QuestionBankView';
import { RoutineView } from './components/routine/RoutineView';
import { DiuStudentDashboard } from './components/dashboard/DiuStudentDashboard';
import { AcademicOverview } from './components/academic/AcademicOverview';
import { ClassroomErrorBoundary } from './components/classroom/ClassroomErrorBoundary';
const CodingLabPage = lazy(() => import('./components/coding/CodingLab').then((module) => ({ default: module.CodingLab })));
const ClassWizCalculator = lazy(() => import('./components/calculator/ClassWizCalculator').then((module) => ({ default: module.ClassWizCalculator })));

function withTimeout<T>(task: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Timed out')), timeoutMs);
    task.then((value) => { window.clearTimeout(timer); resolve(value); }, (error) => { window.clearTimeout(timer); reject(error); });
  });
}

// Icons
import {
  Sparkles,
  Bot,
  FileText,
  FolderOpen,
  ArrowLeft,
  ChevronRight,
  Clock,
  Quote,
  Flame,
  Award,
  Sliders,
  Compass,
  Layout
} from 'lucide-react';

export default function App() {
  const [meetImportAttempt, setMeetImportAttempt] = useState(0);
  const [classroomImportAttempt, setClassroomImportAttempt] = useState(0);
  const MeetWorkspace = React.useMemo(() => lazy(() => import('./components/meet/MeetWorkspace').then((module) => ({ default: module.MeetWorkspace }))), [meetImportAttempt]);
  const LiveClassroom = React.useMemo(() => lazy(() => import('./components/classroom/LiveClassroom').then((module) => ({ default: module.LiveClassroom }))), [classroomImportAttempt]);
  const [authReady, setAuthReady] = useState<boolean>(() => !supabase);
  const [profile, setProfile] = useState<UserProfile>(() => ({
    ...DEFAULT_PROFILE,
    email: '',
    id: 'guest',
    studentId: '',
    displayName: 'Guest Student'
  }));
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [messageTargetUserId, setMessageTargetUserId] = useState('');
  const handleMessageTargetHandled = useCallback(() => setMessageTargetUserId(''), []);
  useEffect(() => {
    if (profile.id === 'guest') { setUnreadMessages(0); return; }
    let active = true;
    const refresh = async () => {
      try { const conversations = await messagingService.listConversations(); if (active) setUnreadMessages(conversations.reduce((total, item) => total + item.unreadCount, 0)); }
      catch { if (active) setUnreadMessages(0); }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [profile.id]);
  const [courses, setCourses] = useState<Course[]>(storageService.getCourses());
  const [sessions, setSessions] = useState<StudySession[]>(storageService.getStudySessions());
  const [flashcards, setFlashcards] = useState(storageService.getFlashcards());
  const [academicCourses, setAcademicCourses] = useState<AcademicCourseSelection[]>(() => storageService.getAcademicProfile(profile.id)?.courses || []);
  const workspacePromoRef = useRef<HTMLDivElement>(null);
  const [workspacePromoVisible, setWorkspacePromoVisible] = useState(false);

  useEffect(() => {
    const element = workspacePromoRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') { setWorkspacePromoVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setWorkspacePromoVisible(true); observer.disconnect(); }
    }, { threshold: 0.12 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const refreshAcademicCourses = () => setAcademicCourses(storageService.getAcademicProfile(profile.id)?.courses || []);
    refreshAcademicCourses();
    window.addEventListener('nexora:academic-profile-changed', refreshAcademicCourses);
    return () => window.removeEventListener('nexora:academic-profile-changed', refreshAcademicCourses);
  }, [profile.id]);

  const [currentTab, setCurrentTab] = useState<string>(() => {
    return resolveAppRoute(window.location.pathname, window.location.search).tab;
  });
  const previousFeatureRouteRef = useRef(currentTab);
  useEffect(() => {
    const previous = previousFeatureRouteRef.current;
    if (currentTab === 'meet' && previous !== 'meet') setMeetImportAttempt((attempt) => attempt + 1);
    if (currentTab === 'classroom' && previous !== 'classroom') setClassroomImportAttempt((attempt) => attempt + 1);
    previousFeatureRouteRef.current = currentTab;
  }, [currentTab]);
  const [sidebarExpanded, setSidebarExpanded] = useState(() => {
    try { return window.localStorage.getItem('nexora_sidebar_pinned') !== 'false'; } catch { return true; }
  });
  const handleSidebarExpandedChange = useCallback((expanded: boolean) => setSidebarExpanded(expanded), []);
  const [studySidebarWidth, setStudySidebarWidth] = useState<0 | 64 | 256>(() => {
    try {
      const visible = window.localStorage.getItem('nexora_study_sidebar_visible') !== 'false';
      const pinned = window.localStorage.getItem('nexora_study_sidebar_pinned') !== 'false';
      return visible ? pinned ? 256 : 64 : 0;
    } catch { return 256; }
  });
  const [studyToolsMobileOpen, setStudyToolsMobileOpen] = useState(false);
  const handleStudySidebarWidthChange = useCallback((width: 0 | 64 | 256) => setStudySidebarWidth(width), []);
  const [studySubTab, setStudySubTab] = useState<
    'tutor' | 'document' | 'flashcards' | 'notes' | 'mcq' | 'library' | 'editor' | 'canva'
  >(() => {
    const tool = new URLSearchParams(window.location.search).get('tool');
    return ['tutor', 'document', 'flashcards', 'notes', 'mcq', 'library', 'editor', 'canva'].includes(tool || '') ? tool as any : 'tutor';
  });
  const handleSelectStudyTool = useCallback((tool: StudyToolId) => {
    setStudySubTab(tool);
    setStudyToolsMobileOpen(false);
  }, []);
  const [activeGameId, setActiveGameId] = useState<string | null>(() => {
    const game = new URLSearchParams(window.location.search).get('game');
    return ['chess', 'quiz-battle', 'memory-match', 'typing-speed'].includes(game || '') ? game : null;
  });
  const [keepClassroomMounted, setKeepClassroomMounted] = useState(() => {
    try { return resolveAppRoute(window.location.pathname, window.location.search).tab === 'classroom' || Boolean(sessionStorage.getItem('nexora_active_classroom')); }
    catch { return resolveAppRoute(window.location.pathname, window.location.search).tab === 'classroom'; }
  });
  const [qbankFocusId, setQbankFocusId] = useState<number | null>(null);

  // PDF Viewer Modal
  const [selectedPdfDoc, setSelectedPdfDoc] = useState<DocumentItem | null>(null);

  // Intro & Modals
  const [showIntro, setShowIntro] = useState<boolean>(!storageService.hasSeenIntro());
  const [forceIntro, setForceIntro] = useState<boolean>(false);
  const [showLoginWelcome, setShowLoginWelcome] = useState<boolean>(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState<boolean>(false);
  const [accountSyncError, setAccountSyncError] = useState<string>('');
  const [signOutNotice, setSignOutNotice] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const signingOutRef = useRef(false);
  const [driveReadyUserId, setDriveReadyUserId] = useState<string>('');

  // Cozy Settings
  const [timeZone, setTimeZone] = useState<string>(() => localStorage.getItem('nexora_tz') || 'Asia/Dhaka');
  const [is24Hour, setIs24Hour] = useState<boolean>(() => localStorage.getItem('nexora_24h') === 'true');
  const [ambientParticles, setAmbientParticles] = useState<boolean>(() => localStorage.getItem('nexora_particles') !== 'false');

  // Theme
  const [theme, setTheme] = useState<'dark' | 'light'>(() => storageService.getProfile().theme || 'dark');
  const currentAcademicProfile = storageService.getAcademicProfile(profile.id);

  useEffect(() => {
    const refreshRestoredAccountData = () => {
      const restoredProfile = storageService.getProfile();
      setProfile(restoredProfile);
      setTheme(restoredProfile.theme || 'dark');
      setCourses(storageService.getCourses());
      setSessions(storageService.getStudySessions());
      setFlashcards(storageService.getFlashcards());
      setAcademicCourses(storageService.getAcademicProfile(restoredProfile.id)?.courses || []);
    };
    window.addEventListener('nexora:account-data-restored', refreshRestoredAccountData);
    return () => window.removeEventListener('nexora:account-data-restored', refreshRestoredAccountData);
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('drive_connected') === '1') { sessionStorage.setItem('nexora_drive_connected', '1'); url.searchParams.delete('drive_connected'); setIsSettingsModalOpen(true); }
    const driveError = url.searchParams.get('drive_error');
    if (driveError) { sessionStorage.setItem('nexora_drive_error', driveError); url.searchParams.delete('drive_error'); }
    if (driveError || window.location.search.includes('drive_connected')) window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  }, []);

  useEffect(() => {
    if (!driveReadyUserId) return;
    let timer: number | undefined;
    const onBackupNeeded = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { void driveBackupService.status().then((status) => status.connected ? driveBackupService.backup() : undefined).catch((error) => console.warn('Google Drive backup could not be updated:', error)); }, 1800);
    };
    window.addEventListener('nexora:backup-needed', onBackupNeeded);
    return () => { window.clearTimeout(timer); window.removeEventListener('nexora:backup-needed', onBackupNeeded); };
  }, [driveReadyUserId]);

  useEffect(() => {
    if (!supabase) return;
    let activeUserId = '';
    let syncingUserId = '';
    let stopSync = () => {};
    let disposed = false;
    let authResolved = false;
    let initialSessionTimer: number | undefined;
    let activationVersion = 0;

    const applyAuthUser = (user: User) => {
      const saved = storageService.getProfile();
      const base = saved.id === user.id || saved.id === 'guest' ? saved : { ...DEFAULT_PROFILE };
      const email = user.email || '';
      const googleName = String(user.user_metadata?.full_name || user.user_metadata?.name || '');
      const registrationIdFromAuth = email.match(/\b\d{2}[0-3]-\d{2}-\d{3}\b/)?.[0]
        || googleName.match(/\b\d{2}[0-3]-\d{2}-\d{3}\b/)?.[0];
      const studentId = registrationIdFromAuth || base.studentId || '';
      const updated: UserProfile = {
        ...base,
        id: user.id,
        email,
        displayName: googleName || email.split('@')[0] || 'Student',
        avatarUrl: user.user_metadata?.avatar_url || user.user_metadata?.picture || base.avatarUrl,
        studentId
      };
      storageService.saveProfile(updated);
      setProfile(updated);
      setAuthReady(true);
    };

    const activateAccount = async (user: User) => {
      if (activeUserId === user.id) { applyAuthUser(user); setDriveReadyUserId(user.id); return; }
      setDriveReadyUserId('');
      if (syncingUserId === user.id) return;
      const version = ++activationVersion;
      stopSync();
      syncingUserId = user.id;
      try {
        const localDataChanged = await syncAccountData(user.id);
        if (disposed || version !== activationVersion) return;
        applyAuthUser(user);
        setAccountSyncError('');
        if (localDataChanged) {
          // Persist authenticated profile fields merged after restoring the remote
          // snapshot. Rehydrate React state from the restore event instead of reloading.
          await flushAccountData(user.id);
          if (disposed || version !== activationVersion) return;
        }
        activeUserId = user.id;
        setDriveReadyUserId(user.id);
        stopSync = startAccountDataSync(user.id, (error) => {
          console.error('Account progress sync failed:', error);
          setAccountSyncError(`Progress sync failed: ${error instanceof Error ? error.message : 'run supabase/SUPABASE_ACCOUNT_SYNC.sql in the Supabase SQL Editor and confirm the nexora_user_data_owner_only policy.'}`);
        });
      } catch (error) {
        if (disposed || version !== activationVersion) return;
        applyAuthUser(user);
        activeUserId = '';
        setDriveReadyUserId('');
        console.error('Could not load this account’s saved progress.', error);
        setAccountSyncError(`Progress sync failed: ${error instanceof Error ? error.message : 'run supabase/SUPABASE_ACCOUNT_SYNC.sql in the Supabase SQL Editor and confirm the nexora_user_data_owner_only policy.'}`);
      } finally {
        if (version === activationVersion) syncingUserId = '';
      }
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user) {
        authResolved = true;
        setAuthReady(true);
        window.clearTimeout(initialSessionTimer);
        // Put the authenticated identity in React immediately. Progress restore may take
        // longer (or fail because the sync table is not installed), but login must stick.
        applyAuthUser(session.user);
        if (event === 'SIGNED_IN') {
          setIsAuthModalOpen(false);
          setSignOutNotice('');
          try {
            const pending = JSON.parse(sessionStorage.getItem('nexora_oauth_return_to') || 'null') as { path?: string; createdAt?: number } | null;
            sessionStorage.removeItem('nexora_oauth_return_to');
            if (pending?.path?.startsWith('/') && Number.isFinite(pending.createdAt)
              && Date.now() - Number(pending.createdAt) < 15 * 60_000) {
              const target = new URL(pending.path, window.location.origin);
              if (target.origin === window.location.origin) {
                window.history.replaceState(window.history.state, '', `${target.pathname}${target.search}${target.hash}`);
                window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
              }
            }
          } catch {
            sessionStorage.removeItem('nexora_oauth_return_to');
          }
        }
        window.setTimeout(async () => {
          if (disposed) return;
          await activateAccount(session.user);
        }, 0);
      } else {
        // INITIAL_SESSION can briefly be null while Supabase consumes the OAuth callback.
        // Do not overwrite the guest profile until initial session detection has settled.
        if (event === 'INITIAL_SESSION') {
          window.clearTimeout(initialSessionTimer);
          initialSessionTimer = window.setTimeout(async () => {
            if (disposed || authResolved) return;
            // Confirm the persisted session with the shared client before treating
            // the initial null notification as a genuine signed-out state.
            const { data, error } = await supabase!.auth.getSession();
            if (disposed || authResolved) return;
            if (data.session?.user) {
              authResolved = true;
              applyAuthUser(data.session.user);
              setAuthReady(true);
              await activateAccount(data.session.user);
              return;
            }
            if (error) console.error('Could not confirm the initial Supabase session.', error);
            authResolved = true;
            setAuthReady(true);
            activationVersion++;
            activeUserId = '';
            syncingUserId = '';
            stopSync();
            clearSignedInAccountData();
            setAccountSyncError('');
            const signedOut: UserProfile = { ...DEFAULT_PROFILE, id: 'guest', email: '', displayName: 'Guest Student' };
            storageService.saveProfile(signedOut);
            setProfile(signedOut);
          }, 1500);
          return;
        }
        authResolved = true;
        setAuthReady(true);
        activationVersion++;
        activeUserId = '';
        syncingUserId = '';
        stopSync();
        clearSignedInAccountData();
        setAccountSyncError('');
        const signedOut: UserProfile = { ...DEFAULT_PROFILE, id: 'guest', email: '', displayName: 'Guest Student' };
        storageService.saveProfile(signedOut);
        setProfile(signedOut);
      }
    });

    void (async () => {
      // PKCE callback codes are normally consumed automatically by Supabase. Keep
      // legacy fragment handling for sessions created by an older app build.
      const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const accessToken = fragment.get('access_token');
      const refreshToken = fragment.get('refresh_token');
      if (accessToken && refreshToken) {
        const { data, error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken
        });
        if (error) {
          window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
          console.error('Could not establish the returned Google session.', error);
          const message = /invalid api key/i.test(error.message)
            ? 'Supabase rejected the configured publishable key. Replace VITE_SUPABASE_ANON_KEY with the publishable key from this same Supabase project (Settings → API Keys), then restart the dev server.'
            : `Google sign-in could not be completed: ${error.message}`;
          setAccountSyncError(message);
        } else if (data.session?.user) {
          window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}`);
          authResolved = true;
          applyAuthUser(data.session.user);
          setIsAuthModalOpen(false);
          await activateAccount(data.session.user);
        }
      }

      const { data, error } = await supabase.auth.getSession();
      authResolved = true;
      setAuthReady(true);
      if (error) {
        console.error('Could not restore the Supabase session.', error);
        setAccountSyncError(`Google session could not be restored: ${error.message}`);
      }
      if (data.session?.user) {
        applyAuthUser(data.session.user);
        await activateAccount(data.session.user);
      }
    })();
    return () => {
      disposed = true;
      window.clearTimeout(initialSessionTimer);
      stopSync();
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
    }
  }, [theme]);

  const toggleTheme = () => {
    const nextTheme: 'dark' | 'light' = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    const updatedProfile: UserProfile = { ...profile, theme: nextTheme };
    setProfile(updatedProfile);
    storageService.saveProfile(updatedProfile);
  };

  const handleUpdateCourses = (newCourses: Course[]) => {
    setCourses(newCourses);
    storageService.saveCourses(newCourses);

    const completedCount = newCourses
      .flatMap((c) => c.chapters.flatMap((ch) => ch.topics))
      .filter((t) => t.completed).length;

    const updatedProfile = {
      ...profile,
      stats: {
        ...profile.stats,
        completedTopics: completedCount
      }
    };
    setProfile(updatedProfile);
    storageService.saveProfile(updatedProfile);
  };

  const handleSessionComplete = (newSession: StudySession) => {
    storageService.addStudySession(newSession);
    setSessions(storageService.getStudySessions());
    setProfile(storageService.getProfile());
  };

  const handleSignOut = async () => {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setSigningOut(true);
    setSignOutNotice('');
    setDriveReadyUserId('');
    const warnings: string[] = [];
    try {
      if (supabase && profile.id !== 'guest') {
        // Scope "local" clears this browser session before attempting remote token revocation,
        // so account sign-out does not depend on Supabase database availability or quota.
        try {
          const { error } = await withTimeout(supabase.auth.signOut({ scope: 'local' }), 1800);
          if (error) warnings.push('This browser is signed out, but Supabase could not confirm remote session revocation.');
        } catch (error) {
          console.warn('Supabase local sign-out acknowledgement failed:', error);
          warnings.push('This browser session was cleared, but Supabase did not confirm remote session revocation.');
        }
      }

      const freshProfile: UserProfile = { ...DEFAULT_PROFILE, id: 'guest', displayName: 'Guest Student', email: '' };
      setProfile(freshProfile);
      storageService.saveProfile(freshProfile);
      setIsAuthModalOpen(false);
      setSignOutNotice(warnings.join(' '));
      clearSignedInAccountData();
      // Replace the protected URL so Back cannot restore an authenticated route.
      window.history.replaceState({ tab: 'home' }, '', '/');
      setCurrentTab('home');
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    } catch (error) {
      setSignOutNotice(`Could not sign out: ${error instanceof Error ? error.message : 'Please retry.'}`);
    } finally {
      signingOutRef.current = false;
      setSigningOut(false);
    }
  };

  const replayIntro = () => {
    setForceIntro(true);
    setShowIntro(true);
  };

  const handleChangeTimeZone = (tz: string) => {
    setTimeZone(tz);
    localStorage.setItem('nexora_tz', tz);
  };

  const handleToggle24Hour = () => {
    const nextVal = !is24Hour;
    setIs24Hour(nextVal);
    localStorage.setItem('nexora_24h', String(nextVal));
  };

  const handleToggleAmbientParticles = () => {
    const nextVal = !ambientParticles;
    setAmbientParticles(nextVal);
    localStorage.setItem('nexora_particles', String(nextVal));
  };

  const handleSelectTab = (tab: string) => {
    setCurrentTab(tab);
    setActiveGameId(null);
    if (tab === 'classroom') setKeepClassroomMounted(true);
    const nextPath = appPathForTab(tab, window.location.pathname);
    if (window.location.pathname !== nextPath) window.history.pushState({ tab }, '', nextPath);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenSignIn = (nextPath?: string) => {
    const safePath = nextPath?.startsWith('/') && !nextPath.startsWith('//') ? nextPath : '/';
    const signInUrl = `/sign-in?next=${encodeURIComponent(safePath)}`;
    setCurrentTab('sign-in');
    setIsAuthModalOpen(false);
    if (`${window.location.pathname}${window.location.search}` !== signInUrl) window.history.pushState({ tab: 'sign-in' }, '', signInUrl);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (currentTab === 'classroom') setKeepClassroomMounted(true);
    const nextPath = appPathForTab(currentTab, window.location.pathname);
    if (window.location.pathname !== nextPath) window.history.pushState({ tab: currentTab }, '', nextPath);
  }, [currentTab]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (currentTab === 'study') {
      if (studySubTab === 'tutor') params.delete('tool'); else params.set('tool', studySubTab);
    } else if (currentTab !== 'meet') params.delete('tool');
    if (currentTab === 'games' && activeGameId) params.set('game', activeGameId);
    else if (currentTab !== 'games') params.delete('game');
    const query = params.toString();
    const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextUrl) window.history.replaceState(window.history.state, '', nextUrl);
  }, [currentTab, studySubTab, activeGameId]);

  useEffect(() => {
    const syncRoute = () => {
      const params = new URLSearchParams(window.location.search);
      const route = resolveAppRoute(window.location.pathname, window.location.search);
      setCurrentTab(route.tab);
      if (route.tab === 'study') {
        const tool = params.get('tool');
        if (tool && ['tutor', 'document', 'flashcards', 'notes', 'mcq', 'library', 'editor', 'canva'].includes(tool)) setStudySubTab(tool as any);
      }
      if (route.tab === 'games') setActiveGameId(params.get('game'));
      if (route.tab === 'classroom') setKeepClassroomMounted(true);
    };
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  useEffect(() => {
    if (profile.id === 'guest' || !['sign-in','nexora-universe'].includes(currentTab)) return;
    const next = new URLSearchParams(window.location.search).get('next');
    const safeNext = next?.startsWith('/') && !next.startsWith('//') ? next : '/';
    const target = new URL(safeNext, window.location.origin);
    const tab = resolveAppRoute(target.pathname, target.search).tab;
    const route = tab === 'sign-in' || tab === 'nexora-universe' ? '/' : `${target.pathname}${target.search}${target.hash}`;
    const destination = new URL(route, window.location.origin);
    window.history.replaceState(window.history.state, '', `${destination.pathname}${destination.search}${destination.hash}`);
    setCurrentTab(resolveAppRoute(destination.pathname, destination.search).tab);
  }, [profile.id, currentTab]);

  const appWallpaper = <StudyAtmosphereBackground theme={theme} className="fixed inset-0" src="/assets/study-workspace-rain.mp4" overlayClassName={theme === 'dark' ? 'bg-slate-950/25' : 'bg-white/15'} />;
  const landingWallpaper = <StudyAtmosphereBackground theme={theme} className="fixed inset-0" src={theme === 'dark' ? '/assets/bb.mp4' : '/assets/ww.mp4'} overlayClassName={theme === 'dark' ? 'bg-slate-950/10' : 'bg-white/5'} />;

  if (supabase && !authReady) return <>{appWallpaper}<div className="relative z-10 grid min-h-screen place-items-center bg-slate-950/25 text-sm text-cyan-100 backdrop-blur-[1px]"><div className="flex items-center gap-3"><span className="h-2 w-2 animate-ping rounded-full bg-cyan-300"/>Restoring your NEXORA session…</div></div></>;
  if (profile.id === 'guest' && !['home', 'nexora-universe', 'sign-in'].includes(currentTab)) {
    if (window.location.pathname !== '/') window.history.replaceState({ tab: 'home' }, '', '/');
    return <>{landingWallpaper}<PublicLandingPage onSignIn={handleOpenSignIn} theme={theme} onToggleTheme={toggleTheme}/>{signOutNotice && <div role="status" className="fixed inset-x-4 top-4 z-[120] mx-auto max-w-2xl rounded-xl border border-amber-400/30 bg-slate-950/95 px-4 py-3 text-sm text-amber-100 shadow-2xl">{signOutNotice}</div>}</>;
  }
  if (profile.id !== 'guest' && ['sign-in','nexora-universe'].includes(currentTab)) return <>{appWallpaper}<div className="relative z-10 grid min-h-screen place-items-center bg-slate-950/25 text-sm text-cyan-100 backdrop-blur-[1px]">Opening your NEXORA workspace…</div></>;
  if (currentTab === 'sign-in') return <>{appWallpaper}<div className="relative z-10"><SignInPage onContinue={() => setIsAuthModalOpen(true)} onExplore={() => handleSelectTab('nexora-universe')}/>{signOutNotice && <div role="status" className="fixed inset-x-4 top-4 z-[120] mx-auto max-w-2xl rounded-xl border border-amber-400/30 bg-slate-950/80 px-4 py-3 text-sm text-amber-100 shadow-2xl">{signOutNotice}</div>}<AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} profile={profile} onSignOut={handleSignOut} isSigningOut={signingOut} syncError={accountSyncError}/></div></>;
  if (profile.id === 'guest' && ['home','nexora-universe'].includes(currentTab) && (currentTab === 'nexora-universe' || (window.location.pathname.replace(/\/+$/, '') || '/') === '/')) return <>{landingWallpaper}<PublicLandingPage onSignIn={handleOpenSignIn} theme={theme} onToggleTheme={toggleTheme}/>{signOutNotice && <div role="status" className="fixed inset-x-4 top-4 z-[120] mx-auto max-w-2xl rounded-xl border border-amber-400/30 bg-slate-950/95 px-4 py-3 text-sm text-amber-100 shadow-2xl">{signOutNotice}</div>}</>;

  return (
    <>
    {appWallpaper}
    <div className={`${currentTab === 'classroom' ? 'h-dvh overflow-hidden' : 'min-h-dvh'} relative z-10 min-w-0 w-full bg-transparent text-slate-100 flex flex-col font-sans transition-[padding,color] duration-300 motion-reduce:transition-none selection:bg-cyan-500 selection:text-slate-950 md:pl-[4.5rem] ${sidebarExpanded ? 'lg:pl-64' : 'lg:pl-[4.5rem]'} ${currentTab === 'study' && studySidebarWidth === 256 ? 'lg:pr-64' : currentTab === 'study' && studySidebarWidth === 64 ? 'lg:pr-16' : 'lg:pr-0'}`}>
      <LiquidMotionLayer />
      
      {/* Dynamic Background: Ambient Glow & Particles Layer */}
      {ambientParticles && (
        <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
          <div className="absolute -top-32 -left-32 w-96 h-96 rounded-full bg-cyan-600/10 blur-[130px] animate-pulse" />
          <div className="absolute top-1/3 -right-32 w-[30rem] h-[30rem] rounded-full bg-indigo-600/10 blur-[160px] animate-pulse" style={{ animationDelay: '2s' }} />
          <div className="absolute -bottom-32 left-1/3 w-[28rem] h-[28rem] rounded-full bg-purple-600/8 blur-[150px] animate-pulse" style={{ animationDelay: '4s' }} />
        </div>
      )}

      {/* Animated Opening Experience Sequence (First visit) */}
      {showIntro && (
        <OpeningIntro
          forceShow={forceIntro}
          onComplete={() => {
            setShowIntro(false);
            setForceIntro(false);
            window.dispatchEvent(new Event('nexora:resume-wallpaper'));
          }}
        />
      )}

      {/* Login Welcome Intro */}
      {showLoginWelcome && (
        <LoginWelcomeIntro
          displayName={profile.displayName}
          onComplete={() => {
            setShowLoginWelcome(false);
            window.dispatchEvent(new Event('nexora:resume-wallpaper'));
          }}
        />
      )}

      {/* Top Navigation */}
      <Navbar
        currentTab={currentTab}
        onSelectTab={handleSelectTab}
        profile={profile}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        onSignOut={handleSignOut}
        isSigningOut={signingOut}
        unreadMessages={unreadMessages}
        onExpandedChange={handleSidebarExpandedChange}
      />

      {signOutNotice && <div role="status" className="relative z-20 mx-auto mt-3 flex w-[min(94%,80rem)] items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-950/50 px-4 py-3 text-xs text-amber-100">
        <span>{signOutNotice}</span>
        <button type="button" onClick={() => setSignOutNotice('')} aria-label="Dismiss sign-out notice" className="rounded-lg px-2 py-1 text-amber-200 hover:bg-amber-900/50">Dismiss</button>
      </div>}

      {accountSyncError && <div role="alert" className="relative z-20 mx-auto mt-3 flex w-[min(94%,80rem)] flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-950/50 px-4 py-3 text-xs text-amber-200">
        <span>Account sync needs attention. {accountSyncError}</span>
        <button type="button" onClick={() => setIsAuthModalOpen(true)} className="rounded-lg border border-amber-400/30 px-3 py-1.5 font-semibold text-amber-100 hover:bg-amber-900/40">View sign-in and sync details</button>
      </div>}

      {/* Main Content Viewport */}
      <main className={`relative ${currentTab === 'classroom' ? 'z-0 flex min-h-0 flex-1 flex-col overflow-hidden p-0' : ['focus-room','study-workspace'].includes(currentTab) ? 'z-10 flex-1 space-y-8' : 'z-10 nexora-content flex-1 space-y-8'} min-w-0 w-full`}>
        {currentTab !== 'classroom' && <EngagementTracker module={currentTab} />}
        
        {/* ==================== 1. HOME TAB ==================== */}
        {currentTab === 'home' && (
          <div className="space-y-8 animate-in fade-in duration-300">
            
            {/* Live Clock & Date Widget (Asia/Dhaka default with Circular Dial) */}
            <LiveClockWidget
              timeZone={timeZone}
              is24Hour={is24Hour}
              onOpenSettings={() => setIsSettingsModalOpen(true)}
            />

            {/* Cozy Study Zone Hero Section */}
            <div className="nexora-liquid-surface relative rounded-3xl overflow-hidden border border-slate-800 bg-slate-900/90 p-6 sm:p-8 shadow-xl">
              <div className="relative z-10 max-w-2xl space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                  <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 font-semibold tracking-wider uppercase">
                    COZY STUDY ZONE
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="text-slate-400">DIU {currentAcademicProfile?.departmentName || profile.department || 'Academic'} Hub</span>
                </div>

                <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight text-white">
                  Welcome to NEXORA, {profile.displayName}
                </h1>

                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-xl">
                  Knowledge Without Limits. Your study workspace for document analysis, AI generated notes, flashcards, practice exams, and academic progress.
                </p>

                {/* Quick Action Shortcuts Strip */}
                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <button
                    onClick={() => { setCurrentTab('study'); setStudySubTab('tutor'); }}
                    className="px-4 py-2 bg-gradient-to-r from-cyan-500 to-sky-500 hover:from-cyan-400 hover:to-sky-400 text-slate-950 font-bold text-xs rounded-xl flex items-center gap-1.5 transition-transform active:scale-95 cursor-pointer shadow-md"
                  >
                    <Bot className="w-3.5 h-3.5" />
                    <span>Launch AI Tutor</span>
                  </button>

                  <button
                    onClick={() => setCurrentTab('workspace')}
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 text-cyan-300 text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>My Student Workspace</span>
                  </button>

                  <button
                    onClick={() => setCurrentTab('games')}
                    className="px-3 py-2 bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>Play Academic Games</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Background Digital Lab Image Accent */}
              <div className="absolute right-0 top-0 bottom-0 w-2/5 hidden md:block opacity-25 pointer-events-none overflow-hidden">
                <img
                  src="/src/assets/images/hero_nexora_digital_lab_1793898200395.jpg"
                  alt="Nexora Digital Lab"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-slate-900 via-transparent to-transparent" />
              </div>
            </div>

            <div ref={workspacePromoRef} className={`rounded-3xl border border-cyan-500/20 bg-gradient-to-br from-cyan-950/35 via-slate-900/90 to-indigo-950/30 p-6 shadow-xl transition-all duration-500 sm:p-8 motion-reduce:transition-none ${workspacePromoVisible ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'}`}>
              <div className="flex flex-col items-start justify-between gap-5 md:flex-row md:items-center">
                <div className="max-w-2xl space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-300">A calmer way to study</span>
                  <h2 className="text-2xl font-black tracking-tight text-white sm:text-3xl">Your Study Space, Your Way.</h2>
                  <p className="text-sm leading-relaxed text-slate-300">Read, write, code, draw, and learn — all in one connected workspace.</p>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <button onClick={() => setCurrentTab('meet')} className="rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-[11px] font-semibold text-slate-300 hover:border-cyan-500/30 hover:text-cyan-200">Open Smart Board</button>
                    <button onClick={() => setCurrentTab('coding-lab')} className="rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-[11px] font-semibold text-slate-300 hover:border-cyan-500/30 hover:text-cyan-200">Open Coding Environment</button>
                    <button onClick={() => { setCurrentTab('study'); setStudySubTab('document'); }} className="rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-[11px] font-semibold text-slate-300 hover:border-cyan-500/30 hover:text-cyan-200">Open documents</button>
                  </div>
                </div>
                <a href="/study-workspace" onClick={(event) => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); setCurrentTab('study-workspace'); } }} className="group relative isolate inline-flex shrink-0 items-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-cyan-400 via-sky-400 to-indigo-400 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-cyan-500/30 active:translate-y-0 motion-safe:animate-[pulse_3s_ease-in-out_infinite] motion-reduce:animate-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300">
                  <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 z-0 w-1/3 -translate-x-[150%] -skew-x-12 bg-white/35 blur-sm transition-transform duration-700 group-hover:translate-x-[450%] motion-reduce:transition-none" />
                  <FolderOpen className="relative z-10 h-4 w-4 transition-transform duration-300 group-hover:scale-110 motion-reduce:transition-none" />
                  <span className="relative z-10">Open My Workspace</span>
                  <ChevronRight className="relative z-10 h-4 w-4 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transition-none" />
                </a>
              </div>
              <div aria-hidden="true" className="mt-6 hidden grid-cols-3 gap-3 md:grid">
                <div className="rounded-xl border border-slate-700/70 bg-slate-950/50 p-3"><div className="mb-3 h-2 w-20 rounded bg-cyan-400/50"/><div className="space-y-2"><div className="h-2 rounded bg-slate-700"/><div className="h-2 w-4/5 rounded bg-slate-800"/><div className="h-16 rounded-lg border border-slate-800 bg-white/5"/></div></div>
                <div className="rounded-xl border border-slate-700/70 bg-slate-950/50 p-3"><div className="mb-3 flex gap-1"><i className="h-2 w-8 rounded bg-cyan-400/50"/><i className="h-2 w-8 rounded bg-slate-700"/><i className="h-2 w-8 rounded bg-slate-700"/></div><div className="grid h-24 grid-cols-4 gap-1">{Array.from({ length: 12 }, (_, index) => <i key={index} className="rounded bg-indigo-400/10"/>)}</div></div>
                <div className="rounded-xl border border-slate-700/70 bg-slate-950/50 p-3"><div className="mb-3 h-2 w-16 rounded bg-violet-400/50"/><div className="space-y-2 font-mono text-[9px] text-slate-500"><p><span className="text-cyan-300">const</span> focus = true;</p><p><span className="text-indigo-300">study</span>(materials);</p><p className="mt-4 h-2 w-2/3 rounded bg-slate-800"/></div></div>
              </div>
            </div>

            {/* Motivational Scholar Quote Card */}
            <div className="p-4 sm:p-5 rounded-2xl bg-slate-900/70 border border-cyan-500/20 backdrop-blur-md flex items-center gap-4 shadow-sm">
              <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center shrink-0 text-cyan-400">
                <Quote className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <p className="text-xs sm:text-sm text-slate-200 italic font-serif">
                  "The future depends on what you do today."
                </p>
                <div className="text-[11px] font-mono text-cyan-400">
                  — Mahatma Gandhi
                </div>
              </div>
            </div>

            {/* Split: Study Timer + Today's Learning */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5">
                <StudyTimer
                  ownerId={profile.id}
                  onSessionComplete={handleSessionComplete}
                  activeCourseCode={academicCourses[0]?.name || 'Independent'}
                  activeCourseTitle={academicCourses[0]?.name || 'Independent Study'}
                />
              </div>

              <div className="lg:col-span-7">
                <TodayLearning
                  sessions={sessions}
                  flashcards={flashcards}
                  courses={courses}
                  onNavigateToStudy={(sub) => {
                    setCurrentTab('study');
                    if (sub) setStudySubTab(sub as any);
                  }}
                  onNavigateToGames={(gameId) => {
                    setCurrentTab('games');
                    if (gameId) setActiveGameId(gameId);
                  }}
                />
              </div>
            </div>

            <StudyMode userId={profile.id} />

            {/* Department-aware syllabus coverage tracker */}
            <CurriculumPlanner userId={profile.id} />

            {/* Progress Overview Analytics */}
            <ProgressOverview profile={profile} sessions={sessions} timeZone={timeZone} />

            {/* Personal Academic Tracker (real DIUQBank courses + paper progress) */}
            <AcademicOverview
              profile={profile}
              onOpenQBank={() => {
                setCurrentTab('qbank');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />

            {/* Personalized DIU Student Dashboard (routine + question bank) */}
            <DiuStudentDashboard
              profile={profile}
              is24Hour={is24Hour}
              onNavigate={(tab) => {
                setCurrentTab(tab);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenQuestion={(id) => {
                setQbankFocusId(id);
                setCurrentTab('qbank');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />

          </div>
        )}

        {/* ==================== 2. STUDENT WORKSPACE TAB ==================== */}
        {currentTab === 'workspace' && (
          <div className="animate-in fade-in duration-300">
            <StudentWorkspace
              profile={profile}
              timeZone={timeZone}
              onNavigateTab={(tab, sub) => {
                setCurrentTab(tab);
                if (sub) setStudySubTab(sub as any);
              }}
              onOpenPdfReader={(doc) => setSelectedPdfDoc(doc)}
            />
          </div>
        )}

        {currentTab === 'study-workspace' && <StudyWorkspace profile={profile} theme={theme} onSignIn={() => setIsAuthModalOpen(true)} initialTool="reader" />}
        {currentTab === 'focus-room' && <StudyWorkspace profile={profile} theme={theme} onSignIn={() => setIsAuthModalOpen(true)} forceFocusMode />}
        {currentTab === 'features' && <NexoraFeatureCatalog onOpen={handleSelectTab}/>}
        {(['booknote','pomodoro','study-locker','focus-guardian','knowledge-graph','learning-twin','academic-navigator','viva','academic-achievements','research-intelligence','mistake-dna','academic-recovery'] as string[]).includes(currentTab) && <DedicatedFeaturePage key={currentTab} id={currentTab as DedicatedFeatureId} profile={profile} theme={theme} onSignIn={() => setIsAuthModalOpen(true)} onNavigateTab={handleSelectTab} onSessionComplete={handleSessionComplete}/>}

        {/* ==================== 3. STUDY AI TAB ==================== */}
        {currentTab === 'study' && (
          <div className="min-w-0 animate-in fade-in duration-300">
            <StudyAISidebar activeTool={studySubTab} onSelectTool={handleSelectStudyTool} mobileOpen={studyToolsMobileOpen} onMobileOpenChange={setStudyToolsMobileOpen} onLayoutWidthChange={handleStudySidebarWidthChange} />
            <div className="mb-4 flex min-w-0 items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
              <div className="min-w-0"><h1 className="truncate text-base font-bold text-slate-100">Study AI Workspace</h1><p className="mt-0.5 hidden text-xs text-slate-500 sm:block">AI study tools, documents, notes, and practice</p></div>
              <button type="button" onClick={() => setStudyToolsMobileOpen(true)} className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-violet-300/20 bg-violet-500/10 px-3 py-2 text-xs font-semibold text-violet-100 transition-colors hover:bg-violet-500/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300 lg:hidden" aria-label="Open Study AI tools"><Sparkles className="h-4 w-4"/>Tools</button>
            </div>
            <div className="min-w-0">{studySubTab === 'tutor' && <AiTutor />}
              {studySubTab === 'document' && <DocumentWorkspace onNavigateToFlashcards={() => setStudySubTab('flashcards')} onNavigateToExam={() => setStudySubTab('mcq')} onNavigateToNotes={() => setStudySubTab('notes')} />}
              {studySubTab === 'flashcards' && <FlashcardsDeck />}
              {studySubTab === 'notes' && <NotesGenerator />}
              {studySubTab === 'mcq' && <McqPractice />}
              {studySubTab === 'library' && <StudyLibrary />}
              {studySubTab === 'editor' && <DocumentEditor />}
              {studySubTab === 'canva' && <CanvaIntegration />}
            </div>
          </div>
        )}

        {currentTab === 'coding-lab' && (
          <div className="h-[calc(100dvh-8rem)] min-h-[540px] animate-in fade-in duration-300">
            <Suspense fallback={<div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-sm text-slate-400">Opening Coding Lab…</div>}>
              <CodingLabPage userId={profile.id} displayName={profile.displayName} compactWorkspace />
            </Suspense>
          </div>
        )}

        {currentTab === 'calculator' && (
          <div className="animate-in fade-in duration-300">
            <Suspense fallback={<div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-sm text-slate-400">Opening Scientific Calculator…</div>}>
              <ClassWizCalculator />
            </Suspense>
          </div>
        )}

        {/* ==================== 4. GAMES TAB ==================== */}
        {currentTab === 'games' && (
          <div className="animate-in fade-in duration-300">
            {activeGameId ? (
              <div className="space-y-4">
                <button
                  onClick={() => setActiveGameId(null)}
                  className="flex items-center gap-1.5 text-xs text-cyan-400 hover:underline font-semibold cursor-pointer mb-2"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Games Arcade</span>
                </button>

                {activeGameId === 'chess' && <ChessGame currentUser={profile} />}
                {activeGameId === 'quiz-battle' && <QuizBattleGame />}
                {activeGameId === 'memory-match' && <MemoryMatchGame />}
                {activeGameId === 'typing-speed' && <TypingSpeedGame />}
              </div>
            ) : (
              <GamesLanding onSelectGame={(gameId) => setActiveGameId(gameId)} />
            )}
          </div>
        )}

        {/* ==================== 5. DIU QUESTION BANK TAB ==================== */}
        {currentTab === 'qbank' && (
          <QuestionBankView
            profile={profile}
            focusQuestionId={qbankFocusId}
            onFocusConsumed={() => setQbankFocusId(null)}
            onOpenStudyTool={(sub) => {
              setCurrentTab('study');
              setStudySubTab(sub);
            }}
          />
        )}

        {/* ==================== 6. DIU ROUTINE TAB ==================== */}
        {currentTab === 'routine' && (
          <RoutineView profile={profile} is24Hour={is24Hour} />
        )}

        {/* ==================== 7. MESSAGES TAB ==================== */}
        {currentTab === 'messages' && (
          <div className="animate-in fade-in duration-300">
            <MessagesView currentUser={profile} targetUserId={messageTargetUserId} onTargetHandled={handleMessageTargetHandled} />
          </div>
        )}

        {currentTab === 'meet' && (
          <ClassroomErrorBoundary featureName="Smart Board" retryKey={meetImportAttempt} active onRetry={() => setMeetImportAttempt((attempt) => attempt + 1)} onHome={() => handleSelectTab('home')}>
            <Suspense fallback={<div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-sm text-slate-400">Opening NEXORA Smart Board…</div>}>
              <MeetWorkspace profile={profile} theme={theme} onSignIn={() => setIsAuthModalOpen(true)} />
            </Suspense>
          </ClassroomErrorBoundary>
        )}

        {keepClassroomMounted && <div hidden={currentTab !== 'classroom'} className={currentTab === 'classroom' ? 'min-h-0 flex-1' : ''}><ClassroomErrorBoundary featureName="Live Classroom" retryKey={classroomImportAttempt} active={currentTab === 'classroom'} onRetry={() => setClassroomImportAttempt((attempt) => attempt + 1)} onHome={() => handleSelectTab('home')}><Suspense fallback={<div className="mx-auto min-h-[50vh] max-w-5xl rounded-3xl border border-slate-800 bg-slate-900 p-8 text-sm text-slate-300">Opening NEXORA Live Classroom…</div>}><LiveClassroom profile={profile} theme={theme} onSignIn={() => setIsAuthModalOpen(true)} timeZone={timeZone} is24Hour={is24Hour} /></Suspense></ClassroomErrorBoundary></div>}

        {/* ==================== 8. PROFILE TAB ==================== */}
        {currentTab === 'profile' && (
          <div className="animate-in fade-in duration-300">
            <ProfileView
              profile={profile}
              courses={courses}
              sessions={sessions}
              timeZone={timeZone}
              onUpdateProfile={(updated) => setProfile(updated)}
              onSignOut={handleSignOut}
              isSigningOut={signingOut}
              onOpenStudents={() => handleSelectTab('students')}
              theme={theme}
              onToggleTheme={toggleTheme}
            />
          </div>
        )}

        {currentTab === 'students' && <div className="animate-in fade-in duration-300"><StudentDirectory profile={profile} theme={theme} onBack={() => handleSelectTab('profile')} onMessage={(userId) => { setMessageTargetUserId(userId); handleSelectTab('messages'); }} /></div>}

        {/* ==================== 9. ABOUT TAB ==================== */}
        {currentTab === 'about' && (
          <div className="animate-in fade-in duration-300">
            <AboutView
              onReplayIntro={replayIntro}
              onPreviewWelcome={() => setShowLoginWelcome(true)}
            />
          </div>
        )}

      </main>

      {/* Mozilla PDF.js Reader Modal */}
      <PdfReaderModal
        document={selectedPdfDoc}
        isOpen={Boolean(selectedPdfDoc)}
        onClose={() => setSelectedPdfDoc(null)}
      />

      {/* Global Modals */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        profile={profile}
        onSignOut={handleSignOut}
        isSigningOut={signingOut}
        syncError={accountSyncError}
      />

      <CurriculumImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImport={handleUpdateCourses}
        existingCourses={courses}
      />

      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        timeZone={timeZone}
        onChangeTimeZone={handleChangeTimeZone}
        is24Hour={is24Hour}
        onToggle24Hour={handleToggle24Hour}
        theme={theme}
        onToggleTheme={toggleTheme}
        onPreviewWelcome={() => setShowLoginWelcome(true)}
        ambientParticles={ambientParticles}
        onToggleAmbientParticles={handleToggleAmbientParticles}
        userId={driveReadyUserId || undefined}
      />

      {/* Footer */}
      {currentTab !== 'classroom' && <Footer onSelectTab={handleSelectTab} />}

    </div>
    </>
  );
}
