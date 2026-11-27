import React, { useState, useEffect, useRef } from 'react';
import { Conversation, MessageItem, UserProfile } from '../../types';
import { storageService } from '../../services/storage';
import { apiService } from '../../services/api';
import { realtimeService, isSupabaseConfigured } from '../../services/supabase';
import { MessageSquare, Search, Send, CheckCheck, Radio, Users, Sparkles, RefreshCw } from 'lucide-react';

interface MessagesViewProps {
  currentUser: UserProfile;
}

export const MessagesView: React.FC<MessagesViewProps> = ({ currentUser }) => {
  const [conversations, setConversations] = useState<Conversation[]>(storageService.getConversations());
  const [selectedConvId, setSelectedConvId] = useState<string>(conversations[0]?.id || '');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [messages, setMessages] = useState<MessageItem[]>(storageService.getMessages());
  const [inputText, setInputText] = useState<string>('');
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const activeConv = conversations.find((c) => c.id === selectedConvId) || conversations[0];
  const activeMessages = messages.filter((m) => m.conversationId === activeConv?.id);

  // Auto-scroll on new message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length]);

  // Initial load from server and setup Server-Sent Events (SSE)
  useEffect(() => {
    if (!activeConv) return;

    let isMounted = true;

    // 1. Fetch latest server messages
    const loadServerHistory = async () => {
      try {
        const serverMsgs = await apiService.listServerMessages(activeConv.id);
        if (isMounted && Array.isArray(serverMsgs) && serverMsgs.length > 0) {
          setMessages((prev) => {
            // Merge unique by ID
            const existingIds = new Set(prev.map((m) => m.id));
            const fresh = serverMsgs.filter((m) => !existingIds.has(m.id));
            const combined = [...prev, ...fresh];
            storageService.saveMessages(combined);
            return combined;
          });
        }
      } catch (e) {
        console.warn('Server messages fetch warning:', e);
      }
    };
    loadServerHistory();

    // 2. Setup Server-Sent Events (SSE) stream for real-time multiplayer chat
    let eventSource: EventSource | null = null;
    try {
      eventSource = new EventSource(`/api/messages/stream?conversationId=${encodeURIComponent(activeConv.id)}`);
      
      eventSource.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          if (parsed && parsed.id && parsed.conversationId === activeConv.id) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === parsed.id)) return prev;
              const updated = [...prev, parsed];
              storageService.saveMessages(updated);
              return updated;
            });

            // Update conversation last message preview
            setConversations((prev) =>
              prev.map((c) =>
                c.id === parsed.conversationId
                  ? { ...c, lastMessage: parsed.content, lastTimestamp: 'Just now' }
                  : c
              )
            );
          }
        } catch {}
      };

      eventSource.onerror = () => {
        // SSE error, will gracefully retry
      };
    } catch (e) {
      console.warn('SSE stream error:', e);
    }

    // 3. Setup Supabase Realtime channel if credentials configured
    const unsubscribeSupabase = realtimeService.subscribeToConversation(
      activeConv.id,
      (incoming: MessageItem) => {
        if (!isMounted) return;
        setMessages((prev) => {
          if (prev.some((m) => m.id === incoming.id)) return prev;
          const updated = [...prev, incoming];
          storageService.saveMessages(updated);
          return updated;
        });
      }
    );

    // 4. Polling fallback every 3.5 seconds
    const pollInterval = setInterval(() => {
      if (isMounted) loadServerHistory();
    }, 3500);

    return () => {
      isMounted = false;
      if (eventSource) eventSource.close();
      unsubscribeSupabase();
      clearInterval(pollInterval);
    };
  }, [activeConv?.id]);

  const filteredConversations = conversations.filter(
    (c) =>
      c.participantName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.participantStudentId && c.participantStudentId.includes(searchQuery))
  );

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputText.trim() || !activeConv) return;

    const content = inputText.trim();
    setInputText('');
    setIsSyncing(true);

    const clientMsg: MessageItem = {
      id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      conversationId: activeConv.id,
      senderId: currentUser.id,
      senderName: currentUser.displayName,
      content,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      isRead: false
    };

    // Optimistic UI update
    setMessages((prev) => {
      const next = [...prev, clientMsg];
      storageService.saveMessages(next);
      return next;
    });

    // Update conversation preview
    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConv.id ? { ...c, lastMessage: content, lastTimestamp: 'Just now' } : c
      )
    );

    try {
      // Broadcast via Express server SSE
      await apiService.sendServerMessage({
        conversationId: activeConv.id,
        senderId: currentUser.id,
        senderName: currentUser.displayName,
        content
      });

      // Also broadcast via Supabase Realtime channel
      await realtimeService.sendMessage(activeConv.id, clientMsg);
    } catch (err) {
      console.warn('Broadcast sync error:', err);
    } finally {
      setIsSyncing(false);
    }

  };

  const selectConversation = (convId: string) => {
    setSelectedConvId(convId);
    const updatedConvs = conversations.map((c) => (c.id === convId ? { ...c, unreadCount: 0 } : c));
    setConversations(updatedConvs);
    storageService.saveConversations(updatedConvs);
  };

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl h-[min(76dvh,760px)] min-h-[24rem] min-w-0 shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-12">
      
      {/* Left Column: Conversation List */}
      <div className="md:col-span-4 border-r border-slate-800 bg-slate-950/60 flex flex-col h-full">
        
        {/* Header with Search */}
        <div className="p-4 border-b border-slate-800">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-cyan-400" />
              <h3 className="font-bold text-slate-100 text-sm">Messages</h3>
            </div>

            <button type="button" onClick={() => window.location.reload()} aria-label="Reconnect to messages" className="rounded p-1.5 text-slate-400 hover:text-white"><RefreshCw className="h-3.5 w-3.5" /></button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by student name or DIU ID..."
              className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-8 pr-3 py-2 text-xs text-white placeholder-slate-400 outline-none focus:border-cyan-500/50"
            />
          </div>
        </div>

        {/* Conversation Items */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/40 p-2 space-y-1">
          {filteredConversations.map((conv) => {
            const isSelected = conv.id === activeConv?.id;

            return (
              <div
                key={conv.id}
                onClick={() => selectConversation(conv.id)}
                className={`p-3 rounded-xl transition-all cursor-pointer flex items-center gap-3 ${
                  isSelected
                    ? 'bg-cyan-950/30 border border-cyan-500/30'
                    : 'hover:bg-slate-900/60'
                }`}
              >
                <div className="relative">
                  <div className="w-10 h-10 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-xs text-slate-200">
                    {conv.participantName.slice(0, 2).toUpperCase()}
                  </div>
                  {conv.isOnline && (
                    <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-slate-950" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white truncate">{conv.participantName}</span>
                    <span className="text-[10px] text-slate-400 font-mono">{conv.lastTimestamp}</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 mt-0.5">
                    <span className="truncate">{conv.lastMessage}</span>
                    {conv.unreadCount > 0 && (
                      <span className="w-4 h-4 rounded-full bg-cyan-500 text-slate-950 font-bold text-[9px] flex items-center justify-center font-mono ml-2 shrink-0">
                        {conv.unreadCount}
                      </span>
                    )}
                  </div>
                  {conv.participantStudentId && (
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                      ID: {conv.participantStudentId}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

      </div>

      {/* Right Column: Active Chat Feed */}
      <div className="md:col-span-8 flex flex-col h-full bg-slate-900/40">
        
        {activeConv ? (
          <>
            {/* Chat Header */}
            <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/40">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center font-bold text-xs text-indigo-300">
                  {activeConv.participantName.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white leading-none">{activeConv.participantName}</h4>
                  <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-400">
                    <span className="font-mono text-cyan-400">DIU ID: {activeConv.participantStudentId}</span>
                    <span>·</span>
                  </div>
                </div>
              </div>

              <div className="text-[10px] text-cyan-400 font-mono bg-slate-950 border border-slate-800 rounded px-2 py-1 flex items-center gap-1.5">
                <Radio className="w-2.5 h-2.5 animate-pulse text-cyan-400" />
                <span>channel: {activeConv.id}</span>
              </div>
            </div>

            {/* Message History */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {activeMessages.map((msg) => {
                const isMine = msg.senderId === currentUser.id;

                return (
                  <div
                    key={msg.id}
                    className={`flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[75%] rounded-2xl p-3 text-xs md:text-sm leading-relaxed ${
                        isMine
                          ? 'bg-cyan-500 text-slate-950 font-medium rounded-br-sm'
                          : 'bg-slate-950/80 border border-slate-800 text-slate-200 rounded-bl-sm'
                      }`}
                    >
                      <div>{msg.content}</div>
                      <div
                        className={`flex items-center justify-end gap-1 text-[10px] mt-1 font-mono ${
                          isMine ? 'text-slate-800' : 'text-slate-400'
                        }`}
                      >
                        <span>{msg.timestamp}</span>
                        {isMine && <CheckCheck className="w-3 h-3 text-slate-800" />}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* Message Input Box */}
            <form onSubmit={handleSendMessage} className="p-3 border-t border-slate-800 bg-slate-950/60 flex items-center gap-2">
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={`Message ${activeConv.participantName}... (syncs in real-time)`}
                className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-4 py-2.5 text-xs md:text-sm text-white placeholder-slate-400 outline-none focus:border-cyan-500/50"
              />
              <button
                type="submit"
                disabled={!inputText.trim() || isSyncing}
                className="p-2.5 bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
            Select a student conversation to start messaging.
          </div>
        )}

      </div>

    </div>
  );
};
