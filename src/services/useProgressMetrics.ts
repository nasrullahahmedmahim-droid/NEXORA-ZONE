import { useEffect, useState } from 'react';
import type { StudySession } from '../types';
import { supabase } from './supabase';
import { getLocalProgressSnapshot, loadCloudProgressSnapshot, type CloudProgressSnapshot } from './cloudProgress';

export interface ProgressMetricsState {
  snapshot: CloudProgressSnapshot;
  loading: boolean;
  error: string | null;
  retry?: () => void;
}

export function useProgressMetrics(profileId: string, sessions: StudySession[], timezone: string): ProgressMetricsState {
  const [state, setState] = useState<ProgressMetricsState>(() => ({
    snapshot: getLocalProgressSnapshot(profileId, sessions, timezone),
    loading: profileId !== 'guest',
    error: null,
    retry: () => window.dispatchEvent(new Event('nexora:progress-retry'))
  }));

  useEffect(() => {
    let active = true;
    const localSnapshot = () => getLocalProgressSnapshot(profileId, sessions, timezone);
    setState({ snapshot: localSnapshot(), loading: profileId !== 'guest', error: null });
    if (!profileId || profileId === 'guest' || !supabase) return () => { active = false; };

    let request = 0;
    const refresh = async () => {
      const current = ++request;
      setState((previous) => ({ ...previous, loading: true }));
      try {
        const snapshot = await loadCloudProgressSnapshot(profileId, timezone);
        if (active && current === request) setState({ snapshot, loading: false, error: null });
      } catch (cause) {
        if (!active || current !== request) return;
        setState({
          snapshot: localSnapshot(),
          loading: false,
          error: cause instanceof Error ? cause.message : 'Cloud progress is unavailable; showing this device’s saved records.'
        });
      }
    };
    void refresh();

    const refreshEvents = ['nexora:study-sessions-updated', 'nexora:learning-event', 'nexora:quiz-attempt-added', 'nexora:account-data-restored', 'nexora:academic-progress-changed', 'nexora:progress-retry'];
    refreshEvents.forEach((name) => window.addEventListener(name, refresh));
    const channel = supabase.channel(`progress-metrics-${profileId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'student_learning_sessions', filter: `user_id=eq.${profileId}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'learning_events', filter: `user_id=eq.${profileId}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'student_qbank_progress', filter: `user_id=eq.${profileId}` }, refresh)
      .subscribe();

    return () => {
      active = false;
      refreshEvents.forEach((name) => window.removeEventListener(name, refresh));
      void supabase?.removeChannel(channel);
    };
  }, [profileId, sessions, timezone]);

  return { ...state, retry: () => window.dispatchEvent(new Event('nexora:progress-retry')) };
}
