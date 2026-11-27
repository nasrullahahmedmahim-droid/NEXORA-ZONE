import { useEffect, useState } from 'react';

/** Shared one-second clock pulse used by the Home clock and Live Classroom. */
export function useLiveClockNow(enabled = true): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [enabled]);
  return now;
}
