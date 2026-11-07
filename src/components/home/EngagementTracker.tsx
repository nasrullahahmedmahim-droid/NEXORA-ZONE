import React, { useEffect } from 'react';
import { learningIntelligence } from '../../services/learningIntelligence';
import { storageService } from '../../services/storage';

/** Website engagement is recorded separately from intentional study sessions. */
export const EngagementTracker: React.FC<{ module: string }> = ({ module }) => {
  useEffect(() => {
    const tabId = sessionStorage.getItem('nexora_engagement_tab') || `tab_${crypto.randomUUID?.() || Date.now()}`;
    sessionStorage.setItem('nexora_engagement_tab', tabId);
    let lastTick = Date.now();
    let lastCountedTick = Date.now();
    let lastInteraction = 0;
    let activeSessionId = '';
    let sessions = learningIntelligence.getEngagementSessions();
    learningIntelligence.recordEvent({ studentId: storageService.getProfile()?.id || 'guest', eventType: 'module_visit', module });

    const startSession = (now: number) => {
      activeSessionId = `eng_${tabId}_${now}`;
      sessions = [...sessions, { id: activeSessionId, startedAt: new Date(now).toISOString(), activeSeconds: 0, modules: {} }];
    };
    const finishSession = (now: number) => {
      if (!activeSessionId) return;
      const finishedId = activeSessionId;
      const delta = document.visibilityState === 'visible' && lastInteraction > 0 && now - lastInteraction <= 60_000
        ? Math.max(0, Math.min(now, lastInteraction + 60_000) - Math.max(lastCountedTick, lastInteraction))
        : 0;
      const deltaSeconds = Math.floor(delta / 1000);
      sessions = sessions.map((session) => session.id === finishedId ? {
        ...session,
        activeSeconds: session.activeSeconds + deltaSeconds,
        modules: { ...session.modules, [module]: (session.modules[module] || 0) + deltaSeconds },
        endedAt: new Date(now).toISOString()
      } : session);
      lastTick = now;
      lastCountedTick = now;
      activeSessionId = '';
      learningIntelligence.saveEngagementSessions(sessions);
      const session = sessions.find((item) => item.id === finishedId);
      if (session) learningIntelligence.syncEngagementSession(session);
      const lease = localStorage.getItem('nexora_engagement_tab_lease');
      if (lease?.includes(tabId)) localStorage.removeItem('nexora_engagement_tab_lease');
    };
    const persistTick = (now: number) => {
      const visible = document.visibilityState === 'visible';
      const inActiveWindow = lastInteraction > 0 && now - lastInteraction <= 60_000;
      const lease = localStorage.getItem('nexora_engagement_tab_lease');
      let ownsLease = !lease;
      if (lease) {
        try {
          const parsed = JSON.parse(lease) as { tabId: string; expires: number };
          ownsLease = parsed.tabId === tabId || parsed.expires < now;
        } catch { ownsLease = true; }
      }
      if (visible && inActiveWindow && ownsLease) {
        localStorage.setItem('nexora_engagement_tab_lease', JSON.stringify({ tabId, expires: now + 45_000 }));
        if (!activeSessionId) startSession(now);
        const delta = Math.max(0, Math.min(now, lastInteraction + 60_000) - Math.max(lastCountedTick, lastInteraction));
        sessions = sessions.map((session) => session.id === activeSessionId
          ? { ...session, activeSeconds: session.activeSeconds + Math.floor(delta / 1000), modules: { ...session.modules, [module]: (session.modules[module] || 0) + Math.floor(delta / 1000) } }
          : session);
        learningIntelligence.saveEngagementSessions(sessions);
        const current = sessions.find((session) => session.id === activeSessionId);
        if (current) learningIntelligence.syncEngagementSession(current);
      } else if (activeSessionId && (!visible || !inActiveWindow)) finishSession(now);
      lastTick = now;
      lastCountedTick = now;
    };
    const interaction = () => { if (document.visibilityState === 'visible') lastInteraction = Date.now(); };
    const visibility = () => { persistTick(Date.now()); if (document.visibilityState === 'visible') interaction(); };
    const timer = window.setInterval(() => persistTick(Date.now()), 30_000);
    const eventNames: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'wheel'];
    eventNames.forEach((name) => window.addEventListener(name, interaction, { passive: true }));
    document.addEventListener('visibilitychange', visibility);
    const pageHide = () => finishSession(Date.now());
    window.addEventListener('pagehide', pageHide);
    return () => {
      window.clearInterval(timer);
      eventNames.forEach((name) => window.removeEventListener(name, interaction));
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', pageHide);
      finishSession(Date.now());
      const lease = localStorage.getItem('nexora_engagement_tab_lease');
      if (lease?.includes(tabId)) localStorage.removeItem('nexora_engagement_tab_lease');
    };
  }, [module]);
  return null;
};
