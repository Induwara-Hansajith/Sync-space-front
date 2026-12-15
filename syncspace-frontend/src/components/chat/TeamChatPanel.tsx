import axios from "axios";
import { Hash, Send, Sparkles, Wifi, WifiOff } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { chatApi } from "../../services/api";
import { ConnectionStatus, webSocketService } from "../../services/websocket";
import { ChatMessage, PublicUserProfile, TypingEvent, User } from "../../types";
import { UserAvatar } from "../ui/UserAvatar";

interface TeamChatPanelProps {
    currentUser: User;
    channelId: string;
    channelName: string;
    userProfilesById?: Record<string, PublicUserProfile>;
    onEnsureUsers?: (input: { userIds?: string[]; emails?: string[] }) => void;
    onNotify: (message: string) => void;
}

export const TeamChatPanel: React.FC<TeamChatPanelProps> = ({
    currentUser,
    channelId,
    channelName,
    userProfilesById = {},
    onEnsureUsers,
    onNotify,
}) => {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [inputMessage, setInputMessage] = useState("");
    const [wsStatus, setWsStatus] = useState<ConnectionStatus>("DISCONNECTED");
    const [isLoadingHistory, setIsLoadingHistory] = useState(true);
    const [historyFailed, setHistoryFailed] = useState(false);
    const [historyError, setHistoryError] = useState("");
    const [historyRetry, setHistoryRetry] = useState(0);
    const [typingUsers, setTypingUsers] = useState<Map<string, string>>(new Map());

    const messagesEndRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const typingTimersRef = useRef(new Map<string, number>());
    const typingIdleTimerRef = useRef<number | null>(null);
    const typingStateRef = useRef(false);
    const lastTypingSentAtRef = useRef(0);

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
        setHistoryError("");
        setIsLoadingHistory(true);

        chatApi
            .getRecentMessages(channelId)
            .then(initial => {
                if (!active) return;
                setMessages(current => {
                    const merged = new Map(initial.map(message => [message.id, message]));
                    current.forEach(message => merged.set(message.id, message));
                    return [...merged.values()].sort(
                        (left, right) => new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime(),
                    );
                });
            })
            .catch((error: unknown) => {
                if (active) {
                    setHistoryFailed(true);
                    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
                    setHistoryError(
                        status === 503
                            ? "The gateway returned 503 for chat history; a chat or authentication dependency may be unavailable."
                            : status === 404
                              ? "This channel's chat room was not found."
                              : status === 401
                                ? "Your session has expired. Sign in again to view messages."
                                : "Message history could not be loaded. Check your connection and retry.",
                    );
                    onNotify("Chat history could not be loaded. You can retry from the channel.");
                }
            })
            .finally(() => {
                if (active) setIsLoadingHistory(false);
            });

        const unsubscribe = webSocketService.subscribe(channelId, (newMsg: ChatMessage) => {
            setMessages(prev => {
                // Prevent duplicate IDs
                if (prev.some(m => m.id === newMsg.id)) return prev;
                return [...prev, newMsg];
            });
        });

        return () => {
            active = false;
            unsubscribe();
        };
    }, [channelId, historyRetry, onNotify]);

    useEffect(() => {
        setTypingUsers(new Map());
        const unsubscribe = webSocketService.subscribeTyping(channelId, (event: TypingEvent) => {
            if (event.userId === currentUser.id) return;

            const previousTimer = typingTimersRef.current.get(event.userId);
            if (previousTimer !== undefined) window.clearTimeout(previousTimer);

            if (!event.typing) {
                typingTimersRef.current.delete(event.userId);
                setTypingUsers(current => {
                    const next = new Map(current);
                    next.delete(event.userId);
                    return next;
                });
                return;
            }

            setTypingUsers(current => new Map(current).set(event.userId, event.displayName));
            const timer = window.setTimeout(() => {
                typingTimersRef.current.delete(event.userId);
                setTypingUsers(current => {
                    const next = new Map(current);
                    next.delete(event.userId);
                    return next;
                });
            }, 4000);
            typingTimersRef.current.set(event.userId, timer);
        });

        return () => {
            unsubscribe();
            typingTimersRef.current.forEach(timer => window.clearTimeout(timer));
            typingTimersRef.current.clear();
            if (typingIdleTimerRef.current !== null) window.clearTimeout(typingIdleTimerRef.current);
            if (typingStateRef.current) webSocketService.sendTyping(channelId, false);
            typingIdleTimerRef.current = null;
            typingStateRef.current = false;
            lastTypingSentAtRef.current = 0;
        };
    }, [channelId, currentUser.id]);

    // Scroll to bottom on new message and ensure sender profiles are loaded
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
        if (onEnsureUsers && messages.length > 0) {
            const senderIds = [
                ...new Set(
                    messages
                        .filter(
                            m => !m.isBot && !m.senderId.toLowerCase().includes("bot") && m.senderId !== currentUser.id,
                        )
                        .map(m => m.senderId),
                ),
                        )
                        .map(m => m.senderId),
                ),
            ];
            if (senderIds.length > 0) {
                onEnsureUsers({ userIds: senderIds });
            }
        }
    }, [messages, currentUser.id, onEnsureUsers]);

    // Send message
    const handleSendMessage = (e: React.FormEvent) => {
        e.preventDefault();
        if (!inputMessage.trim()) return;

        const content = inputMessage.trim();
        const aiMentioned = /(^|\s)@ai\b/i.test(content);
        const aiQuestion = content.replace(/(^|\s)@ai\b/gi, " ").trim();
        if (aiMentioned && !aiQuestion) {
            onNotify("Add a question after @ai to get an AI response.");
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
            setInputMessage("");
            stopTyping();
        } else {
            onNotify("Chat service is disconnected. Your message was not sent.");
        }
    };

    const stopTyping = () => {
        if (typingIdleTimerRef.current !== null) {
            window.clearTimeout(typingIdleTimerRef.current);
            typingIdleTimerRef.current = null;
        }
        if (typingStateRef.current) webSocketService.sendTyping(channelId, false);
        typingStateRef.current = false;
    };

    const handleMessageChange = (value: string) => {
        setInputMessage(value);
        if (!value.trim()) {
            stopTyping();
            return;
        }

        const now = Date.now();
        if (!typingStateRef.current || now - lastTypingSentAtRef.current >= 1200) {
            typingStateRef.current = webSocketService.sendTyping(channelId, true);
            if (typingStateRef.current) lastTypingSentAtRef.current = now;
        }

        if (typingIdleTimerRef.current !== null) window.clearTimeout(typingIdleTimerRef.current);
        typingIdleTimerRef.current = window.setTimeout(stopTyping, 1800);
    };

    // Quick action: insert @ai mention
    const handleInsertAiMention = () => {
        if (!inputMessage.startsWith("@ai ")) {
            setInputMessage(`@ai ${inputMessage}`);
        }
        inputRef.current?.focus();
    };

    return (
        <aside className="flex h-full min-h-0 w-full flex-col bg-discordBlack">
            {/* Top Channel Header */}
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-discordHairline bg-discordOled px-5">
                <div className="flex items-center gap-2 min-w-0">
                    <Hash className="h-4 w-4 shrink-0 text-indigo-300" />
                    <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-slate-100">{channelName}</div>
                        <div className="truncate text-[10px] text-slate-500">
                            Messages are shared with workspace members
                        </div>
                    </div>
                </div>

                {/* Live WebSocket Connection Status Badge */}
                <div className="flex items-center gap-1.5 shrink-0">
                    {wsStatus === "CONNECTED" ? (
                        <div
                            className="flex items-center gap-1.5 rounded-full border border-discordBlurple/30 bg-discordBlurple/[0.08] px-2 py-1 font-mono text-[10px] text-discordText"
                            title="Connected to Chat-Service STOMP Broker via Gateway"
                        >
                            <Wifi className="w-3 h-3 text-discordBlurple animate-pulse" />
                            <span>STOMP Live</span>
                        </div>
                    ) : (
                        <div
                            className={`flex items-center gap-1.5 rounded-full border px-2 py-1 font-mono text-[10px] ${
                                wsStatus === "ERROR"
                                    ? "border-rose-300/20 bg-rose-300/[0.06] text-rose-100"
                                    : wsStatus === "CONNECTING"
                                      ? "border-amber-300/20 bg-amber-300/[0.06] text-amber-100"
                                      : "border-white/10 bg-white/[0.025] text-slate-400"
                            }`}
                            title={
                                wsStatus === "ERROR"
                                    ? "Chat service connection failed"
                                    : wsStatus === "CONNECTING"
                                      ? "Connecting to the chat service"
                                      : "Chat service is disconnected"
                            }
                            aria-live="polite"
                        >
                            <WifiOff
                                className={`w-3 h-3 ${wsStatus === "ERROR" ? "text-rose-300" : wsStatus === "CONNECTING" ? "text-amber-300" : "text-slate-400"}`}
                            />
                            <span>
                                {wsStatus === "ERROR"
                                    ? "Unavailable"
                                    : wsStatus === "CONNECTING"
                                      ? "Reconnecting"
                                      : "Offline"}
                            </span>
                        </div>
                    )}
                </div>
            </div>

            {/* Real-Time Message Stream */}
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
                {isLoadingHistory && (
                    <div className="space-y-5" aria-label="Loading chat history">
                        {[1, 2, 3].map(item => (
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
                    <div className="mx-auto mt-8 max-w-md rounded-2xl border border-rose-300/20 bg-discordDark/80 p-5 text-center shadow-lg shadow-black/10">
                        <p className="text-sm font-semibold text-rose-100">Chat history unavailable</p>
                        <p className="mt-1.5 text-xs leading-relaxed text-rose-100/70">{historyError}</p>
                        <button
                            type="button"
                            onClick={() => setHistoryRetry(current => current + 1)}
                            className="mt-3 rounded-lg bg-indigo-500 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-indigo-400"
                        >
                            Retry loading history
                        </button>
                    </div>
                )}
                {messages.map((msg, index) => {
                    const isAiBot = msg.isBot || msg.senderId.toLowerCase().includes("bot");
                    const isCurrentUser = msg.senderId === currentUser.id;

                    // Render styled AI Bot Bubble
                    if (isAiBot) {
                        return (
                            <div
                                key={msg.id || index}
                                className="rounded-lg p-3.5 bg-discordDark/90 border border-discordBlurple/40 shadow-md animate-fadeIn"
                            >
                                <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-discordHairline">
                                    <div className="flex items-center gap-2">
                                        <div className="w-7 h-7 rounded-lg overflow-hidden border border-discordBlurple/50 shadow flex items-center justify-center">
                                            <img
                                                src="/logo.jpg"
                                                alt="SyncBot Logo"
                                                className="w-full h-full object-cover"
                                            />
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-xs font-bold text-white">{msg.senderName}</span>
                                            <span className="bg-discordBlurple text-[9px] font-bold text-white px-1.5 py-0.2 rounded font-mono uppercase tracking-wider">
                                                {msg.botBadge || "BOT"}
                                            </span>
                                        </div>
                                    </div>
                                    <span className="text-[10px] text-discordMuted">
                                        {new Date(msg.timestamp).toLocaleTimeString([], {
                                            hour: "2-digit",
                                            minute: "2-digit",
                                        })}
                                    </span>
                                </div>

                                <div className="text-xs text-discordText pl-1 leading-relaxed whitespace-pre-wrap">
                                    {msg.content}
                                </div>
                            </div>
                        );
                    }

                    // Regular User Chat Message
                    const senderProfile = userProfilesById[msg.senderId];
                    const senderAvatarSrc = isCurrentUser
                        ? currentUser.avatarUrl
                        : senderProfile !== undefined
                          ? senderProfile.avatarUrl
                          : msg.senderAvatarUrl;
                    const senderAvatarColor = isCurrentUser
                        ? currentUser.avatarColor
                        : senderProfile?.avatarColor || msg.senderAvatarColor || "#5865F2";
                    const senderDisplayName = isCurrentUser
                        ? currentUser.displayName
                        : senderProfile?.displayName || msg.senderName;

                    return (
                        <div
                            key={msg.id || index}
                            className={`flex items-start gap-3 group transition ${
                                isCurrentUser ? "opacity-100" : "opacity-95"
                            }`}
                        >
                            <UserAvatar
                                src={senderAvatarSrc}
                                name={senderDisplayName}
                                color={senderAvatarColor}
                                className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs text-white shrink-0 shadow mt-0.5 overflow-hidden"
                            />

                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-white hover:underline cursor-pointer">
                                        {senderDisplayName}
                                    </span>
                                    <span className="text-[10px] font-mono px-1 rounded bg-discordDark text-discordMuted">
                                        {msg.senderRole}
                                    </span>
                                    <span className="text-[10px] text-discordMuted">
                                        {new Date(msg.timestamp).toLocaleTimeString([], {
                                            hour: "2-digit",
                                            minute: "2-digit",
                                        })}
                                    </span>
                                </div>

                                <div className="text-xs text-discordText mt-1 leading-relaxed whitespace-pre-wrap break-words">
                                    {/* Highlight @ai mentions */}
                                    {msg.content.includes("@ai") ? (
                                        <span>
                                            {msg.content.split(/(@ai)/gi).map((part, i) =>
                                                part.toLowerCase() === "@ai" ? (
                                                    <span
                                                        key={i}
                                                        className="bg-discordBlurple/30 text-discordBlurple font-semibold px-1 py-0.5 rounded"
                                                    >
                                                        @ai
                                                    </span>
                                                ) : (
                                                    part
                                                ),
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

                {typingUsers.size > 0 && (
                    <div className="text-[11px] italic text-slate-500" role="status" aria-live="polite">
                        {[...typingUsers.values()].join(", ")} {typingUsers.size === 1 ? "is" : "are"} typing…
                    </div>
                )}
                <div ref={messagesEndRef} />
            </div>

            {/* Message Input Box */}
            <div className="shrink-0 border-t border-discordHairline bg-discordOled p-4">
                <form onSubmit={handleSendMessage} className="space-y-2">
                    <div className="relative flex items-center rounded-xl border border-white/[0.1] bg-discordBlack focus-within:border-indigo-300/50">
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
                            onChange={e => handleMessageChange(e.target.value)}
                            onBlur={stopTyping}
                            placeholder={
                                wsStatus === "CONNECTED" ? `Message #${channelName}...` : "Chat is reconnecting…"
                            }
                            className="flex-1 bg-transparent py-3 text-xs text-slate-200 placeholder-slate-600 outline-none"
                        />

                        <button
                            type="submit"
                            disabled={!inputMessage.trim() || wsStatus !== "CONNECTED"}
                            title={wsStatus === "CONNECTED" ? "Send message" : "Chat service is not connected"}
                            className="px-3 py-2 text-discordMuted hover:text-discordBlurple disabled:opacity-30 transition"
                        >
                            <Send className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-discordMuted px-1">
                        <span>
                            Use <strong className="text-indigo-300">@ai &lt;question&gt;</strong> to ask the room
                            assistant
                        </span>
                        <span>Shared channel</span>
                    </div>
                </form>
            </div>
        </aside>
    );
};
