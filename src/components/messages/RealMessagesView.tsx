import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Conversation, MessageItem, UserProfile } from '../../types';
import { messagingService, DiscoveredStudent } from '../../services/messaging';
import { isSupabaseConfigured } from '../../services/supabase';
import { storageService } from '../../services/storage';
import { ArrowLeft, Loader2, MessageSquare, RefreshCw, Search, Send, UserPlus, X } from 'lucide-react';

export const RealMessagesView: React.FC<{ currentUser: UserProfile; targetUserId?: string; onTargetHandled?: () => void }> = ({ currentUser, targetUserId, onTargetHandled }) => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [conversationSearch, setConversationSearch] = useState('');
  const [studentQuery, setStudentQuery] = useState('');
  const [students, setStudents] = useState<DiscoveredStudent[]>([]);
  const [draft, setDraft] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activeConversation = conversations.find((item) => item.id === selectedId) || null;

  const refreshConversations = useCallback(async () => {
    setIsLoading(true);
    try {
      const items = await messagingService.listConversations();
      setConversations(items);
      setSelectedId((current) => current && items.some((item) => item.id === current) ? current : items[0]?.id || '');
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load your conversations.');
    } finally { setIsLoading(false); }
  }, []);

  useEffect(() => {
    storageService.clearLegacyMessagingData();
    if (!isSupabaseConfigured) {
      setError('Messages need a configured Supabase project and the messaging database migration.');
      return;
    }
    let active = true;
    messagingService.publishMyProfile(currentUser).then(() => { if (active && !targetUserId) void refreshConversations(); }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Sign in to use Messages.');
    });
    return () => { active = false; };
  }, [currentUser.id, currentUser.displayName, currentUser.avatarUrl, refreshConversations, targetUserId]);

  useEffect(() => {
    if (!activeConversation) { setMessages([]); return; }
    let active = true;
    setMessages([]);
    const unsubscribe = messagingService.subscribe(activeConversation.id, (incoming) => {
      if (!active) return;
      setMessages((current) => current.some((item) => item.id === incoming.id)
        ? current
        : [...current, incoming].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)));
      void refreshConversations();
    });
    messagingService.listMessages(activeConversation.id).then((history) => {
      if (active) setMessages((current) => {
        const byId = new Map([...history, ...current].map((item) => [item.id, item]));
        return Array.from(byId.values()).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
      });
    }).then(() => messagingService.markRead(activeConversation.id)).then(() => refreshConversations())
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Could not load this conversation.'); });
    return () => { active = false; unsubscribe(); };
  }, [activeConversation?.id, refreshConversations]);

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);

  useEffect(() => {
    if (!targetUserId || !isSupabaseConfigured) return;
    let active = true;
    setIsLoading(true); setError('');
    messagingService.startDirectConversation(targetUserId).then(async (conversationId) => {
      const items = await messagingService.listConversations();
      if (!active) return;
      setConversations(items); setSelectedId(conversationId); setIsDiscovering(false); setNotice('');
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Could not open the direct conversation.');
    }).finally(() => {
      if (active) setIsLoading(false);
      onTargetHandled?.();
    });
    return () => { active = false; };
  }, [targetUserId, onTargetHandled]);

  const visibleConversations = useMemo(() => conversations.filter((item) => item.participantName.toLowerCase().includes(conversationSearch.trim().toLowerCase())), [conversations, conversationSearch]);

  const searchStudents = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSearching(true); setError(''); setNotice('');
    try {
      const found = await messagingService.findStudents(studentQuery);
      setStudents(found);
      if (!found.length) setNotice(studentQuery.trim().length < 2 ? 'Enter at least two characters to search.' : studentQuery.includes('@') ? 'No verified NEXORA account matched that email.' : 'No registered NEXORA students matched that name.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Student search failed.'); }
    finally { setIsSearching(false); }
  };

  const openStudent = async (student: DiscoveredStudent) => {
    setIsLoading(true); setError('');
    try {
      const conversationId = await messagingService.startDirectConversation(student.userId);
      const items = await messagingService.listConversations();
      setConversations(items); setSelectedId(conversationId); setIsDiscovering(false); setNotice('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : cause && typeof cause === 'object' && 'message' in cause ? String((cause as { message: unknown }).message) : 'Could not start that conversation.'); }
    finally { setIsLoading(false); }
  };

  const sendMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeConversation || !draft.trim() || isSending) return;
    const content = draft.trim();
    setIsSending(true); setError('');
    try {
      const saved = await messagingService.sendMessage(activeConversation.id, content);
      setMessages((current) => current.some((item) => item.id === saved.id) ? current : [...current, saved].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)));
      setDraft('');
      await refreshConversations();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Message could not be sent. Your text is still here; try again.'); }
    finally { setIsSending(false); }
  };

  const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  const avatar = (url: string | undefined, name: string, className: string) => url
    ? <span className={`${className} relative grid place-items-center overflow-hidden bg-slate-800 text-xs font-bold text-cyan-200`}>{initials(name)}<img src={url} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" onError={(event) => { event.currentTarget.style.display = 'none'; }} /></span>
    : <span className={`${className} grid place-items-center bg-slate-800 text-xs font-bold text-cyan-200`}>{initials(name)}</span>;
  const formatTime = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
  };

  return <div className="relative grid h-[min(76dvh,760px)] min-h-[24rem] min-w-0 grid-cols-1 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/90 shadow-sm md:grid-cols-12">
    <aside className={`${activeConversation ? 'hidden md:flex' : 'flex'} min-w-0 flex-col border-r border-slate-800 bg-slate-950/60 md:col-span-4`}>
      <div className="border-b border-slate-800 p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2"><MessageSquare className="h-4 w-4 text-cyan-400" /><h3 className="text-sm font-bold text-slate-100">Messages</h3></div>
          <div className="flex gap-1">
            <button type="button" title="Refresh conversations" onClick={() => void refreshConversations()} className="rounded-lg p-2 text-slate-400 hover:bg-slate-900 hover:text-white"><RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} /></button>
            <button type="button" onClick={() => { setIsDiscovering((value) => !value); setError(''); setNotice(''); }} className="inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-2.5 py-2 text-[11px] font-bold text-slate-950"><UserPlus className="h-3.5 w-3.5" />Find students</button>
          </div>
        </div>
        <div className="relative"><Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" /><input value={conversationSearch} onChange={(event) => setConversationSearch(event.target.value)} placeholder="Search conversations" className="w-full rounded-xl border border-slate-800 bg-slate-900 py-2 pl-8 pr-3 text-xs text-white outline-none focus:border-cyan-500/50" /></div>
      </div>
      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {visibleConversations.map((conversation) => <button key={conversation.id} type="button" onClick={() => setSelectedId(conversation.id)} className={`flex w-full items-center gap-3 rounded-xl p-3 text-left ${selectedId === conversation.id ? 'border border-cyan-500/30 bg-cyan-950/30' : 'hover:bg-slate-900/60'}`}>
          <ConversationAvatar urls={conversation.participantAvatars || [conversation.participantAvatar || '']} name={conversation.participantName} />
          <span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2 text-xs"><span className="truncate font-semibold text-white">{conversation.participantName}</span><time className="shrink-0 text-[10px] text-slate-500">{formatTime(conversation.lastTimestamp)}</time></span><span className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-400"><span className="truncate">{conversation.lastMessage || 'Start the conversation'}</span>{conversation.unreadCount > 0 && <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-cyan-500 px-1 text-[9px] font-bold text-slate-950">{conversation.unreadCount}</span>}</span></span>
        </button>)}
        {!isLoading && !visibleConversations.length && <div className="px-4 py-8 text-center"><p className="text-sm font-semibold text-slate-200">Your conversations start here.</p><p className="mt-2 text-xs text-slate-500">Find registered NEXORA students to discuss courses and study together.</p><button type="button" onClick={() => setIsDiscovering(true)} className="mt-4 text-xs font-bold text-cyan-300 hover:text-cyan-200">Find students</button></div>}
      </div>
    </aside>

    <main className={`${activeConversation ? 'flex' : 'hidden md:flex'} min-w-0 flex-col bg-slate-900/40 md:col-span-8`}>
      {activeConversation ? <>
        <header className="flex min-w-0 items-center gap-3 border-b border-slate-800 bg-slate-950/40 p-3 sm:p-4"><button type="button" onClick={() => setSelectedId('')} aria-label="Back to conversations" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-slate-300 hover:bg-slate-800 md:hidden"><ArrowLeft className="h-5 w-5" /></button><ConversationAvatar urls={activeConversation.participantAvatars || [activeConversation.participantAvatar || '']} name={activeConversation.participantName} size="h-9 w-9" /><div className="min-w-0"><h4 className="truncate text-sm font-bold text-white">{activeConversation.participantName}</h4><p className="text-[10px] text-slate-500">{activeConversation.participantId.includes(',') ? 'Group conversation' : 'Direct conversation'}</p></div></header>
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {!messages.length && <div className="py-12 text-center"><p className="text-sm font-semibold text-slate-200">Start the conversation.</p><p className="mt-1 text-xs text-slate-500">Send a message to begin chatting.</p></div>}
          {messages.map((message) => { const mine = message.senderId === currentUser.id; const name = mine ? currentUser.displayName : message.senderName; const image = mine ? currentUser.avatarUrl : message.senderAvatar; return <div key={message.id} className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}>{!mine && <span className="h-8 w-8 shrink-0 overflow-hidden rounded-full border border-slate-700">{avatar(image, name, 'h-full w-full')}</span>}<div className={`max-w-[80%] rounded-2xl p-3 text-xs leading-relaxed md:text-sm ${mine ? 'rounded-br-sm bg-cyan-500 font-medium text-slate-950' : 'rounded-bl-sm border border-slate-800 bg-slate-950/80 text-slate-200'}`}><p className="whitespace-pre-wrap break-words">{message.content}</p><time className={`mt-1 block text-right text-[10px] ${mine ? 'text-slate-800' : 'text-slate-500'}`}>{formatTime(message.timestamp)}</time></div>{mine && <span className="h-8 w-8 shrink-0 overflow-hidden rounded-full border border-slate-700">{avatar(image, name, 'h-full w-full')}</span>}</div>; })}
          <div ref={messagesEndRef} />
        </div>
        <form onSubmit={sendMessage} className="flex items-center gap-2 border-t border-slate-800 bg-slate-950/60 p-3"><input value={draft} maxLength={5000} onChange={(event) => setDraft(event.target.value)} placeholder={`Message ${activeConversation.participantName}…`} className="flex-1 rounded-xl border border-slate-800 bg-slate-900 px-4 py-2.5 text-xs text-white outline-none focus:border-cyan-500/50 md:text-sm" /><button type="submit" disabled={!draft.trim() || isSending} className="rounded-xl bg-cyan-500 p-2.5 text-slate-950 disabled:opacity-50"><Send className="h-4 w-4" /></button></form>
      </> : <div className="flex flex-1 flex-col items-center justify-center px-6 text-center"><MessageSquare className="h-10 w-10 text-slate-600" /><p className="mt-3 text-sm font-semibold text-slate-200">Choose a conversation</p><p className="mt-1 text-xs text-slate-500">Or find a NEXORA student to start a new one.</p></div>}
    </main>

    {isDiscovering && <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/80 p-4"><section className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl"><div className="mb-4 flex items-center justify-between"><div><h3 className="font-bold text-white">Find students</h3><p className="mt-1 text-[11px] text-slate-400">Search by exact verified email or display name. Email addresses are not shown.</p></div><button type="button" aria-label="Close student search" onClick={() => setIsDiscovering(false)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800"><X className="h-4 w-4" /></button></div><form onSubmit={searchStudents} className="flex gap-2"><input autoFocus value={studentQuery} onChange={(event) => setStudentQuery(event.target.value)} placeholder="Friend’s email or student name" className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white outline-none focus:border-cyan-500/50" /><button disabled={isSearching || studentQuery.trim().length < 2} className="rounded-xl bg-cyan-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50">{isSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Search'}</button></form>{notice && <p className="mt-3 text-xs text-slate-400">{notice}</p>}<div className="mt-3 max-h-72 space-y-1 overflow-y-auto">{students.map((student) => <button key={student.userId} type="button" onClick={() => void openStudent(student)} className="flex w-full items-center gap-3 rounded-xl p-3 text-left hover:bg-slate-800"><span className="h-9 w-9 overflow-hidden rounded-full">{avatar(student.avatarUrl, student.displayName, 'h-full w-full')}</span><span className="flex-1 text-xs font-semibold text-white">{student.displayName}</span><span className="text-[10px] text-cyan-300">Message</span></button>)}</div></section></div>}
    {(error || notice) && <div className="absolute bottom-4 left-1/2 z-20 w-[min(92%,36rem)] -translate-x-1/2 rounded-xl border border-rose-500/30 bg-slate-950 px-4 py-3 text-xs text-rose-200 shadow-lg">{error || notice}</div>}
  </div>;
};

function ConversationAvatar({ urls, name, size = 'h-10 w-10' }: { urls: string[]; name: string; size?: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  const unique = Array.from(new Set(urls.filter(Boolean))).slice(0, 3);
  if (unique.length < 2) return <span className={`${size} shrink-0 overflow-hidden rounded-full border border-slate-700`}><span className="relative grid h-full w-full place-items-center bg-slate-800 text-xs font-bold text-cyan-200">{initials}{unique[0] && <img src={unique[0]} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" onError={(event) => { event.currentTarget.style.display = 'none'; }} />}</span></span>;
  return <span aria-label={`${unique.length} conversation participants`} className={`${size} relative block shrink-0 overflow-hidden rounded-full border border-slate-700 bg-slate-900`}>{unique.map((url, index) => <span key={url} className="absolute grid h-[65%] w-[65%] place-items-center rounded-full border border-slate-950 bg-slate-800 text-[8px] font-bold text-cyan-200" style={{ left: index === 0 ? '2%' : index === 1 ? '33%' : '18%', top: index === 2 ? '36%' : '2%', zIndex: index + 1 }}>{initials}<img src={url} alt="" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full rounded-full object-cover" onError={(event) => { event.currentTarget.style.display = 'none'; }} /></span>)}</span>;
}
