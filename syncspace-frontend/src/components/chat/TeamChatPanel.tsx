import React, { useState, useEffect, useRef } from 'react';
import { User, ChatMessage } from '../../types';
import { webSocketService, ConnectionStatus } from '../../services/websocket';
import { chatApi } from '../../services/api';
import {
  Hash,
  Send,
  Sparkles,
  Wifi,
  WifiOff,
} from 'lucide-react';

interface TeamChatPanelProps {
  currentUser: User;
  channelId: string;
  channelName: string;
  onNotify: (message: string) => void;
}

export const TeamChatPanel: React.FC<TeamChatPanelProps> = ({ currentUser, channelId, channelName, onNotify }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputMessage, setInputMessage] = useState('');
  const [wsStatus, setWsStatus] = useState<ConnectionStatus>('DISCONNECTED');
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [historyRetry, setHistoryRetry] = useState(0);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Monitor connection statuses
  useEffect(() => {
    const unsubWs = webSocketService.onStatusChange(setWsStatus);

    return () => {
      unsubWs();
    };
  }, []);

  // Subscribe to channel messages via STOMP and load history
  useEffect(() => {
    let active = true;
    setMessages([]);
    setHistoryFailed(false);
    setIsLoadingHistory(true);

    chatApi.getRecentMessages(channelId).then((initial) => {
      if (!active) return;
      setMessages((current) => {
        const merged = new Map(initial.map((message) => [message.id, message]));
        current.forEach((message) => merged.set(message.id, message));
        return [...merged.values()].sort(
          (left, right) => new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime(),
        );
      });
    }).catch(() => {
      if (active) {
        setHistoryFailed(true);
        onNotify('Chat history could not be loaded. You can retry from the channel.');
      }
    }).finally(() => {
      if (active) setIsLoadingHistory(false);
    });

    const unsubscribe = webSocketService.subscribe(channelId, (newMsg: ChatMessage) => {
      setMessages((prev) => {
        // Prevent duplicate IDs
        if (prev.some((m) => m.id === newMsg.id)) return prev;
        return [...prev, newMsg];
      });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [channelId, historyRetry, onNotify]);

  // Scroll to bottom on new message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Send message
  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputMessage.trim()) return;

    const content = inputMessage.trim();
    const aiMentioned = /(^|\s)@ai\b/i.test(content);
    const aiQuestion = content.replace(/(^|\s)@ai\b/gi, ' ').trim();
    if (aiMentioned && !aiQuestion) {
      onNotify('Add a question after @ai to get an AI response.');
      return;
    }

    const sent = webSocketService.sendMessage(channelId, {
      room: channelId,
      senderId: currentUser.id,
      senderName: currentUser.displayName,
      senderRole: currentUser.role,
      senderAvatarColor: currentUser.avatarColor,
      content,
    });
    if (sent) {
      setInputMessage('');
    } else {
      onNotify('Chat service is disconnected. Your message was not sent.');
    }
  };

  // Quick action: insert @ai mention
  const handleInsertAiMention = () => {
    if (!inputMessage.startsWith('@ai ')) {
      setInputMessage(`@ai ${inputMessage}`);
    }
    inputRef.current?.focus();
  };

  return (
    <aside className="flex h-full min-h-0 w-full flex-col bg-[#0b0e14]">
      {/* Top Channel Header */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-white/[0.06] bg-[#0d1119] px-5">
        <div className="flex items-center gap-2 min-w-0">
          <Hash className="h-4 w-4 shrink-0 text-indigo-300" />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-100">{channelName}</div>
            <div className="truncate text-[10px] text-slate-500">Messages are shared with workspace members</div>
          </div>
        </div>

        {/* Live WebSocket Connection Status Badge */}
        <div className="flex items-center gap-1.5 shrink-0">
          {wsStatus === 'CONNECTED' ? (
            <div
              className="flex items-center gap-1.5 rounded-full border border-emerald-300/15 bg-emerald-300/[0.06] px-2 py-1 font-mono text-[10px] text-emerald-200"
              title="Connected to Chat-Service STOMP Broker via Gateway"
            >
              <Wifi className="w-3 h-3 text-discordGreen animate-pulse" />
              <span>STOMP Live</span>
            </div>
          ) : (
            <div
              className="flex items-center gap-1.5 rounded-full border border-indigo-300/15 bg-indigo-300/[0.06] px-2 py-1 font-mono text-[10px] text-indigo-200"
              title={wsStatus === 'CONNECTING' ? 'Connecting to the chat service' : 'Chat service is disconnected'}
            >
              <WifiOff className="w-3 h-3 text-discordBlurple" />
              <span>{wsStatus === 'CONNECTING' ? 'Connecting' : 'Disconnected'}</span>
            </div>
          )}
        </div>
      </div>

      {/* Real-Time Message Stream */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        {isLoadingHistory && (
          <div className="space-y-5" aria-label="Loading chat history">
            {[1, 2, 3].map((item) => (
              <div key={item} className="flex gap-3">
                <div className="h-8 w-8 animate-pulse rounded-full bg-white/[0.07]" />
                <div className="flex-1 space-y-2 pt-1">
                  <div className="h-3 w-28 animate-pulse rounded bg-white/[0.07]" />
                  <div className="h-3 w-3/4 animate-pulse rounded bg-white/[0.045]" />
                </div>
              </div>
            ))}
          </div>
        )}
        {historyFailed && !isLoadingHistory && (
          <div className="mx-auto mt-8 max-w-sm rounded-xl border border-white/[0.08] bg-white/[0.025] p-4 text-center">
            <p className="text-xs font-medium text-slate-300">Messages are temporarily unavailable</p>
            <button type="button" onClick={() => setHistoryRetry((current) => current + 1)} className="mt-2 text-[11px] font-medium text-indigo-300 hover:text-indigo-200">Retry loading history</button>
          </div>
        )}
        {messages.map((msg, index) => {
          const isAiBot = msg.isBot || msg.senderId.toLowerCase().includes('bot');
          const isCurrentUser = msg.senderId === currentUser.id;

          // Render styled AI Bot Bubble
          if (isAiBot) {
            return (
              <div
                key={msg.id || index}
                className="rounded-lg p-3.5 bg-discordDark/90 border border-discordBlurple/40 shadow-md animate-fadeIn"
              >
                <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-discordHover/50">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg overflow-hidden border border-discordBlurple/50 shadow flex items-center justify-center">
                      <img src="/logo.jpg" alt="SyncBot Logo" className="w-full h-full object-cover" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-white">{msg.senderName}</span>
                      <span className="bg-discordBlurple text-[9px] font-bold text-white px-1.5 py-0.2 rounded font-mono uppercase tracking-wider">
                        {msg.botBadge || 'BOT'}
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] text-discordMuted">
                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>

                <div className="text-xs text-discordText pl-1 leading-relaxed whitespace-pre-wrap">
                  {msg.content}
                </div>
              </div>
            );
          }

          // Regular User Chat Message
          return (
            <div
              key={msg.id || index}
              className={`flex items-start gap-3 group transition ${
                isCurrentUser ? 'opacity-100' : 'opacity-95'
              }`}
            >
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs text-white shrink-0 shadow mt-0.5 overflow-hidden"
                style={{ backgroundColor: isCurrentUser && currentUser.avatarUrl ? undefined : (msg.senderAvatarColor || '#5865F2') }}
              >
                {isCurrentUser && currentUser.avatarUrl ? (
                  <img src={currentUser.avatarUrl} alt={currentUser.displayName} className="w-full h-full object-cover" />
                ) : (
                  msg.senderName ? msg.senderName[0].toUpperCase() : 'U'
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-white hover:underline cursor-pointer">
                    {msg.senderName}
                  </span>
                  <span className="text-[10px] font-mono px-1 rounded bg-discordDark text-discordMuted">
                    {msg.senderRole}
                  </span>
                  <span className="text-[10px] text-discordMuted">
                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>

                <div className="text-xs text-discordText mt-1 leading-relaxed whitespace-pre-wrap break-words">
                  {/* Highlight @ai mentions */}
                  {msg.content.includes('@ai') ? (
                    <span>
                      {msg.content.split(/(@ai)/gi).map((part, i) =>
                        part.toLowerCase() === '@ai' ? (
                          <span
                            key={i}
                            className="bg-discordBlurple/30 text-discordBlurple font-semibold px-1 py-0.5 rounded"
                          >
                            @ai
                          </span>
                        ) : (
                          part
                        )
                      )}
                    </span>
                  ) : (
                    msg.content
                  )}
                </div>
              </div>
            </div>
          );
        })}

        <div ref={messagesEndRef} />
      </div>

      {/* Message Input Box */}
      <div className="shrink-0 border-t border-white/[0.06] bg-[#0d1119] p-4">
        <form onSubmit={handleSendMessage} className="space-y-2">
          <div className="relative flex items-center rounded-xl border border-white/[0.08] bg-[#090d14] focus-within:border-indigo-300/40">
            <button
              type="button"
              onClick={handleInsertAiMention}
              title="Mention @ai to ask room bot"
              className="pl-3 pr-2 py-2 text-discordMuted hover:text-discordBlurple transition flex items-center gap-1 text-xs"
            >
              <Sparkles className="w-3.5 h-3.5 text-discordBlurple" />
              <span className="text-[10px] font-bold text-discordBlurple">@ai</span>
            </button>

            <input
              ref={inputRef}
              type="text"
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              placeholder={`Message #${channelId.replace(/^note:/, '')}...`}
              className="flex-1 bg-transparent py-3 text-xs text-slate-200 placeholder-slate-600 outline-none"
            />

            <button
              type="submit"
              disabled={!inputMessage.trim()}
              className="px-3 py-2 text-discordMuted hover:text-discordBlurple disabled:opacity-30 transition"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center justify-between text-[10px] text-discordMuted px-1">
            <span>Use <strong className="text-indigo-300">@ai &lt;question&gt;</strong> to ask the room assistant</span>
            <span>Shared channel</span>
          </div>
        </form>
      </div>
    </aside>
  );
};
