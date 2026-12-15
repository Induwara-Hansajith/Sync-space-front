import { Client, IMessage } from "@stomp/stompjs";
import SockJS from "sockjs-client";
import { ChatMessage, OnlineMember, TypingEvent } from "../types";

const WS_URL = import.meta.env.VITE_WS_URL || `${window.location.origin}/ws`;

export type MessageCallback = (message: ChatMessage) => void;
export type TypingCallback = (event: TypingEvent) => void;
export type PresenceCallback = (members: OnlineMember[]) => void;
export type ConnectionStatus = "CONNECTING" | "CONNECTED" | "DISCONNECTED" | "ERROR";

class WebSocketService {
    private client: Client | null = null;
    private workspaceId: string | null = null;
    private messageCallbacks: Map<string, Set<MessageCallback>> = new Map();
    private typingCallbacks: Map<string, Set<TypingCallback>> = new Map();
    private presenceCallbacks: Map<string, Set<PresenceCallback>> = new Map();
    private roomSubscriptions: Map<string, () => void> = new Map();
    private typingSubscriptions: Map<string, () => void> = new Map();
    private presenceSubscriptions: Map<string, () => void> = new Map();
    private statusListeners: Set<(status: ConnectionStatus) => void> = new Set();
    private status: ConnectionStatus = "DISCONNECTED";

    private setStatus(newStatus: ConnectionStatus) {
        this.status = newStatus;
        this.statusListeners.forEach(listener => listener(newStatus));
    }

    public getStatus(): ConnectionStatus {
        return this.status;
    }

    public onStatusChange(callback: (status: ConnectionStatus) => void) {
        this.statusListeners.add(callback);
        callback(this.status);
        return () => {
            this.statusListeners.delete(callback);
        };
    }

    private initClient() {
        this.setStatus("CONNECTING");

    try {
      this.client = new Client({
        // SockJS factory for Spring WebSocket compatibility
        webSocketFactory: () => new SockJS(WS_URL),
        reconnectDelay: 5000,
        heartbeatIncoming: 4000,
        heartbeatOutgoing: 4000,
        splitLargeFrames: true,
        debug: (str) => {
          // Keep internal logs quiet in production, but available for debugging
          if (import.meta.env.DEV && false) {
            console.log('[STOMP]:', str);
          }
        },
      });

            this.client.onConnect = () => {
                this.setStatus("CONNECTED");
                this.roomSubscriptions.clear();
                this.typingSubscriptions.clear();
                this.presenceSubscriptions.clear();
                this.messageCallbacks.forEach((callbacks, room) => {
                    if (callbacks.size > 0) this.subscribeToRoom(room);
                });
                this.typingCallbacks.forEach((callbacks, room) => {
                    if (callbacks.size > 0) this.subscribeToTyping(room);
                });
                if (this.workspaceId) this.subscribeToPresence(this.workspaceId);
            };

            this.client.onStompError = frame => {
                console.warn("[STOMP Error]", frame.headers["message"]);
                this.setStatus("ERROR");
            };

            this.client.onWebSocketClose = () => {
                this.setStatus(this.client?.active ? "CONNECTING" : "DISCONNECTED");
            };

            this.client.onWebSocketError = () => {
                this.setStatus("ERROR");
            };

            this.client.activate();
        } catch (err) {
            console.error("Failed to initialize STOMP client:", err);
            this.setStatus("ERROR");
        }
    }

    public subscribe(room: string, callback: MessageCallback): () => void {
        if (!this.messageCallbacks.has(room)) {
            this.messageCallbacks.set(room, new Set());
        }
        this.messageCallbacks.get(room)!.add(callback);

        if (!this.client) this.initClient();
        if (this.client && this.client.connected) {
            this.subscribeToRoom(room);
        }

        return () => {
            const callbacks = this.messageCallbacks.get(room);
            if (callbacks) {
                callbacks.delete(callback);
                if (callbacks.size === 0) {
                    this.roomSubscriptions.get(room)?.();
                    this.roomSubscriptions.delete(room);
                    this.messageCallbacks.delete(room);
                }
            }
        };
    }

    public subscribeTyping(room: string, callback: TypingCallback): () => void {
        if (!this.typingCallbacks.has(room)) this.typingCallbacks.set(room, new Set());
        this.typingCallbacks.get(room)!.add(callback);

        if (!this.client) this.initClient();
        if (this.client && this.client.connected) this.subscribeToTyping(room);

        return () => {
            const callbacks = this.typingCallbacks.get(room);
            if (!callbacks) return;
            callbacks.delete(callback);
            if (callbacks.size === 0) {
                this.typingSubscriptions.get(room)?.();
                this.typingSubscriptions.delete(room);
                this.typingCallbacks.delete(room);
            }
        };
    }

    public subscribePresence(workspaceId: string, callback: PresenceCallback): () => void {
        if (!this.presenceCallbacks.has(workspaceId)) this.presenceCallbacks.set(workspaceId, new Set());
        this.presenceCallbacks.get(workspaceId)!.add(callback);
        this.activateForWorkspace(workspaceId);
        if (this.client && this.client.connected) this.subscribeToPresence(workspaceId);

        return () => {
            const callbacks = this.presenceCallbacks.get(workspaceId);
            if (!callbacks) return;
            callbacks.delete(callback);
            if (callbacks.size === 0) {
                this.presenceSubscriptions.get(workspaceId)?.();
                this.presenceSubscriptions.delete(workspaceId);
                this.presenceCallbacks.delete(workspaceId);
                if (this.workspaceId === workspaceId && this.client?.connected) {
                    this.client.publish({
                        destination: `/app/presence/${workspaceId}/leave`,
                        body: "{}",
                    });
                }
            }
        };
    }

    public sendTyping(room: string, typing: boolean): boolean {
        if (!this.client?.connected) return false;
        this.client.publish({
            destination: `/app/typing/${room}`,
            body: JSON.stringify({ typing }),
        });
        return true;
    }

    private subscribeToRoom(room: string) {
        if (!this.client || !this.client.connected || this.roomSubscriptions.has(room)) return;

        const subscription = this.client.subscribe(`/topic/messages/${room}`, (stompMessage: IMessage) => {
            try {
                const payload = JSON.parse(stompMessage.body) as Partial<ChatMessage> & { noteId?: string };
                const senderId = payload.senderId || "unknown";
                const isBot = payload.isBot ?? senderId.toLowerCase().includes("bot");
                this.dispatchMessage(room, {
                    id: payload.id || `msg-${Date.now()}`,
                    room: payload.room || payload.noteId || room,
                    senderId,
                    senderName: payload.senderName || (isBot ? "SyncBot AI" : senderId),
                    senderRole: payload.senderRole || "VIEWER",
                    senderAvatarColor: payload.senderAvatarColor || "#5865F2",
                    senderAvatarUrl: payload.senderAvatarUrl || undefined,
                    content: payload.content || "",
                    timestamp: payload.timestamp || new Date().toISOString(),
                    isBot,
                    botBadge: payload.botBadge || (isBot ? "BOT" : undefined),
                });
            } catch (e) {
                console.error("Failed to parse incoming STOMP message:", e);
            }
        });
        this.roomSubscriptions.set(room, () => subscription.unsubscribe());
    }

    private subscribeToTyping(room: string) {
        if (!this.client || !this.client.connected || this.typingSubscriptions.has(room)) return;

        const subscription = this.client.subscribe(`/topic/typing/${room}`, (stompMessage: IMessage) => {
            try {
                const event = JSON.parse(stompMessage.body) as TypingEvent;
                if (typeof event.userId !== "string" || typeof event.displayName !== "string") return;
                this.typingCallbacks.get(room)?.forEach(callback => callback(event));
            } catch (error) {
                console.error("Failed to parse incoming STOMP typing event:", error);
            }
        });
        this.typingSubscriptions.set(room, () => subscription.unsubscribe());
    }

    private subscribeToPresence(workspaceId: string) {
        if (!this.client || !this.client.connected || this.presenceSubscriptions.has(workspaceId)) return;

        const subscription = this.client.subscribe(`/topic/presence/${workspaceId}`, (stompMessage: IMessage) => {
            try {
                const members = JSON.parse(stompMessage.body) as OnlineMember[];
                if (!Array.isArray(members)) return;
                this.presenceCallbacks.get(workspaceId)?.forEach(callback => callback(members));
            } catch (error) {
                console.error("Failed to parse incoming STOMP presence event:", error);
            }
        });
        this.presenceSubscriptions.set(workspaceId, () => subscription.unsubscribe());
        this.client.publish({
            destination: `/app/presence/${workspaceId}/join`,
            body: "{}",
        });
    }

    private activateForWorkspace(workspaceId: string) {
        this.workspaceId = workspaceId;
        if (!this.client) {
            this.initClient();
        }
    }

    private dispatchMessage(room: string, message: ChatMessage) {
        const callbacks = this.messageCallbacks.get(room);
        if (callbacks) {
            callbacks.forEach(cb => cb(message));
        }
    }

    public sendMessage(room: string, message: Omit<ChatMessage, "id" | "timestamp" | "senderAvatarUrl">): boolean {
        if (!this.client?.connected) return false;

        const payload = {
            id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            room: message.room,
            senderId: message.senderId,
            senderName: message.senderName,
            senderRole: message.senderRole,
            senderAvatarColor: message.senderAvatarColor,
            content: message.content,
            timestamp: new Date().toISOString(),
        };

        this.client.publish({
            destination: `/app/send/${room}`,
            body: JSON.stringify(payload),
        });

        return true;
    }

    public refreshIdentity() {
        const oldClient = this.client;
        if (!oldClient) return;
        this.client = null;
        this.roomSubscriptions.clear();
        this.typingSubscriptions.clear();
        this.presenceSubscriptions.clear();
        this.setStatus("CONNECTING");
        void oldClient
            .deactivate()
            .catch((error: unknown) => {
                console.error("Failed to refresh STOMP session identity:", error);
            })
            .finally(() => {
                if (!this.client) this.initClient();
            });
    }

    public disconnect() {
        const client = this.client;
        this.client = null;
        this.roomSubscriptions.forEach(unsubscribe => unsubscribe());
        this.typingSubscriptions.forEach(unsubscribe => unsubscribe());
        this.presenceSubscriptions.forEach(unsubscribe => unsubscribe());
        this.roomSubscriptions.clear();
        this.typingSubscriptions.clear();
        this.presenceSubscriptions.clear();
        this.messageCallbacks.clear();
        this.typingCallbacks.clear();
        this.presenceCallbacks.clear();
        if (client) void client.deactivate();
        this.workspaceId = null;
        this.setStatus("DISCONNECTED");
    }
  }

  private dispatchMessage(room: string, message: ChatMessage) {
    const callbacks = this.messageCallbacks.get(room);
    if (callbacks) {
      callbacks.forEach((cb) => cb(message));
    }
  }

  public sendMessage(room: string, message: Omit<ChatMessage, 'id' | 'timestamp'>): boolean {
    if (!this.client?.connected) return false;

    const outboundPayload = {
      room: message.room || room,
      senderId: message.senderId,
      senderName: message.senderName,
      senderRole: message.senderRole,
      senderAvatarColor: message.senderAvatarColor,
      content: message.content,
    };

    this.client.publish({
      destination: `/app/send/${room}`,
      body: JSON.stringify(outboundPayload),
    });

    return true;
  }

  public refreshIdentity() {
    const oldClient = this.client;
    if (!oldClient) return;
    this.client = null;
    this.roomSubscriptions.clear();
    this.typingSubscriptions.clear();
    this.presenceSubscriptions.clear();
    this.setStatus('CONNECTING');
    void oldClient.deactivate().catch((error: unknown) => {
      console.error('Failed to refresh STOMP session identity:', error);
    }).finally(() => {
      if (!this.client) this.initClient();
    });
  }

  public disconnect() {
    const client = this.client;
    this.client = null;
    this.roomSubscriptions.forEach((unsubscribe) => unsubscribe());
    this.typingSubscriptions.forEach((unsubscribe) => unsubscribe());
    this.presenceSubscriptions.forEach((unsubscribe) => unsubscribe());
    this.roomSubscriptions.clear();
    this.typingSubscriptions.clear();
    this.presenceSubscriptions.clear();
    this.messageCallbacks.clear();
    this.typingCallbacks.clear();
    this.presenceCallbacks.clear();
    if (client) void client.deactivate();
    this.workspaceId = null;
    this.setStatus('DISCONNECTED');
  }
}

export const webSocketService = new WebSocketService();
