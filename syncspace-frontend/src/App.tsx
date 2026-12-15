import axios from "axios";
import {
    BookOpen,
    ChevronRight,
    Hash,
    Menu,
    MessageSquare,
    PanelRightClose,
    PanelRightOpen,
    Server as ServerIcon,
    Share2,
    Trash2,
    Wifi,
    WifiOff,
    X,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AiSidebar } from "./components/ai/AiSidebar";
import { AuthScreen } from "./components/auth/AuthScreen";
import { TeamChatPanel } from "./components/chat/TeamChatPanel";
import { NoteWorkspace } from "./components/notes/NoteWorkspace";
import { ProfileModal } from "./components/profile/ProfileModal";
import { CustomDropdown, DropdownOption } from "./components/ui/CustomDropdown";
import { UserAvatar } from "./components/ui/UserAvatar";
import { ChannelSidebar, ServerRail, WorkspaceManagerNotice } from "./components/workspace/WorkspaceNavigation";
import { authApi, notesApi, onBackendStatusChange, resolveMediaUrl, workspacesApi } from "./services/api";
import { ConnectionStatus, webSocketService } from "./services/websocket";
import {
    AiMessage,
    Channel,
    ChatMessage,
    ChatNotificationItem,
    ContentBlock,
    Note,
    OnlineMember,
    PublicUserProfile,
    Role,
    Server,
    User,
} from "./types";

const ROLE_OPTIONS: DropdownOption<"ACTUAL" | Role>[] = [
    { value: "ACTUAL", label: "Actual role" },
    { value: "ADMIN", label: "Admin" },
    { value: "EDITOR", label: "Editor" },
    { value: "COMMENTER", label: "Commenter" },
    { value: "VIEWER", label: "Viewer" },
];

const ACTIVE_CHANNEL_STORAGE_KEY = "syncspace_active_channel_v1";
const ACTIVE_WORKSPACE_STORAGE_KEY = "syncspace_active_workspace_v1";
const DEFAULT_DOCUMENT_TITLE = "Sync-Space | Collaborative Discord-Inspired Workspace";

const playNotificationChime = () => {
    try {
        const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(587.33, now);
        osc.frequency.setValueAtTime(880, now + 0.08);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.23);
        osc.onended = () => {
            void ctx.close().catch(() => {});
        };
    } catch {
        // Ignore autoplay restriction errors before user gesture
    }
};

const getInitialChannel = () => {
    try {
        return window.localStorage.getItem(ACTIVE_CHANNEL_STORAGE_KEY) || "";
    } catch {
        return "";
    }
};

const getInitialWorkspace = () => {
    try {
        return window.localStorage.getItem(ACTIVE_WORKSPACE_STORAGE_KEY) || "";
    } catch {
        return "";
    }
};

const getInitialInviteCode = () => {
    try {
        return new URLSearchParams(window.location.search).get("invite") || "";
    } catch {
        return "";
    }
};

const makeResponseBlocks = (message: AiMessage): ContentBlock[] => {
    const lines = message.content
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line && !/^#{1,6}\s/.test(line));

    if (message.actionType === "TASKS") {
        const tasks = lines
            .map(line => line.replace(/^(?:[-*•]|\d+[.)])\s*(?:\[[ xX]\]\s*)?/, "").trim())
            .filter(Boolean);
        if (tasks.length) {
            return tasks.map((content, index) => ({
                id: `ai-task-${Date.now()}-${index}`,
                type: "CHECKLIST",
                content,
                metadata: { checked: false },
            }));
        }
    }

    return [
        {
            id: `ai-response-${Date.now()}`,
            type: "PARAGRAPH",
            content: message.content,
        },
    ];
};

const parseTimestampMicros = (ts: string): number | null => {
    const match = ts.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?(?:\.(\d+))?$/);
    if (!match) return null;
    const baseMs = Date.parse(`${match[1]}${match[2] || ":00"}Z`);
    if (Number.isNaN(baseMs)) return null;
    const nanos = Number((match[3] || "").padEnd(9, "0").slice(0, 9));
    return baseMs * 1000 + Math.round(nanos / 1000);
};

const isSameMicrosecondVersion = (a?: string, b?: string): boolean => {
    if (!a || !b) return false;
    if (a === b) return true;
    const mA = parseTimestampMicros(a);
    const mB = parseTimestampMicros(b);
    return mA !== null && mB !== null && Math.abs(mA - mB) <= 1;
};

const serializeNoteSnapshot = (note: Note): string =>
    JSON.stringify({
        title: note.title.trim(),
        category: note.category.trim(),
        coverImage: note.coverImage || null,
        blocks: note.blocks.map(block => ({
            type: block.type,
            content: block.content,
            metadata: block.metadata || {},
        })),
        commentCount: (note.comments || []).length,
    });

export const App: React.FC = () => {
    const [currentUser, setCurrentUser] = useState<User | null>(null);
    const [isAuthLoading, setIsAuthLoading] = useState(true);
    const [notes, setNotes] = useState<Note[]>([]);
    const [isNotesLoading, setIsNotesLoading] = useState(false);
    const [workspaces, setWorkspaces] = useState<Server[]>([]);
    const [activeWorkspaceId, setActiveWorkspaceId] = useState(getInitialWorkspace);
    const [workspaceChannels, setWorkspaceChannels] = useState<Channel[]>([]);
    const [onlineMembers, setOnlineMembers] = useState<OnlineMember[]>([]);
    const [presenceLoaded, setPresenceLoaded] = useState(false);
    const [isChannelsLoading, setIsChannelsLoading] = useState(false);
    const [deletingChannelId, setDeletingChannelId] = useState<string | null>(null);
    const [activeNote, setActiveNote] = useState<Note | null>(null);
    const [activeChannelId, setActiveChannelId] = useState(getInitialChannel);
    const [initialInviteCode, setInitialInviteCode] = useState(getInitialInviteCode);
    const [activeStage, setActiveStage] = useState<"NOTE" | "CHAT">("NOTE");
    const [simulatedRole, setSimulatedRole] = useState<Role | null>(null);
    const [isProfileOpen, setIsProfileOpen] = useState(false);
    const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
    const [isWorkspaceManagerOpen, setIsWorkspaceManagerOpen] = useState(false);
    const [isAiOpen, setIsAiOpen] = useState(true);
    const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
    const [isBackendLive, setIsBackendLive] = useState<boolean | null>(null);
    const [wsStatus, setWsStatus] = useState<ConnectionStatus>("DISCONNECTED");
    const [toastMessage, setToastMessage] = useState<string | null>(null);
    const [channelsByWorkspace, setChannelsByWorkspace] = useState<Record<string, Channel[]>>({});
    const [unreadByRoom, setUnreadByRoom] = useState<Record<string, number>>({});
    const [chatNotifications, setChatNotifications] = useState<ChatNotificationItem[]>([]);
    const [activeChatPopup, setActiveChatPopup] = useState<ChatNotificationItem | null>(null);
    const [userProfilesById, setUserProfilesById] = useState<Record<string, PublicUserProfile>>({});
    const [userProfilesByEmail, setUserProfilesByEmail] = useState<Record<string, PublicUserProfile>>({});
    const [desktopPermission, setDesktopPermission] = useState<NotificationPermission | "unsupported">(() =>
        typeof window !== "undefined" && "Notification" in window ? window.Notification.permission : "unsupported",
    );
    const isMockMode = import.meta.env.VITE_ENABLE_MOCK_MODE === "true";
    const noteSaveQueues = useRef(new Map<string, Promise<void>>());
    const noteSaveTimers = useRef(new Map<string, number>());
    const noteUpdateVersions = useRef(new Map<string, number>());
    const noteServerVersions = useRef(new Map<string, string>());
    const latestNoteDrafts = useRef(new Map<string, Note>());
    const lastSavedSnapshots = useRef(new Map<string, string>());
    const conflictedNoteIds = useRef(new Set<string>());
    const noteSyncErrorNotified = useRef(false);
    const toastTimer = useRef<number | null>(null);
    const chatPopupTimer = useRef<number | null>(null);
    const seenChatMessageIds = useRef(new Set<string>());
    const requestedStageRef = useRef<"NOTE" | "CHAT" | null>(null);
    const pendingNotificationJumpRef = useRef<{ workspaceId: string; channelId: string; roomId: string } | null>(null);
    const fetchedUserIdsRef = useRef(new Set<string>());
    const fetchedEmailsRef = useRef(new Set<string>());

    const ensureUserProfiles = useCallback((input: { userIds?: string[]; emails?: string[] }) => {
        const newIds = (input.userIds || [])
            .map(id => id.trim())
            .filter(id => /^\d+$/.test(id) && !fetchedUserIdsRef.current.has(id));
        const newEmails = (input.emails || [])
            .map(email => email.trim().toLowerCase())
            .filter(email => email.includes("@") && !fetchedEmailsRef.current.has(email));

        if (newIds.length === 0 && newEmails.length === 0) return;
        newIds.forEach(id => fetchedUserIdsRef.current.add(id));
        newEmails.forEach(email => fetchedEmailsRef.current.add(email));

        void authApi
            .lookupUsers({ userIds: newIds, emails: newEmails })
            .then(profiles => {
                if (profiles.length === 0) return;
                setUserProfilesById(current => {
                    const next = { ...current };
                    profiles.forEach(profile => {
                        next[profile.id] = profile;
                        fetchedUserIdsRef.current.add(profile.id);
                    });
                    return next;
                });
                setUserProfilesByEmail(current => {
                    const next = { ...current };
                    profiles.forEach(profile => {
                        const normalized = profile.email.toLowerCase();
                        next[normalized] = profile;
                        fetchedEmailsRef.current.add(normalized);
                    });
                    return next;
                });
            })
            .catch(() => {
                newIds.forEach(id => fetchedUserIdsRef.current.delete(id));
                newEmails.forEach(email => fetchedEmailsRef.current.delete(email));
            });
    }, []);

    const showToast = useCallback((message: string) => {
        setToastMessage(message);
        if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setToastMessage(null), 3200);
    }, []);

    const activeWorkspace = workspaces.find(workspace => workspace.id === activeWorkspaceId) || null;
    const channels = useMemo<Channel[]>(() => {
        const noteChannels = workspaceChannels.map(channel => {
            if (channel.type !== "NOTE") return channel;
            const note = notes.find(item => item.id === channel.noteId);
            return note
                ? { ...channel, name: note.title || channel.name, category: note.category || channel.category }
                : channel;
        });
        const docChannels = noteChannels
            .filter(
                channel =>
                    channel.type === "NOTE" &&
                    notes.find(note => note.id === channel.noteId)?.blocks.some(block => block.type === "DOCUMENT"),
            )
            .map(channel => ({
                ...channel,
                id: `docs:${channel.id}`,
                name: `${channel.name} · docs`,
                category: "Shared documents",
                type: "SHARED_DOC" as const,
            }));
        return [...noteChannels, ...docChannels];
    }, [notes, workspaceChannels]);
    const activeChannel = channels.find(channel => channel.id === activeChannelId) || channels[0] || null;
    const effectiveRole =
        simulatedRole ||
        activeNote?.collaborators.find(collaborator => collaborator.userId === currentUser?.id)?.role ||
        currentUser?.role ||
        "VIEWER";
    const isNoteStage = activeChannel?.type !== "TEXT";
    const isChatStage = activeChannel?.type === "TEXT" || (isNoteStage && activeStage === "CHAT");
    const chatRoomId = activeChannel?.roomId || "";
    const canManageNote = effectiveRole === "ADMIN";

    const selectChannel = useCallback(
        (channel: Channel) => {
            setActiveChannelId(channel.id);
            setActiveStage(channel.type === "TEXT" ? "CHAT" : "NOTE");
            setIsMobileNavOpen(false);
            if (channel.noteId) {
                setActiveNote(current =>
                    current?.id === channel.noteId
                        ? current
                        : notes.find(note => note.id === channel.noteId) || current,
                );
            }
        },
        [notes],
    );

    useEffect(() => {
        let active = true;
        authApi
            .me()
            .then(user => {
                if (active) setCurrentUser(user);
            })
            .catch(() => {
                if (active) setCurrentUser(null);
            })
            .finally(() => {
                if (active) setIsAuthLoading(false);
            });
        return () => {
            active = false;
        };
    }, []);

    useEffect(() => {
        const unsubscribe = onBackendStatusChange(setIsBackendLive);
        return unsubscribe;
    }, []);

    useEffect(() => webSocketService.onStatusChange(setWsStatus), []);

    useEffect(() => {
        if (!currentUser || !activeWorkspaceId) {
            setOnlineMembers([]);
            setPresenceLoaded(false);
            return;
        }

        setOnlineMembers([]);
        setPresenceLoaded(false);
        return webSocketService.subscribePresence(activeWorkspaceId, members => {
            setOnlineMembers(members);
            setPresenceLoaded(true);
            setUserProfilesById(current => {
                let changed = false;
                const next = { ...current };
                members.forEach(member => {
                    const existing = next[member.userId];
                    const resolvedAvatar = resolveMediaUrl(member.avatarUrl) ?? null;
                    if (existing) {
                        if (
                            existing.displayName !== member.displayName ||
                            existing.avatarColor !== (member.avatarColor || existing.avatarColor) ||
                            existing.avatarUrl !== resolvedAvatar
                        ) {
                            next[member.userId] = {
                                ...existing,
                                displayName: member.displayName,
                                avatarColor: member.avatarColor || existing.avatarColor,
                                avatarUrl: resolvedAvatar,
                            };
                            changed = true;
                        }
                    }
                });
                return changed ? next : current;
            });
            ensureUserProfiles({ userIds: members.map(member => member.userId) });
        });
    }, [activeWorkspaceId, currentUser?.id, ensureUserProfiles]);

    useEffect(() => {
        if (wsStatus !== "CONNECTED") setPresenceLoaded(false);
    }, [wsStatus]);

    useEffect(() => {
        if (!currentUser) return;
        let active = true;
        setIsNotesLoading(true);
        Promise.all([notesApi.getNotes(), workspacesApi.getWorkspaces()])
            .then(([loadedNotes, loadedWorkspaces]) => {
                if (!active) return;
                loadedNotes.forEach(note => {
                    noteServerVersions.current.set(note.id, note.updatedAt);
                    lastSavedSnapshots.current.set(note.id, serializeNoteSnapshot(note));
                });
                setNotes(loadedNotes);
                setWorkspaces(loadedWorkspaces);
                const savedWorkspaceId = getInitialWorkspace();
                const selectedWorkspace =
                    loadedWorkspaces.find(workspace => workspace.id === savedWorkspaceId) || loadedWorkspaces[0];
                setActiveWorkspaceId(selectedWorkspace?.id || "");
                if (loadedWorkspaces.length === 0) setIsWorkspaceManagerOpen(true);
            })
            .catch(() => {
                if (active)
                    showToast("Unable to load workspaces and notes. Check the API Gateway connection and retry.");
            })
            .finally(() => {
                if (active) setIsNotesLoading(false);
            });
        return () => {
            active = false;
        };
    }, [currentUser, showToast]);

    useEffect(() => {
        if (currentUser && initialInviteCode) setIsWorkspaceManagerOpen(true);
    }, [currentUser, initialInviteCode]);

    useEffect(() => {
        if (!currentUser || !activeWorkspaceId) {
            setWorkspaceChannels([]);
            setIsChannelsLoading(false);
            return;
        }
        let active = true;
        setIsChannelsLoading(true);
        workspacesApi
            .getChannels(activeWorkspaceId)
            .then(loadedChannels => {
                if (!active) return;
                setWorkspaceChannels(loadedChannels);
                const pendingJump = pendingNotificationJumpRef.current;
                if (pendingJump && pendingJump.workspaceId === activeWorkspaceId) {
                    const jumpTarget = loadedChannels.find(
                        channel => channel.id === pendingJump.channelId || channel.roomId === pendingJump.roomId,
                    );
                    pendingNotificationJumpRef.current = null;
                    if (jumpTarget) {
                        requestedStageRef.current = "CHAT";
                        setActiveChannelId(jumpTarget.id);
                        setActiveStage("CHAT");
                        return;
                    }
                }
                const savedChannelId = getInitialChannel();
                const selected =
                    loadedChannels.find(channel => channel.id === savedChannelId) ||
                    loadedChannels.find(channel => channel.type === "TEXT") ||
                    loadedChannels[0];
                setActiveChannelId(current =>
                    loadedChannels.some(channel => channel.id === current) ? current : selected?.id || "",
                );
            })
            .catch(() => {
                if (active) {
                    setWorkspaceChannels([]);
                    showToast("Unable to load workspace channels. Check the API Gateway connection and retry.");
                }
            })
            .finally(() => {
                if (active) setIsChannelsLoading(false);
            });
        return () => {
            active = false;
        };
    }, [activeWorkspaceId, currentUser, showToast]);

    useEffect(() => {
        if (!activeChannel) return;
        if (requestedStageRef.current) {
            setActiveStage(requestedStageRef.current);
            requestedStageRef.current = null;
            return;
        }
        setActiveStage(activeChannel.type === "TEXT" ? "CHAT" : "NOTE");
    }, [activeChannel?.id, activeChannel?.type]);

    useEffect(() => {
        if (!activeWorkspaceId) return;
        setChannelsByWorkspace(current => ({
            ...current,
            [activeWorkspaceId]: workspaceChannels,
        }));
    }, [activeWorkspaceId, workspaceChannels]);

    useEffect(() => {
        if (!currentUser || workspaces.length === 0) {
            setChannelsByWorkspace({});
            return;
        }
        let active = true;
        void Promise.allSettled(
            workspaces.map(async ws => ({
                workspaceId: ws.id,
                channels: await workspacesApi.getChannels(ws.id),
            })),
        ).then(results => {
            if (!active) return;
            setChannelsByWorkspace(current => {
                const next: Record<string, Channel[]> = {};
                results.forEach((result, idx) => {
                    const wsId = workspaces[idx].id;
                    if (result.status === "fulfilled") {
                        next[wsId] = result.value.channels;
                    } else if (current[wsId]) {
                        next[wsId] = current[wsId];
                    }
                });
                return next;
            });
        });
        return () => {
            active = false;
        };
    }, [currentUser?.id, workspaces]);

    const roomToChannelMap = useMemo(() => {
        const map = new Map<string, Channel>();
        Object.entries(channelsByWorkspace).forEach(([wsId, wsChannels]) => {
            wsChannels.forEach(channel => {
                if (channel.roomId && channel.type !== "SHARED_DOC") {
                    const resolvedName =
                        channel.type === "NOTE"
                            ? notes.find(item => item.id === channel.noteId)?.title || channel.name
                            : channel.name;
                    map.set(channel.roomId, {
                        ...channel,
                        name: resolvedName,
                        serverId: channel.serverId || wsId,
                    });
                }
            });
        });
        return map;
    }, [channelsByWorkspace, notes]);

    const subscribedRoomKeys = useMemo(() => [...roomToChannelMap.keys()].sort().join("|"), [roomToChannelMap]);

    const unreadByWorkspace = useMemo<Record<string, number>>(() => {
        const counts: Record<string, number> = {};
        Object.entries(channelsByWorkspace).forEach(([wsId, wsChannels]) => {
            const sum = wsChannels.reduce((acc, ch) => acc + (unreadByRoom[ch.roomId] || 0), 0);
            if (sum > 0) counts[wsId] = sum;
        });
        return counts;
    }, [channelsByWorkspace, unreadByRoom]);

    const totalUnreadChatCount = useMemo(
        () => Object.values(unreadByRoom).reduce((acc, count) => acc + count, 0),
        [unreadByRoom],
    );

    useEffect(() => {
        document.title =
            totalUnreadChatCount > 0 ? `(${totalUnreadChatCount}) ${DEFAULT_DOCUMENT_TITLE}` : DEFAULT_DOCUMENT_TITLE;
    }, [totalUnreadChatCount]);

    useEffect(() => {
        if (!isChatStage || !chatRoomId) return;
        setUnreadByRoom(current => {
            if (!current[chatRoomId]) return current;
            const next = { ...current };
            delete next[chatRoomId];
            return next;
        });
        setChatNotifications(current =>
            current.some(item => item.roomId === chatRoomId && !item.read)
                ? current.map(item => (item.roomId === chatRoomId ? { ...item, read: true } : item))
                : current,
        );
    }, [isChatStage, chatRoomId]);

    const openChatFromNotification = useCallback(
        (item: ChatNotificationItem) => {
            setActiveChatPopup(current => (current?.id === item.id ? null : current));
            setUnreadByRoom(current => {
                if (!current[item.roomId]) return current;
                const next = { ...current };
                delete next[item.roomId];
                return next;
            });
            setChatNotifications(current =>
                current.map(entry => (entry.roomId === item.roomId ? { ...entry, read: true } : entry)),
            );
            setIsMobileNavOpen(false);

            if (item.workspaceId !== activeWorkspaceId) {
                pendingNotificationJumpRef.current = {
                    workspaceId: item.workspaceId,
                    channelId: item.channelId,
                    roomId: item.roomId,
                };
                setActiveWorkspaceId(item.workspaceId);
                setWorkspaceChannels([]);
                setActiveChannelId("");
                return;
            }

            const target = channels.find(
                ch => ch.type !== "SHARED_DOC" && (ch.id === item.channelId || ch.roomId === item.roomId),
            );
            requestedStageRef.current = "CHAT";
            if (target) {
                setActiveChannelId(target.id);
                if (target.noteId) {
                    const matchedNote = notes.find(n => n.id === target.noteId);
                    if (matchedNote) setActiveNote(matchedNote);
                }
            } else {
                setActiveChannelId(item.channelId);
            }
            setActiveStage("CHAT");
        },
        [activeWorkspaceId, channels, notes],
    );

    const requestDesktopNotificationPermission = useCallback(() => {
        if (typeof window === "undefined" || !("Notification" in window)) return;
        void window.Notification.requestPermission().then(permission => {
            setDesktopPermission(permission);
            if (permission === "granted") {
                showToast("Browser chat notifications enabled.");
            }
        });
    }, [showToast]);

    const handleIncomingRoomMessageRef = useRef<(roomId: string, msg: ChatMessage) => void>(() => {});
    handleIncomingRoomMessageRef.current = (roomId: string, msg: ChatMessage) => {
        if (!currentUser || msg.senderId === currentUser.id) return;

        const dedupeKey = `${roomId}:${msg.id}`;
        if (seenChatMessageIds.current.has(dedupeKey)) return;
        seenChatMessageIds.current.add(dedupeKey);
        if (seenChatMessageIds.current.size > 500) {
            const oldest = seenChatMessageIds.current.values().next().value;
            if (oldest) seenChatMessageIds.current.delete(oldest);
        }

        const channel = roomToChannelMap.get(roomId);
        if (!channel) return;

        const workspaceName = workspaces.find(ws => ws.id === channel.serverId)?.name || "Workspace";
        const isTabVisible = typeof document !== "undefined" && document.visibilityState === "visible";
        const isWindowFocused = isTabVisible && document.hasFocus();
        const isViewingThisChat =
            isTabVisible && isChatStage && chatRoomId === roomId && activeWorkspace?.id === channel.serverId;

        const item: ChatNotificationItem = {
            id: dedupeKey,
            workspaceId: channel.serverId,
            workspaceName,
            channelId: channel.id,
            channelName: channel.name,
            roomId,
            senderId: msg.senderId,
            senderName: msg.senderName,
            senderAvatarColor: msg.senderAvatarColor || "#5865F2",
            senderAvatarUrl: resolveMediaUrl(msg.senderAvatarUrl),
            content: msg.content,
            timestamp: msg.timestamp,
            read: isViewingThisChat,
            isBot: msg.isBot,
        };
        if (!msg.isBot) {
            ensureUserProfiles({ userIds: [msg.senderId] });
        }

        setChatNotifications(current => [item, ...current].slice(0, 30));

        if (!isViewingThisChat) {
            setUnreadByRoom(current => ({
                ...current,
                [roomId]: (current[roomId] || 0) + 1,
            }));
        }

        if (currentUser.status === "DND") return;

        if (!isViewingThisChat) {
            playNotificationChime();
            setActiveChatPopup(item);
            if (chatPopupTimer.current !== null) window.clearTimeout(chatPopupTimer.current);
            chatPopupTimer.current = window.setTimeout(() => {
                setActiveChatPopup(current => (current?.id === item.id ? null : current));
            }, 5000);
        } else if (!isWindowFocused) {
            playNotificationChime();
        }

        if (
            (!isViewingThisChat || !isWindowFocused) &&
            typeof window !== "undefined" &&
            "Notification" in window &&
            window.Notification.permission === "granted"
        ) {
            try {
                const desktopNotice = new window.Notification(`${msg.senderName} in #${channel.name}`, {
                    body: msg.content,
                    icon:
                        resolveMediaUrl(msg.senderAvatarUrl) ||
                        userProfilesById[msg.senderId]?.avatarUrl ||
                        "/logo.jpg",
                    tag: roomId,
                });
                desktopNotice.onclick = () => {
                    window.focus();
                    openChatFromNotification(item);
                    desktopNotice.close();
                };
            } catch {
                // Ignore environments where Notification constructor is restricted
            }
        }
    };

    useEffect(() => {
        if (!currentUser || !subscribedRoomKeys) return;
        const roomIds = subscribedRoomKeys.split("|").filter(Boolean);
        const unsubscribers = roomIds.map(roomId =>
            webSocketService.subscribe(roomId, msg => {
                handleIncomingRoomMessageRef.current(roomId, msg);
            }),
        );
        return () => {
            unsubscribers.forEach(unsub => unsub());
        };
    }, [currentUser?.id, subscribedRoomKeys]);

    useEffect(() => {
        if (!activeChannel || !activeChannel.noteId) {
            setActiveNote(null);
            return;
        }
        const note = notes.find(item => item.id === activeChannel.noteId);
        if (note) setActiveNote(current => (current === note ? current : note));
    }, [activeChannel?.id, activeChannel?.noteId, notes]);

    useEffect(() => {
        if (!currentUser || !activeNote) return;
        const collabIds = (activeNote.collaborators || []).map(c => c.userId);
        const collabEmails = (activeNote.collaborators || []).map(c => c.userEmail);
        const commentAuthorIds = (activeNote.comments || []).map(c => c.authorId);
        ensureUserProfiles({
            userIds: [...collabIds, ...commentAuthorIds],
            emails: collabEmails,
        });
    }, [activeNote, currentUser, ensureUserProfiles]);

    useEffect(() => {
        const noteId = activeNote?.id;
        if (!currentUser || !noteId || activeChannel?.type === "TEXT") return;

        let active = true;
        let requestInFlight = false;
        const syncActiveNote = async () => {
            if (
                requestInFlight ||
                noteSaveQueues.current.has(noteId) ||
                noteSaveTimers.current.has(noteId) ||
                conflictedNoteIds.current.has(noteId)
            )
                return;

            const editVersionAtStart = noteUpdateVersions.current.get(noteId) || 0;
            requestInFlight = true;
            try {
                const latestVersion = await notesApi.getNoteVersion(noteId);
                if (
                    !active ||
                    (noteUpdateVersions.current.get(noteId) || 0) !== editVersionAtStart ||
                    noteSaveQueues.current.has(noteId) ||
                    noteSaveTimers.current.has(noteId) ||
                    conflictedNoteIds.current.has(noteId)
                )
                    return;
                const knownVersion = noteServerVersions.current.get(noteId);
                if (isSameMicrosecondVersion(latestVersion, knownVersion)) {
                    if (latestVersion !== knownVersion) {
                        noteServerVersions.current.set(noteId, latestVersion);
                    }
                    noteSyncErrorNotified.current = false;
                    return;
                }
                const latest = await notesApi.getNoteById(noteId);
                if (
                    !active ||
                    (noteUpdateVersions.current.get(noteId) || 0) !== editVersionAtStart ||
                    noteSaveQueues.current.has(noteId) ||
                    noteSaveTimers.current.has(noteId) ||
                    conflictedNoteIds.current.has(noteId)
                )
                    return;

                noteServerVersions.current.set(noteId, latest.updatedAt);
                lastSavedSnapshots.current.set(noteId, serializeNoteSnapshot(latest));
                setNotes(current =>
                    current.map(note =>
                        note.id === latest.id && !isSameMicrosecondVersion(note.updatedAt, latest.updatedAt)
                            ? latest
                            : note,
                    ),
                );
                setActiveNote(current =>
                    current?.id === latest.id && !isSameMicrosecondVersion(current.updatedAt, latest.updatedAt)
                        ? latest
                        : current,
                );
                noteSyncErrorNotified.current = false;
            } catch {
                if (active && !noteSyncErrorNotified.current) {
                    noteSyncErrorNotified.current = true;
                    showToast("Live note sync is temporarily unavailable. Check your connection.");
                }
            } finally {
                requestInFlight = false;
            }
        };

        const intervalId = window.setInterval(() => void syncActiveNote(), 2500);
        void syncActiveNote();
        return () => {
            active = false;
            window.clearInterval(intervalId);
        };
    }, [activeChannel?.type, activeNote?.id, currentUser?.id, showToast]);

    useEffect(() => {
        try {
            window.localStorage.setItem(ACTIVE_CHANNEL_STORAGE_KEY, activeChannelId);
        } catch {
            showToast("The selected channel could not be saved in this browser.");
        }
    }, [activeChannelId, showToast]);

    useEffect(() => {
        try {
            if (activeWorkspaceId) window.localStorage.setItem(ACTIVE_WORKSPACE_STORAGE_KEY, activeWorkspaceId);
            else window.localStorage.removeItem(ACTIVE_WORKSPACE_STORAGE_KEY);
        } catch {
            showToast("The selected workspace could not be saved in this browser.");
        }
    }, [activeWorkspaceId, showToast]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "i") {
                event.preventDefault();
                setIsAiOpen(open => !open);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    useEffect(
        () => () => {
            if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
            if (chatPopupTimer.current !== null) window.clearTimeout(chatPopupTimer.current);
            noteSaveTimers.current.forEach(timer => window.clearTimeout(timer));
        },
        [],
    );

    const handleLogin = (user: User) => {
        setCurrentUser(user);
        showToast(`Welcome back, ${user.displayName}.`);
    };

    const handleLogout = async () => {
        try {
            await authApi.logout();
            webSocketService.disconnect();
            noteServerVersions.current.clear();
            latestNoteDrafts.current.clear();
            lastSavedSnapshots.current.clear();
            conflictedNoteIds.current.clear();
            noteSaveTimers.current.forEach(timer => window.clearTimeout(timer));
            noteSaveTimers.current.clear();
            setNotes([]);
            setWorkspaces([]);
            setWorkspaceChannels([]);
            setChannelsByWorkspace({});
            setUnreadByRoom({});
            setChatNotifications([]);
            setActiveChatPopup(null);
            setUserProfilesById({});
            setUserProfilesByEmail({});
            fetchedUserIdsRef.current.clear();
            fetchedEmailsRef.current.clear();
            seenChatMessageIds.current.clear();
            setActiveWorkspaceId("");
            setActiveChannelId("");
            setActiveNote(null);
            setCurrentUser(null);
            setSimulatedRole(null);
            showToast("You have been signed out.");
        } catch {
            showToast("Could not confirm sign-out. Please try again.");
        }
    };

    const handleUpdateProfile = async (updatedUser: User) => {
        try {
            const savedUser = await authApi.updateProfile(updatedUser);
            setCurrentUser(savedUser);
            webSocketService.refreshIdentity();
            showToast("Profile saved.");
        } catch {
            showToast("Profile changes were not saved. Check the API Gateway connection.");
            throw new Error("Profile update failed");
        }
    };

    const handleCreateNote = async () => {
        if (!currentUser || !activeWorkspace) {
            showToast("Create or join a workspace before adding a note.");
            return;
        }
        try {
            const channel = await workspacesApi.createChannel(activeWorkspace.id, {
                name: "Untitled note",
                category: "General",
                type: "NOTE",
                title: "Untitled note",
                noteCategory: "General",
                blocks: [
                    {
                        id: `b-${Date.now()}`,
                        type: "PARAGRAPH",
                        content: "",
                    },
                ],
            });
            if (!channel.noteId) throw new Error("The server did not link the created note to its channel.");
            const newNote = await notesApi.getNoteById(channel.noteId);
            setNotes(current => [newNote, ...current]);
            setWorkspaceChannels(current => [...current, channel]);
            setActiveNote(newNote);
            setActiveChannelId(channel.id);
            setActiveStage("NOTE");
            noteServerVersions.current.set(newNote.id, newNote.updatedAt);
            lastSavedSnapshots.current.set(newNote.id, serializeNoteSnapshot(newNote));
            showToast("Note created.");
        } catch {
            showToast("The note could not be created. Check the API Gateway connection.");
        }
    };

    const handleUpdateNote = (updated: Note) => {
        if (conflictedNoteIds.current.has(updated.id)) return;
        latestNoteDrafts.current.set(updated.id, updated);
        setNotes(current => current.map(note => (note.id === updated.id ? updated : note)));
        setActiveNote(current => (current?.id === updated.id ? updated : current));

        const version = (noteUpdateVersions.current.get(updated.id) || 0) + 1;
        noteUpdateVersions.current.set(updated.id, version);
        const existingTimer = noteSaveTimers.current.get(updated.id);
        if (existingTimer !== undefined) window.clearTimeout(existingTimer);
        const saveTimer = window.setTimeout(() => {
            noteSaveTimers.current.delete(updated.id);
            const previousSave = noteSaveQueues.current.get(updated.id) || Promise.resolve();
            const nextSave = previousSave.then(async () => {
                if (conflictedNoteIds.current.has(updated.id) || noteSaveTimers.current.has(updated.id)) return;
                const draftToSave = latestNoteDrafts.current.get(updated.id) || updated;
                const versionToSave = noteUpdateVersions.current.get(updated.id) || version;
                const expectedUpdatedAt = noteServerVersions.current.get(updated.id) || draftToSave.updatedAt;

                const applySavedMetadata = (saved: Note, savedDraft: Note, savedVersion: number) => {
                    noteServerVersions.current.set(saved.id, saved.updatedAt);
                    lastSavedSnapshots.current.set(saved.id, serializeNoteSnapshot(savedDraft));
                    if (noteUpdateVersions.current.get(updated.id) === savedVersion) {
                        const mergeSavedMetadata = (note: Note): Note => ({
                            ...note,
                            updatedAt: saved.updatedAt,
                            collaborators: saved.collaborators,
                            comments: saved.comments,
                        });
                        setNotes(current =>
                            current.map(note => (note.id === saved.id ? mergeSavedMetadata(note) : note)),
                        );
                        setActiveNote(current => (current?.id === saved.id ? mergeSavedMetadata(current) : current));
                    } else {
                        setNotes(current =>
                            current.map(note =>
                                note.id === saved.id ? { ...note, updatedAt: saved.updatedAt } : note,
                            ),
                        );
                        setActiveNote(current =>
                            current?.id === saved.id ? { ...current, updatedAt: saved.updatedAt } : current,
                        );
                    }
                };

                try {
                    const saved = await notesApi.updateNote(updated.id, {
                        ...draftToSave,
                        updatedAt: expectedUpdatedAt,
                    });
                    applySavedMetadata(saved, draftToSave, versionToSave);
                } catch (error) {
                    if (axios.isAxiosError(error) && error.response?.status === 409) {
                        try {
                            const latest = await notesApi.getNoteById(updated.id);
                            const lastSnapshot = lastSavedSnapshots.current.get(updated.id);
                            const isOwnPreviousState =
                                (lastSnapshot !== undefined && serializeNoteSnapshot(latest) === lastSnapshot) ||
                                isSameMicrosecondVersion(latest.updatedAt, expectedUpdatedAt);

                            if (isOwnPreviousState) {
                                noteServerVersions.current.set(latest.id, latest.updatedAt);
                                const retryDraft = latestNoteDrafts.current.get(updated.id) || draftToSave;
                                const retryVersion = noteUpdateVersions.current.get(updated.id) || versionToSave;
                                const retried = await notesApi.updateNote(updated.id, {
                                    ...retryDraft,
                                    updatedAt: latest.updatedAt,
                                });
                                applySavedMetadata(retried, retryDraft, retryVersion);
                                return;
                            }

                            conflictedNoteIds.current.add(updated.id);
                            const queuedTimer = noteSaveTimers.current.get(updated.id);
                            if (queuedTimer !== undefined) window.clearTimeout(queuedTimer);
                            noteSaveTimers.current.delete(updated.id);
                            latestNoteDrafts.current.delete(updated.id);
                            noteServerVersions.current.set(latest.id, latest.updatedAt);
                            lastSavedSnapshots.current.set(latest.id, serializeNoteSnapshot(latest));
                            setNotes(current => current.map(note => (note.id === latest.id ? latest : note)));
                            setActiveNote(current => (current?.id === latest.id ? latest : current));
                            showToast("A collaborator changed this note. Latest version loaded; reapply your edit.");
                        } catch {
                            showToast(
                                "A collaborator changed this note, but the latest version could not be loaded. Refresh before editing.",
                            );
                        }
                        return;
                    }
                    showToast("Note changes were not saved. Check the API Gateway connection.");
                }
            });
            noteSaveQueues.current.set(updated.id, nextSave);
            void nextSave.finally(() => {
                if (noteSaveQueues.current.get(updated.id) === nextSave) noteSaveQueues.current.delete(updated.id);
                conflictedNoteIds.current.delete(updated.id);
            });
        }, 450);
        noteSaveTimers.current.set(updated.id, saveTimer);
    };

    const handleDeleteNote = async (noteId: string) => {
        try {
            await notesApi.deleteNote(noteId);
        } catch {
            showToast("The note was not deleted. Check the API Gateway connection.");
            return;
        }
        const remaining = notes.filter(note => note.id !== noteId);
        const nextNote = remaining[0] || null;
        const deletedChannel = workspaceChannels.find(channel => channel.noteId === noteId);
        if (deletedChannel && activeWorkspace) {
            try {
                await workspacesApi.deleteChannel(activeWorkspace.id, deletedChannel.id);
            } catch {
                showToast("The note was deleted, but its workspace channel could not be removed.");
            }
            setWorkspaceChannels(current => current.filter(channel => channel.id !== deletedChannel.id));
        }
        setNotes(remaining);
        setActiveNote(nextNote);
        const nextChannel =
            workspaceChannels.find(channel => channel.noteId === nextNote?.id) ||
            workspaceChannels.find(channel => channel.type === "TEXT" && channel.id !== deletedChannel?.id) ||
            workspaceChannels.find(channel => channel.id !== deletedChannel?.id);
        setActiveChannelId(nextChannel?.id || "");
        setActiveStage(nextChannel?.type === "TEXT" ? "CHAT" : "NOTE");
        noteServerVersions.current.delete(noteId);
        latestNoteDrafts.current.delete(noteId);
        lastSavedSnapshots.current.delete(noteId);
        conflictedNoteIds.current.delete(noteId);
        const timer = noteSaveTimers.current.get(noteId);
        if (timer !== undefined) window.clearTimeout(timer);
        noteSaveTimers.current.delete(noteId);
        showToast("Note deleted.");
    };

    const handleDeleteNoteChannel = async (channel: Channel) => {
        if (!activeWorkspace || deletingChannelId !== null) return;
        const confirmed = window.confirm(`Remove "${channel.name}" from this workspace? The note itself will be kept.`);
        if (!confirmed) return;

        setDeletingChannelId(channel.id);
        try {
            await workspacesApi.deleteChannel(activeWorkspace.id, channel.id);
        } catch {
            showToast("The note channel could not be removed. Check your workspace permissions and API connection.");
            setDeletingChannelId(null);
            return;
        }

        setWorkspaceChannels(current => current.filter(entry => entry.id !== channel.id));
        if (activeChannelId === channel.id || activeChannelId === `docs:${channel.id}`) {
            const nextChannel =
                workspaceChannels.find(entry => entry.id !== channel.id && entry.type === "TEXT") ||
                workspaceChannels.find(entry => entry.id !== channel.id);
            setActiveChannelId(nextChannel?.id || "");
            setActiveStage(nextChannel?.type === "TEXT" ? "CHAT" : "NOTE");
        }
        setDeletingChannelId(null);
        showToast("Note channel removed. The note is still available in your notes.");
    };

    const handleInsertResponse = (message: AiMessage) => {
        if (!activeNote) return;
        handleUpdateNote({ ...activeNote, blocks: [...activeNote.blocks, ...makeResponseBlocks(message)] });
        showToast("AI response added to the note.");
    };

    const handleSendToChannel = (content: string) => {
        if (!currentUser || !activeChannel || !chatRoomId) return;
        const sent = webSocketService.sendMessage(chatRoomId, {
            room: chatRoomId,
            senderId: currentUser.id,
            senderName: currentUser.displayName,
            senderRole: effectiveRole,
            senderAvatarColor: currentUser.avatarColor,
            senderAvatarUrl: currentUser.avatarUrl,
            content,
        });
        showToast(
            sent ? "AI response sent to the active channel." : "Chat is disconnected. The response was not sent.",
        );
    };

    const handleSelectWorkspace = (workspace: Server) => {
        setActiveWorkspaceId(workspace.id);
        setWorkspaceChannels([]);
        setActiveChannelId("");
        setIsMobileNavOpen(false);
    };

    const handleCreateWorkspace = async (name: string, description: string) => {
        const workspace = await workspacesApi.createWorkspace({ name, description });
        const refreshed = await workspacesApi.getWorkspaces();
        setWorkspaces(refreshed);
        setActiveWorkspaceId(workspace.id);
        setWorkspaceChannels([]);
        setActiveChannelId("");
        setIsWorkspaceManagerOpen(false);
        showToast(`Workspace “${workspace.name}” created.`);
    };

    const handleSendToChannel = (content: string) => {
        if (!currentUser || !activeChannel || !chatRoomId) return;
        const sent = webSocketService.sendMessage(chatRoomId, {
            room: chatRoomId,
            senderId: currentUser.id,
            senderName: currentUser.displayName,
            senderRole: effectiveRole,
            senderAvatarColor: currentUser.avatarColor,
            content,
        });
        showToast(
            sent ? "AI response sent to the active channel." : "Chat is disconnected. The response was not sent.",
        );
    };

    const handleCreateTextChannel = async (name: string, category: string) => {
        if (!activeWorkspace) throw new Error("Select a workspace first.");
        const channel = await workspacesApi.createChannel(activeWorkspace.id, {
            name,
            category,
            type: "TEXT",
        });
        setWorkspaceChannels(current => [...current, channel]);
        showToast(`Text channel #${channel.name} created.`);
    };

    if (isAuthLoading) {
        return (
            <div className="flex h-[100dvh] items-center justify-center bg-discordBlack text-sm text-slate-300">
                <div className="flex items-center gap-3">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-indigo-300" /> Connecting to SyncSpace…
                </div>
            </div>
        );
    }

    if (!currentUser) return <AuthScreen onLogin={handleLogin} />;

    const noteRoleValue = simulatedRole || "ACTUAL";
    const roleOptions = ROLE_OPTIONS.map(option =>
        option.value === "ACTUAL" ? { ...option, label: `Actual · ${currentUser.role}` } : option,
    );

    return (
        <div className="grid h-[100dvh] w-full grid-cols-[72px_256px_minmax(0,1fr)] overflow-hidden bg-discordBlack text-slate-200 max-[720px]:grid-cols-[minmax(0,1fr)]">
            <div className="max-[720px]:hidden">
                <ServerRail
                    servers={workspaces}
                    activeServerId={activeWorkspace?.id || ""}
                    unreadByWorkspace={unreadByWorkspace}
                    onSelect={handleSelectWorkspace}
                    onOpenWorkspaceManager={() => setIsWorkspaceManagerOpen(true)}
                />
            </div>

            <div className="max-[720px]:hidden">
                {activeWorkspace ? (
                    <ChannelSidebar
                        server={activeWorkspace}
                        channels={channels}
                        activeChannelId={activeChannel?.id || ""}
                        notes={notes}
                        user={currentUser}
                        onlineMembers={onlineMembers}
                        userProfilesById={userProfilesById}
                        isPresenceReady={presenceLoaded}
                        isLoading={isNotesLoading || isChannelsLoading}
                        unreadByRoom={unreadByRoom}
                        notifications={chatNotifications}
                        desktopPermission={desktopPermission}
                        onRequestDesktopPermission={requestDesktopNotificationPermission}
                        onSelectNotification={openChatFromNotification}
                        onMarkAllNotificationsRead={() => {
                            setUnreadByRoom({});
                            setChatNotifications(current => current.map(entry => ({ ...entry, read: true })));
                        }}
                        onClearNotifications={() => {
                            setUnreadByRoom({});
                            setChatNotifications([]);
                        }}
                        onSelectChannel={selectChannel}
                        onDeleteNoteChannel={channel => void handleDeleteNoteChannel(channel)}
                        deletingChannelId={deletingChannelId}
                        onCreateNote={() => void handleCreateNote()}
                        onOpenProfile={() => setIsProfileOpen(true)}
                        onLogout={() => void handleLogout()}
                        onOpenWorkspaceManager={() => setIsWorkspaceManagerOpen(true)}
                    />
                ) : (
                    <aside className="flex h-full w-[256px] flex-col border-r border-discordHairline bg-discordDark p-4">
                        <p className="text-sm font-semibold text-slate-200">No workspace selected</p>
                        <p className="mt-2 text-xs leading-relaxed text-slate-500">
                            Create a workspace or join one with an invite to get started.
                        </p>
                        <button
                            type="button"
                            onClick={() => setIsWorkspaceManagerOpen(true)}
                            className="mt-4 rounded-lg bg-indigo-500 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
                        >
                            Create or join
                        </button>
                    </aside>
                )}
            </div>

            <main
                className={`workspace-stage relative grid h-full min-h-0 min-w-0 overflow-hidden ${isAiOpen ? "workspace-ai-open" : ""}`}
                style={{ gridTemplateColumns: `minmax(0, 1fr) ${isAiOpen ? "350px" : "0px"}` }}
            >
                <header className="col-span-full flex h-12 min-w-0 items-center justify-between gap-3 border-b border-discordHairline bg-discordOled px-3 sm:px-5">
                    <div className="flex min-w-0 items-center gap-2 text-xs">
                        <button
                            type="button"
                            onClick={() => setIsMobileNavOpen(true)}
                            aria-label="Open channel navigation"
                            className="mr-1 rounded-md p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white min-[721px]:hidden"
                        >
                            <Menu className="h-4 w-4" />
                        </button>
                        {activeChannel?.type === "TEXT" ? (
                            <Hash className="h-4 w-4 shrink-0 text-slate-500" />
                        ) : (
                            <BookOpen className="h-4 w-4 shrink-0 text-indigo-300" />
                        )}
                        <span className="hidden shrink-0 text-slate-500 sm:inline">
                            {activeWorkspace?.name || "SyncSpace"}
                        </span>
                        <ChevronRight className="hidden h-3 w-3 shrink-0 text-slate-700 sm:block" />
                        <span className="hidden max-w-28 truncate text-slate-500 md:inline">
                            {activeChannel?.category || "Workspace"}
                        </span>
                        <ChevronRight className="hidden h-3 w-3 shrink-0 text-slate-700 md:block" />
                        <span className="min-w-0 truncate font-semibold text-slate-100">
                            {activeChannel?.name || (isChannelsLoading ? "Loading channels…" : "No channel selected")}
                        </span>
                        {activeChannel && activeChannel.type !== "TEXT" && (
                            <div className="ml-1 flex items-center rounded-md border border-discordHairline bg-white/[0.025] p-0.5">
                                <button
                                    type="button"
                                    title="Open note"
                                    onClick={() => setActiveStage("NOTE")}
                                    className={`rounded px-2 py-1 text-[10px] ${activeStage === "NOTE" ? "bg-white/[0.08] text-white" : "text-slate-500 hover:text-slate-300"}`}
                                >
                                    <BookOpen className="mr-1 inline h-3 w-3" />
                                    <span className="hidden sm:inline">Note</span>
                                </button>
                                <button
                                    type="button"
                                    title="Open channel chat"
                                    onClick={() => setActiveStage("CHAT")}
                                    className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] ${
                                        activeStage === "CHAT"
                                            ? "bg-white/[0.08] text-white"
                                            : (unreadByRoom[activeChannel.roomId] || 0) > 0
                                              ? "font-semibold text-indigo-200 hover:text-white"
                                              : "text-slate-500 hover:text-slate-300"
                                    }`}
                                >
                                    <MessageSquare className="inline h-3 w-3" />
                                    <span className="hidden sm:inline">Chat</span>
                                    {(unreadByRoom[activeChannel.roomId] || 0) > 0 && (
                                        <span className="rounded-full bg-discordBlurple px-1.5 py-0.5 text-[9px] font-bold leading-none text-white">
                                            {unreadByRoom[activeChannel.roomId] > 99
                                                ? "99+"
                                                : unreadByRoom[activeChannel.roomId]}
                                        </span>
                                    )}
                                </button>
                            </div>
                        )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                        <div
                            title={
                                isBackendLive === true
                                    ? "API Gateway connected"
                                    : isBackendLive === false
                                      ? "API Gateway unavailable"
                                      : "API Gateway status is unconfirmed"
                            }
                            className={`hidden items-center gap-1 rounded-full border px-2 py-1 font-mono text-[9px] sm:flex ${isBackendLive === true ? "border-discordBlurple/30 bg-discordBlurple/[0.08] text-discordText" : isBackendLive === false ? "border-discordRed/30 bg-discordRed/[0.08] text-discordText" : "border-discordHairline bg-white/[0.025] text-slate-400"}`}
                        >
                            <ServerIcon className="h-3 w-3" />
                            Gateway{" "}
                            {isBackendLive === true
                                ? "Live"
                                : isBackendLive === false
                                  ? isMockMode
                                      ? "Mock"
                                      : "Offline"
                                  : "Unknown"}
                        </div>
                        <div
                            title={`Chat transport: ${wsStatus.toLowerCase()}`}
                            className={`hidden items-center gap-1 rounded-full border px-2 py-1 font-mono text-[9px] lg:flex ${wsStatus === "CONNECTED" ? "border-discordBlurple/30 bg-discordBlurple/[0.08] text-discordText" : wsStatus === "ERROR" ? "border-discordRed/30 bg-discordRed/[0.08] text-discordText" : "border-discordYellow/30 bg-discordYellow/[0.08] text-discordText"}`}
                        >
                            {wsStatus === "CONNECTED" ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                            STOMP{" "}
                            {wsStatus === "CONNECTED"
                                ? "Live"
                                : wsStatus === "CONNECTING"
                                  ? "Reconnecting"
                                  : wsStatus === "ERROR"
                                    ? "Unavailable"
                                    : "Offline"}
                        </div>
                        {activeNote && activeChannel && activeChannel.type !== "TEXT" && (
                            <>
                                <div className="hidden items-center -space-x-2 lg:flex" aria-label="Note collaborators">
                                    {activeNote.collaborators.slice(0, 3).map(collaborator => {
                                        const isSelf =
                                            collaborator.userId === currentUser.id ||
                                            collaborator.userEmail.toLowerCase() === currentUser.email.toLowerCase();
                                        const collabProfile =
                                            userProfilesById[collaborator.userId] ||
                                            userProfilesByEmail[collaborator.userEmail.toLowerCase()];
                                        const collabAvatarSrc = isSelf
                                            ? currentUser.avatarUrl
                                            : collabProfile?.avatarUrl;
                                        const collabAvatarColor = isSelf
                                            ? currentUser.avatarColor
                                            : collabProfile?.avatarColor;
                                        const collabName = isSelf
                                            ? currentUser.displayName
                                            : collabProfile?.displayName || collaborator.displayName;
                                        return (
                                            <UserAvatar
                                                key={collaborator.userId}
                                                src={collabAvatarSrc}
                                                name={collabName}
                                                color={collabAvatarColor}
                                                alt={collabName}
                                                className="flex h-6 w-6 items-center justify-center overflow-hidden rounded-full border-2 border-discordOled text-[9px] font-semibold text-white"
                                            />
                                        );
                                    })}
                                </div>
                                <CustomDropdown
                                    value={noteRoleValue}
                                    options={roleOptions}
                                    onChange={value => setSimulatedRole(value === "ACTUAL" ? null : value)}
                                    ariaLabel="Role simulation"
                                    className="hidden sm:block"
                                />
                                {canManageNote && (
                                    <button
                                        type="button"
                                        onClick={() => setIsRoleModalOpen(true)}
                                        title="Share and manage permissions"
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-discordActive/60 bg-discordActive/30 px-2.5 py-1.5 text-[10px] font-semibold text-discordText transition hover:bg-discordActive/50"
                                    >
                                        <Share2 className="h-3.5 w-3.5" />
                                        <span className="hidden md:inline">Share</span>
                                    </button>
                                )}
                                {canManageNote && (
                                    <button
                                        type="button"
                                        onClick={() => void handleDeleteNote(activeNote.id)}
                                        title="Delete note"
                                        aria-label="Delete note"
                                        className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-400/10 hover:text-rose-300"
                                    >
                                        <Trash2 className="h-4 w-4" />
                                    </button>
                                )}
                            </>
                        )}
                        <button
                            type="button"
                            onClick={() => setIsAiOpen(open => !open)}
                            title="Toggle AI assistant (Ctrl/Cmd + I)"
                            aria-label={isAiOpen ? "Close AI assistant" : "Open AI assistant"}
                            className={`rounded-lg p-1.5 transition ${isAiOpen ? "bg-discordActive/45 text-discordText" : "text-slate-500 hover:bg-discordHover/20 hover:text-slate-200"}`}
                        >
                            {isAiOpen ? (
                                <PanelRightClose className="h-4 w-4" />
                            ) : (
                                <PanelRightOpen className="h-4 w-4" />
                            )}
                        </button>
                    </div>
                </header>

                <section className="min-h-0 min-w-0 overflow-hidden">
                    {isChatStage && activeChannel ? (
                        <TeamChatPanel
                            currentUser={currentUser}
                            channelId={chatRoomId}
                            channelName={activeChannel.name}
                            userProfilesById={userProfilesById}
                            onEnsureUsers={ensureUserProfiles}
                            onNotify={showToast}
                        />
                    ) : activeNote ? (
                        <NoteWorkspace
                            activeNote={activeNote}
                            currentUser={currentUser}
                            simulatedRole={simulatedRole}
                            userProfilesById={userProfilesById}
                            userProfilesByEmail={userProfilesByEmail}
                            onCreateNote={() => void handleCreateNote()}
                            onUpdateNote={handleUpdateNote}
                            isRoleModalOpen={isRoleModalOpen}
                            onRoleModalClose={() => setIsRoleModalOpen(false)}
                        />
                    ) : (
                        <div className="flex h-full items-center justify-center px-6 text-center">
                            <div>
                                <h2 className="text-sm font-semibold text-slate-200">
                                    {activeWorkspace
                                        ? "This workspace has no note to open"
                                        : "Create or join a workspace"}
                                </h2>
                                <p className="mt-2 max-w-sm text-xs leading-relaxed text-slate-500">
                                    {activeWorkspace
                                        ? "Choose a text channel or create a note channel to get started."
                                        : "Workspaces, channels, and invitations are stored on the SyncSpace backend."}
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setIsWorkspaceManagerOpen(true)}
                                    className="mt-4 rounded-lg bg-indigo-500 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
                                >
                                    {activeWorkspace ? "Workspace settings" : "Create or join"}
                                </button>
                            </div>
                        </div>
                    )}
                </section>

                <div
                    aria-hidden={!isAiOpen}
                    hidden={!isAiOpen}
                    className={`min-w-0 overflow-hidden transition-opacity duration-150 ${isAiOpen ? "opacity-100" : "pointer-events-none opacity-0"}`}
                >
                    <AiSidebar
                        user={currentUser}
                        activeNote={activeNote}
                        activeChannel={activeChannel}
                        onInsertResponse={handleInsertResponse}
                        onSendToChannel={handleSendToChannel}
                        onNotify={showToast}
                        onClose={() => setIsAiOpen(false)}
                    />
                </div>
            </main>

            {isMobileNavOpen && (
                <div className="fixed inset-0 z-[90] min-[721px]:hidden">
                    <button
                        type="button"
                        aria-label="Close channel navigation"
                        onClick={() => setIsMobileNavOpen(false)}
                        className="absolute inset-0 bg-black/65 backdrop-blur-sm"
                    />
                    <div className="absolute inset-y-0 left-0 flex shadow-2xl">
                        {activeWorkspace ? (
                            <>
                                <ServerRail
                                    servers={workspaces}
                                    activeServerId={activeWorkspace.id}
                                    unreadByWorkspace={unreadByWorkspace}
                                    onSelect={handleSelectWorkspace}
                                    onOpenWorkspaceManager={() => {
                                        setIsMobileNavOpen(false);
                                        setIsWorkspaceManagerOpen(true);
                                    }}
                                />
                                <ChannelSidebar
                                    server={activeWorkspace}
                                    channels={channels}
                                    activeChannelId={activeChannel?.id || ""}
                                    notes={notes}
                                    user={currentUser}
                                    onlineMembers={onlineMembers}
                                    isPresenceReady={presenceLoaded}
                                    isLoading={isNotesLoading || isChannelsLoading}
                                    unreadByRoom={unreadByRoom}
                                    notifications={chatNotifications}
                                    desktopPermission={desktopPermission}
                                    onRequestDesktopPermission={requestDesktopNotificationPermission}
                                    onSelectNotification={openChatFromNotification}
                                    onMarkAllNotificationsRead={() => {
                                        setUnreadByRoom({});
                                        setChatNotifications(current =>
                                            current.map(entry => ({ ...entry, read: true })),
                                        );
                                    }}
                                    onClearNotifications={() => {
                                        setUnreadByRoom({});
                                        setChatNotifications([]);
                                    }}
                                    onSelectChannel={selectChannel}
                                    onDeleteNoteChannel={channel => void handleDeleteNoteChannel(channel)}
                                    deletingChannelId={deletingChannelId}
                                    onCreateNote={() => {
                                        setIsMobileNavOpen(false);
                                        void handleCreateNote();
                                    }}
                                    onOpenProfile={() => {
                                        setIsMobileNavOpen(false);
                                        setIsProfileOpen(true);
                                    }}
                                    onLogout={() => void handleLogout()}
                                    onOpenWorkspaceManager={() => {
                                        setIsMobileNavOpen(false);
                                        setIsWorkspaceManagerOpen(true);
                                    }}
                                />
                            </>
                        ) : (
                            <>
                                <ServerRail
                                    servers={workspaces}
                                    activeServerId=""
                                    onSelect={handleSelectWorkspace}
                                    onOpenWorkspaceManager={() => setIsWorkspaceManagerOpen(true)}
                                />
                                <aside className="flex h-full w-[256px] flex-col border-r border-discordHairline bg-discordDark p-4">
                                    <p className="text-sm font-semibold text-slate-200">No workspace selected</p>
                                    <button
                                        type="button"
                                        onClick={() => setIsWorkspaceManagerOpen(true)}
                                        className="mt-4 rounded-lg bg-indigo-500 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
                                    >
                                        Create or join
                                    </button>
                                </aside>
                            </>
                        )}
                    </div>
                </div>
            )}

            {activeChatPopup && (
                <div
                    role="alert"
                    aria-live="polite"
                    className="fixed right-4 top-14 z-[125] flex w-80 max-w-[calc(100vw-2rem)] items-start gap-2.5 rounded-xl border border-discordBlurple/40 bg-discordDark/95 p-3 text-xs text-slate-100 shadow-2xl backdrop-blur-xl animate-fadeIn"
                >
                    <button
                        type="button"
                        onClick={() => openChatFromNotification(activeChatPopup)}
                        className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                    >
                        <UserAvatar
                            src={
                                activeChatPopup.senderId && userProfilesById[activeChatPopup.senderId] !== undefined
                                    ? userProfilesById[activeChatPopup.senderId].avatarUrl
                                    : activeChatPopup.senderAvatarUrl
                            }
                            name={activeChatPopup.senderName}
                            color={
                                (activeChatPopup.senderId
                                    ? userProfilesById[activeChatPopup.senderId]?.avatarColor
                                    : undefined) ||
                                activeChatPopup.senderAvatarColor ||
                                "#5865F2"
                            }
                            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-bold text-white shadow"
                        />
                        <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                                <span className="truncate font-bold text-white">{activeChatPopup.senderName}</span>
                                <span className="truncate text-[10px] font-medium text-indigo-300">
                                    in #{activeChatPopup.channelName}
                                </span>
                            </span>
                            <span className="mt-0.5 line-clamp-2 block break-words text-[11px] text-slate-300">
                                {activeChatPopup.content}
                            </span>
                            <span className="mt-1 block text-[10px] font-medium text-indigo-400">
                                Click to open chat
                            </span>
                        </span>
                    </button>
                    <button
                        type="button"
                        aria-label="Dismiss chat notification"
                        onClick={() => setActiveChatPopup(null)}
                        className="shrink-0 rounded p-1 text-slate-500 transition hover:bg-white/10 hover:text-slate-200"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            )}

            {toastMessage && (
                <div
                    role="status"
                    aria-live="polite"
                    className="fixed bottom-5 left-1/2 z-[120] -translate-x-1/2 rounded-xl border border-discordHairline bg-discordMid/95 px-4 py-2.5 text-xs text-slate-100 shadow-2xl backdrop-blur-xl"
                >
                    {toastMessage}
                </div>
            )}
            {isWorkspaceManagerOpen && (
                <WorkspaceManagerNotice
                    onClose={() => setIsWorkspaceManagerOpen(false)}
                    workspaces={workspaces}
                    activeWorkspace={activeWorkspace}
                    initialInviteCode={initialInviteCode}
                    onSelectWorkspace={handleSelectWorkspace}
                    onCreateWorkspace={handleCreateWorkspace}
                    onJoinWorkspace={handleJoinWorkspace}
                    onCreateInvite={() => {
                        if (!activeWorkspace) throw new Error("Select a workspace first.");
                        return workspacesApi.createInvite(activeWorkspace.id);
                    }}
                    onRevokeInvite={() => {
                        if (!activeWorkspace) throw new Error("Select a workspace first.");
                        return workspacesApi.revokeInvite(activeWorkspace.id);
                    }}
                    onCreateTextChannel={handleCreateTextChannel}
                />
            )}
            <ProfileModal
                user={currentUser}
                isOpen={isProfileOpen}
                onClose={() => setIsProfileOpen(false)}
                onSave={handleUpdateProfile}
            />
        </div>
    );
};

export default App;
