const tabPaths: Record<string, string> = {
  home: '/', workspace: '/workspace', 'study-workspace': '/study-workspace', study: '/study-ai', 'coding-lab': '/coding-lab',
  calculator: '/calculator', games: '/games', qbank: '/qbank', routine: '/routine',
  messages: '/messages', classroom: '/classroom', meet: '/smartboard', profile: '/profile', students: '/profile/otherstudent', about: '/about'
};

export function resolveAppRoute(pathname: string, search = ''): { tab: string; meetingId?: string } {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path.toLowerCase() === '/profile/otherstudent') return { tab: 'students' };
  const meeting = path.match(/^\/classroom\/([A-HJ-NP-Z2-9]{8})$/i);
  if (meeting) return { tab: 'classroom', meetingId: meeting[1].toUpperCase() };
  const tab = Object.entries(tabPaths).find(([, route]) => route === path)?.[0];
  if (tab) return { tab };
  const params = new URLSearchParams(search);
  if (params.has('classroom')) return { tab: 'classroom' };
  if (params.has('smartBoard') || params.has('meetBoard')) return { tab: 'meet' };
  return { tab: 'home' };
}

export function appPathForTab(tab: string, currentPath = ''): string {
  if (tab === 'classroom' && /^\/classroom\/[A-HJ-NP-Z2-9]{8}$/i.test(currentPath)) return currentPath;
  return tabPaths[tab] || '/';
}
