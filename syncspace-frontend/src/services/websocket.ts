import { Client, IMessage } from '@stomp/stompjs';
import SockJS from 'sockjs-client';
import { ChatMessage } from '../types';

const WS_URL = import.meta.env.VITE_WS_URL || `${window.location.origin}/ws`;

export type MessageCallback = (message: ChatMessage) => void;
export type ConnectionStatus = 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';

class WebSocketService {
  private client: Client | null = null;
  private messageCallbacks: Map<string, Set<MessageCallback>> = new Map();
  private roomSubscriptions: Map<string, () => void> = new Map();
  private statusListeners: Set<(status: ConnectionStatus) => void> = new Set();
  private status: ConnectionStatus = 'DISCONNECTED';

  private setStatus(newStatus: ConnectionStatus) {
    this.status = newStatus;
    this.statusListeners.forEach((listener) => listener(newStatus));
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
    this.setStatus('CONNECTING');

    try {
      this.client = new Client({
        // SockJS factory for Spring WebSocket compatibility
        webSocketFactory: () => new SockJS(WS_URL),
        reconnectDelay: 5000,
        heartbeatIncoming: 4000,
        heartbeatOutgoing: 4000,
        debug: (str) => {
          // Keep internal logs quiet in production, but available for debugging
          if (import.meta.env.DEV && false) {
            console.log('[STOMP]:', str);
          }
        },
      });

      this.client.onConnect = () => {
        this.setStatus('CONNECTED');
        this.roomSubscriptions.clear();
        this.messageCallbacks.forEach((callbacks, room) => {
          if (callbacks.size > 0) this.subscribeToRoom(room);
        });
      };

      this.client.onStompError = (frame) => {
        console.warn('[STOMP Error]', frame.headers['message']);
        this.setStatus('ERROR');
      };

      this.client.onWebSocketClose = () => {
        this.setStatus(this.client?.active ? 'CONNECTING' : 'DISCONNECTED');
      };

      this.client.onWebSocketError = () => {
        this.setStatus('ERROR');
      };

      this.client.activate();
    } catch (err) {
      console.error('Failed to initialize STOMP client:', err);
      this.setStatus('ERROR');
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

  private subscribeToRoom(room: string) {
    if (!this.client || !this.client.connected || this.roomSubscriptions.has(room)) return;

    const subscription = this.client.subscribe(`/topic/messages/${room}`, (stompMessage: IMessage) => {
      try {
        const payload = JSON.parse(stompMessage.body) as Partial<ChatMessage> & { noteId?: string };
        const senderId = payload.senderId || 'unknown';
        const isBot = payload.isBot ?? senderId.toLowerCase().includes('bot');
        this.dispatchMessage(room, {
          id: payload.id || `msg-${Date.now()}`,
          room: payload.room || payload.noteId || room,
          senderId,
          senderName: payload.senderName || (isBot ? 'SyncBot AI' : senderId),
          senderRole: payload.senderRole || 'VIEWER',
          senderAvatarColor: payload.senderAvatarColor || '#5865F2',
          content: payload.content || '',
          timestamp: payload.timestamp || new Date().toISOString(),
          isBot,
          botBadge: payload.botBadge || (isBot ? 'BOT' : undefined),
        });
      } catch (e) {
        console.error('Failed to parse incoming STOMP message:', e);
      }
    });
    this.roomSubscriptions.set(room, () => subscription.unsubscribe());
  }

  private dispatchMessage(room: string, message: ChatMessage) {
    const callbacks = this.messageCallbacks.get(room);
    if (callbacks) {
      callbacks.forEach((cb) => cb(message));
    }
  }

  public sendMessage(room: string, message: Omit<ChatMessage, 'id' | 'timestamp'>): boolean {
    if (!this.client?.connected) return false;

    const fullMessage: ChatMessage = {
      ...message,
      id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
    };

    this.client.publish({
      destination: `/app/send/${room}`,
      body: JSON.stringify(fullMessage),
    });

    return true;
  }

  public disconnect() {
    if (this.client) {
      this.roomSubscriptions.forEach((unsubscribe) => unsubscribe());
      this.roomSubscriptions.clear();
      this.messageCallbacks.clear();
      void this.client.deactivate();
      this.client = null;
    }
    this.setStatus('DISCONNECTED');
  }
}

export const webSocketService = new WebSocketService();
