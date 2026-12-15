import axios from 'axios';
import {
  Note,
  ContentBlock,
  Comment,
  NoteCollaborator,
  ChatMessage,
  User,
  PublicUserProfile,
  Server,
  Channel,
  WorkspaceInvite,
} from '../types';

const GATEWAY_URL = import.meta.env.VITE_API_GATEWAY_URL || '';
const MOCK_MODE = import.meta.env.VITE_ENABLE_MOCK_MODE === 'true';

export const resolveMediaUrl = (url?: string | null): string | undefined => {
  if (!url || !url.trim()) return undefined;
  const trimmed = url.trim();
  if (trimmed.startsWith('/api/') && GATEWAY_URL) {
    return `${GATEWAY_URL.replace(/\/$/, '')}${trimmed}`;
  }
  return trimmed;
};

export const apiClient = axios.create({
  baseURL: GATEWAY_URL,
  timeout: 15000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Event bus for backend connection status changes
type ConnectionStatusListener = (isLive: boolean | null) => void;
const connectionListeners: ConnectionStatusListener[] = [];
let isBackendLive: boolean | null = null;

export const onBackendStatusChange = (listener: ConnectionStatusListener) => {
  connectionListeners.push(listener);
  listener(isBackendLive);
  return () => {
    const idx = connectionListeners.indexOf(listener);
    if (idx !== -1) connectionListeners.splice(idx, 1);
  };
};

const setBackendStatus = (live: boolean | null) => {
  if (isBackendLive !== live) {
    isBackendLive = live;
    connectionListeners.forEach((fn) => fn(live));
  }
};

const setBackendStatusFromError = (error: unknown) => {
  setBackendStatus(axios.isAxiosError(error) && error.response === undefined ? null : true);
};

const isNote = (value: unknown): value is Note => {
  if (!value || typeof value !== 'object') return false;

  const note = value as Record<string, unknown>;
  return typeof note.id === 'string'
    && typeof note.title === 'string'
    && typeof note.category === 'string'
    && typeof note.createdBy === 'string'
    && typeof note.createdAt === 'string'
    && typeof note.updatedAt === 'string'
    && Array.isArray(note.blocks)
    && Array.isArray(note.comments)
    && Array.isArray(note.collaborators);
};

export const authApi = {
  async register(email: string, password: string, displayName: string): Promise<{ message: string }> {
    const response = await apiClient.post<{ message: string }>('/api/auth/register', {
      email,
      password,
      displayName,
    });
    return response.data;
  },

  async verifyRegistration(email: string, code: string): Promise<{ message: string }> {
    const response = await apiClient.post<{ message: string }>('/api/auth/verify-registration', { email, code });
    return response.data;
  },

  async login(email: string, password: string): Promise<{ message: string }> {
    const response = await apiClient.post<{ message: string }>('/api/auth/login', { email, password });
    return response.data;
  },

  async verifyLogin(email: string, code: string): Promise<User> {
    const response = await apiClient.post<User>('/api/auth/verify-login', { email, code });
    return response.data;
  },

  async me(): Promise<User> {
    const response = await apiClient.get<User>('/api/auth/me');
    return response.data;
  },

  async updateProfile(user: User): Promise<User> {
    const response = await apiClient.put<User>('/api/auth/profile', {
      displayName: user.displayName,
      status: user.status,
      avatarColor: user.avatarColor,
      avatarUrl: user.avatarUrl || '',
      bannerUrl: user.bannerUrl || '',
      bio: user.bio || '',
    });
    return response.data;
  },

  async logout(): Promise<void> {
    await apiClient.post('/api/auth/logout');
  },

  async lookupUsers(input: { userIds?: string[]; emails?: string[] }): Promise<PublicUserProfile[]> {
    const userIds = [...new Set((input.userIds || []).map((id) => id.trim()).filter(Boolean))];
    const emails = [...new Set((input.emails || []).map((email) => email.trim().toLowerCase()).filter(Boolean))];
    if (userIds.length === 0 && emails.length === 0) return [];
    const response = await apiClient.post<PublicUserProfile[]>('/api/auth/users/lookup', {
      userIds,
      emails,
    });
    return response.data.map((profile) => ({
      ...profile,
      avatarUrl: resolveMediaUrl(profile.avatarUrl) ?? null,
    }));
  },
};

// ==========================================
// SEED MOCK DATA (PERSISTED IN LOCALSTORAGE)
// ==========================================
const NOTES_STORAGE_KEY = 'syncspace_notes_v3';
const CHAT_STORAGE_KEY = 'syncspace_chat_v3';

const SEED_NOTES: Note[] = [
  {
    id: 'note-1',
    title: 'Microservices Architecture & Gateway Specs',
    category: 'Architecture',
    coverImage: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=1400&q=80',
    createdBy: 'Malithu',
    createdAt: new Date(Date.now() - 3600000 * 24).toISOString(),
    updatedAt: new Date(Date.now() - 1800000).toISOString(),
    collaborators: [
      { userId: 'u-1', userEmail: 'malithu@syncspace.dev', displayName: 'Malithu', role: 'ADMIN' },
      { userId: 'u-2', userEmail: 'pulitha@syncspace.dev', displayName: 'Pulitha', role: 'EDITOR' },
      { userId: 'u-3', userEmail: 'hansajith@syncspace.dev', displayName: 'Hansajith', role: 'COMMENTER' },
      { userId: 'u-4', userEmail: 'savinu@syncspace.dev', displayName: 'Savinu', role: 'VIEWER' },
    ],
    blocks: [
      {
        id: 'b-1',
        type: 'HEADING',
        content: 'Sync-Space Platform Architecture Overview',
        metadata: { level: 1 },
      },
      {
        id: 'b-2',
        type: 'PARAGRAPH',
        content: 'Sync-Space is built around an event-driven reactive microservices fabric orchestrated via Spring Cloud Gateway, with decentralized WebSockets and AI services.',
      },
      {
        id: 'b-3',
        type: 'HEADING',
        content: 'Sprint Deliverables & Milestones',
        metadata: { level: 2 },
      },
      {
        id: 'b-4',
        type: 'CHECKLIST',
        content: 'Configure Spring Cloud API Gateway routes (/api/notes, /api/chat, /api/ai)',
        metadata: { checked: true },
      },
      {
        id: 'b-5',
        type: 'CHECKLIST',
        content: 'Implement STOMP over SockJS broker in chat-service for room channels',
        metadata: { checked: true },
      },
      {
        id: 'b-6',
        type: 'CHECKLIST',
        content: 'Integrate Redis pub/sub cluster for horizontal chat scaling',
        metadata: { checked: false },
      },
      {
        id: 'b-7',
        type: 'CODE',
        content: `@Configuration\npublic class GatewayConfig {\n    @Bean\n    public RouteLocator customRouteLocator(RouteLocatorBuilder builder) {\n        return builder.routes()\n            .route("notes-service", r -> r.path("/api/notes/**")\n                .uri("lb://NOTES-SERVICE"))\n            .route("chat-service", r -> r.path("/api/chat/**", "/ws-chat/**")\n                .uri("lb://CHAT-SERVICE"))\n            .route("ai-service", r -> r.path("/api/ai/**")\n                .uri("lb://AI-SERVICE"))\n            .build();\n    }\n}`,
        metadata: { language: 'java' },
      },
      {
        id: 'b-8',
        type: 'IMAGE',
        content: 'Architecture Topology',
        metadata: {
          url: 'https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=1200&q=80',
          caption: 'Figure 1: Sync-Space Gateway Routing & Microservices Mesh',
        },
      },
      {
        id: 'b-9',
        type: 'PARAGRAPH',
        content: 'Review the attached specification draft before deploying to the Kubernetes staging cluster. All services must register with Eureka discovery.',
      },
      {
        id: 'b-10',
        type: 'DOCUMENT',
        content: 'Specification Document',
        metadata: {
          fileName: 'syncspace-architecture-v2.1.pdf',
          fileSize: '3.4 MB',
          fileType: 'application/pdf',
          downloadUrl: '#download-pdf',
        },
      },
      {
        id: 'b-11',
        type: 'PARAGRAPH',
        content: 'Security requirements: Ensure all incoming JWT tokens are validated at the Gateway boundary before routing.',
      },
    ],
    comments: [
      {
        id: 'c-1',
        noteId: 'note-1',
        authorId: 'u-2',
        authorName: 'Pulitha',
        authorAvatarColor: '#5865F2',
        content: 'Verified the Gateway CORS filters for localhost:3000. Ready for WebSocket testing!',
        createdAt: new Date(Date.now() - 7200000).toISOString(),
      },
      {
        id: 'c-2',
        noteId: 'note-1',
        authorId: 'u-3',
        authorName: 'Hansajith',
        authorAvatarColor: '#57F287',
        content: 'Looks solid! Please check if we need rate limiting on the /api/ai endpoints.',
        createdAt: new Date(Date.now() - 3600000).toISOString(),
      },
    ],
  },
  {
    id: 'note-2',
    title: 'Discord Dark UI & Theme Design System',
    category: 'Frontend',
    createdBy: 'Pulitha',
    createdAt: new Date(Date.now() - 3600000 * 12).toISOString(),
    updatedAt: new Date(Date.now() - 900000).toISOString(),
    collaborators: [
      { userId: 'u-1', userEmail: 'malithu@syncspace.dev', displayName: 'Malithu', role: 'ADMIN' },
      { userId: 'u-2', userEmail: 'pulitha@syncspace.dev', displayName: 'Pulitha', role: 'EDITOR' },
    ],
    blocks: [
      {
        id: 'nb-1',
        type: 'HEADING',
        content: 'Discord-Inspired Dark Color Palette Guidelines',
        metadata: { level: 1 },
      },
      {
        id: 'nb-2',
        type: 'PARAGRAPH',
        content: 'Our UI uses authentic Discord dark tokens for a comfortable, developer-focused collaboration environment with clear visual hierarchy.',
      },
      {
        id: 'nb-3',
        type: 'CODE',
        content: `// tailwind.config.js theme extension\ncolors: {\n  discordDark: '#202225',\n  discordMid: '#2f3136',\n  discordLight: '#36393f',\n  discordHover: '#40444b',\n  discordBlurple: '#5865F2',\n  discordGreen: '#57F287',\n}`,
        metadata: { language: 'typescript' },
      },
      {
        id: 'nb-4',
        type: 'CHECKLIST',
        content: 'Enforce 3-column layout: 20% AI Sidebar, 50% Note Workspace, 30% Team Chat',
        metadata: { checked: true },
      },
      {
        id: 'nb-5',
        type: 'CHECKLIST',
        content: 'Automatic empty paragraph appending when media (Image/Document) is inserted',
        metadata: { checked: true },
      },
      {
        id: 'nb-6',
        type: 'DOCUMENT',
        content: 'Brand Guidelines',
        metadata: {
          fileName: 'syncspace-ui-tokens-v1.json',
          fileSize: '48 KB',
          fileType: 'application/json',
          downloadUrl: '#download-json',
        },
      },
      {
        id: 'nb-7',
        type: 'PARAGRAPH',
        content: 'All modals and dropdowns should feature Discord-styled rounded corners and backdrop blurs.',
      },
    ],
    comments: [],
  },
];

const SEED_CHAT_MESSAGES: ChatMessage[] = [
  {
    id: 'm-1',
    room: 'general-chat',
    senderId: 'u-1',
    senderName: 'Malithu',
    senderRole: 'ADMIN',
    senderAvatarColor: '#5865F2',
    content: 'Welcome to the #general-chat channel! The microservices backend is running.',
    timestamp: new Date(Date.now() - 15000000).toISOString(),
  },
  {
    id: 'm-2',
    room: 'general-chat',
    senderId: 'u-2',
    senderName: 'Pulitha',
    senderRole: 'EDITOR',
    senderAvatarColor: '#57F287',
    content: 'Loving the inline block editor! Testing image and document insertion now.',
    timestamp: new Date(Date.now() - 9000000).toISOString(),
  },
  {
    id: 'm-3',
    room: 'general-chat',
    senderId: 'bot-1',
    senderName: 'SyncBot AI',
    senderRole: 'ADMIN',
    senderAvatarColor: '#5865F2',
    content: 'Hello team! Mention @ai in any chat message to get instant answers or summaries directly in the room.',
    timestamp: new Date(Date.now() - 6000000).toISOString(),
    isBot: true,
    botBadge: 'BOT',
  },
];

// Helper to get notes from storage
const getStoredNotes = (): Note[] => {
  try {
    const raw = localStorage.getItem(NOTES_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(SEED_NOTES));
      return SEED_NOTES;
    }
    return JSON.parse(raw);
  } catch (err) {
    console.warn('Error reading notes from localStorage:', err);
    return SEED_NOTES;
  }
};

const saveStoredNotes = (notes: Note[]) => {
  try {
    localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
  } catch (err) {
    console.warn('Error saving notes to localStorage:', err);
  }
};

const getStoredChat = (room: string): ChatMessage[] => {
  try {
    const raw = localStorage.getItem(`${CHAT_STORAGE_KEY}_${room}`);
    if (!raw) {
      localStorage.setItem(`${CHAT_STORAGE_KEY}_${room}`, JSON.stringify(SEED_CHAT_MESSAGES));
      return SEED_CHAT_MESSAGES;
    }
    return JSON.parse(raw);
  } catch {
    return SEED_CHAT_MESSAGES;
  }
};

// ==========================================
// NOTES API
// ==========================================
export const notesApi = {
  async getNotes(): Promise<Note[]> {
    try {
      const res = await apiClient.get<unknown>('/api/notes');
      if (!Array.isArray(res.data) || !res.data.every(isNote)) {
        throw new Error('API returned notes in an unsupported format');
      }
      setBackendStatus(true);
      return res.data;
    } catch (err) {
      setBackendStatusFromError(err);
      if (!MOCK_MODE) throw err;
      return getStoredNotes();
    }
  },

  async getNoteById(id: string): Promise<Note> {
    try {
      const res = await apiClient.get<Note>(`/api/notes/${id}`);
      setBackendStatus(true);
      return res.data;
    } catch (err) {
      setBackendStatusFromError(err);
      if (!MOCK_MODE) throw err;
      const notes = getStoredNotes();
      const found = notes.find((n) => n.id === id);
      if (!found) throw new Error(`Note ${id} not found`);
      return found;
    }
  },

  async getNoteVersion(id: string): Promise<string> {
    try {
      const res = await apiClient.get<{ updatedAt: string }>(`/api/notes/${id}/version`);
      setBackendStatus(true);
      return res.data.updatedAt;
    } catch (err) {
      setBackendStatusFromError(err);
      if (!MOCK_MODE) throw err;
      const note = getStoredNotes().find((storedNote) => storedNote.id === id);
      if (!note) throw new Error(`Note ${id} not found`);
      return note.updatedAt;
    }
  },

  async createNote(noteData: Partial<Note>): Promise<Note> {
    const newNote: Note = {
      id: `note-${Date.now()}`,
      title: noteData.title || 'Untitled Note',
      category: noteData.category || 'General',
      createdBy: noteData.createdBy || 'Current User',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      collaborators: noteData.collaborators || [],
      comments: [],
      blocks: noteData.blocks || [
        {
          id: `b-${Date.now()}`,
          type: 'PARAGRAPH',
          content: 'Start typing here or use the toolbar to add content blocks...',
        },
      ],
    };

    try {
      const res = await apiClient.post<Note>('/api/notes', newNote);
      setBackendStatus(true);
      return res.data;
    } catch (err) {
      setBackendStatusFromError(err);
      if (!MOCK_MODE) throw err;
      const notes = getStoredNotes();
      const updated = [newNote, ...notes];
      saveStoredNotes(updated);
      return newNote;
    }
  },

  async updateNote(id: string, noteData: Partial<Note>): Promise<Note> {
    try {
      const res = await apiClient.put<Note>(`/api/notes/${id}`, noteData);
      setBackendStatus(true);
      return res.data;
    } catch (err) {
      setBackendStatusFromError(err);
      if (!MOCK_MODE) throw err;
      const notes = getStoredNotes();
      const idx = notes.findIndex((n) => n.id === id);
      if (idx === -1) throw new Error(`Note ${id} not found`);

      const updatedNote: Note = {
        ...notes[idx],
        ...noteData,
        updatedAt: new Date().toISOString(),
      };
      notes[idx] = updatedNote;
      saveStoredNotes(notes);
      return updatedNote;
    }
  },

  async deleteNote(id: string): Promise<{ success: boolean }> {
    try {
      await apiClient.delete(`/api/notes/${id}`);
      setBackendStatus(true);
      return { success: true };
    } catch (err) {
      setBackendStatusFromError(err);
      if (!MOCK_MODE) throw err;
      const notes = getStoredNotes();
      const filtered = notes.filter((n) => n.id !== id);
      saveStoredNotes(filtered);
      return { success: true };
    }
  },

  async updateCollaborators(noteId: string, collaborators: NoteCollaborator[]): Promise<NoteCollaborator[]> {
    try {
      const res = await apiClient.put<NoteCollaborator[]>(`/api/notes/${noteId}/collaborators`, { collaborators });
      setBackendStatus(true);
      return res.data;
    } catch (err) {
      setBackendStatusFromError(err);
      if (!MOCK_MODE) throw err;
      const notes = getStoredNotes();
      const note = notes.find((n) => n.id === noteId);
      if (note) {
        note.collaborators = collaborators;
        note.updatedAt = new Date().toISOString();
        saveStoredNotes(notes);
      }
      return collaborators;
    }
  },

  async addComment(noteId: string, commentData: Omit<Comment, 'id' | 'createdAt'>): Promise<Comment> {
    const newComment: Comment = {
      ...commentData,
      id: `c-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };

    try {
      const res = await apiClient.post<Comment>(`/api/notes/${noteId}/comments`, newComment);
      setBackendStatus(true);
      return res.data;
    } catch (err) {
      setBackendStatusFromError(err);
      if (!MOCK_MODE) throw err;
      const notes = getStoredNotes();
      const note = notes.find((n) => n.id === noteId);
      if (note) {
        note.comments = [...(note.comments || []), newComment];
        saveStoredNotes(notes);
      }
      return newComment;
    }
  },

  async deleteComment(noteId: string, commentId: string): Promise<{ success: boolean }> {
    try {
      await apiClient.delete(`/api/notes/${noteId}/comments/${commentId}`);
      setBackendStatus(true);
      return { success: true };
    } catch (err) {
      setBackendStatusFromError(err);
      if (!MOCK_MODE) throw err;
      const notes = getStoredNotes();
      const note = notes.find((n) => n.id === noteId);
      if (note) {
        note.comments = note.comments.filter((c) => c.id !== commentId);
        saveStoredNotes(notes);
      }
      return { success: true };
    }
  },
};

interface WorkspaceRecord {
  id: string;
  name: string;
  description?: string | null;
  accentColor?: string | null;
  role: Server['role'];
  memberCount: number;
  createdAt: string;
}

interface ChannelRecord {
  id: string;
  workspaceId: string;
  name: string;
  category: string;
  type: 'TEXT' | 'NOTE';
  noteId?: string | null;
  roomId: string;
  createdAt: string;
}

export const workspacesApi = {
  async getWorkspaces(): Promise<Server[]> {
    const response = await apiClient.get<WorkspaceRecord[]>('/api/workspaces');
    return response.data.map((workspace) => ({
      id: workspace.id,
      name: workspace.name,
      description: workspace.description || '',
      accentColor: workspace.accentColor || '#818cf8',
      role: workspace.role,
      memberCount: workspace.memberCount,
    }));
  },

  async createWorkspace(input: { name: string; description?: string }): Promise<Server> {
    const response = await apiClient.post<WorkspaceRecord>('/api/workspaces', input);
    const workspace = response.data;
    return {
      id: workspace.id,
      name: workspace.name,
      description: workspace.description || '',
      accentColor: workspace.accentColor || '#818cf8',
      role: workspace.role,
      memberCount: workspace.memberCount,
    };
  },

  async joinWorkspace(code: string): Promise<Server> {
    const response = await apiClient.post<WorkspaceRecord>('/api/workspaces/join', { code });
    const workspace = response.data;
    return {
      id: workspace.id,
      name: workspace.name,
      description: workspace.description || '',
      accentColor: workspace.accentColor || '#818cf8',
      role: workspace.role,
      memberCount: workspace.memberCount,
    };
  },

  async getChannels(workspaceId: string): Promise<Channel[]> {
    const response = await apiClient.get<ChannelRecord[]>(`/api/workspaces/${encodeURIComponent(workspaceId)}/channels`);
    return response.data.map((channel) => ({
      id: channel.id,
      serverId: channel.workspaceId,
      name: channel.name,
      category: channel.category,
      type: channel.type,
      noteId: channel.noteId || undefined,
      roomId: channel.roomId,
    }));
  },

  async createChannel(
    workspaceId: string,
    input: {
      name: string;
      category?: string;
      type: 'TEXT' | 'NOTE';
      title?: string;
      noteCategory?: string;
      coverImage?: string;
      blocks?: ContentBlock[];
      noteId?: string;
    }
  ): Promise<Channel> {
    const response = await apiClient.post<ChannelRecord>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/channels`,
      input
    );
    return {
      id: response.data.id,
      serverId: response.data.workspaceId,
      name: response.data.name,
      category: response.data.category,
      type: response.data.type,
      noteId: response.data.noteId || undefined,
      roomId: response.data.roomId,
    };
  },

  async createInvite(workspaceId: string): Promise<WorkspaceInvite> {
    const response = await apiClient.post<WorkspaceInvite>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/invites`
    );
    return response.data;
  },

  async revokeInvite(workspaceId: string): Promise<void> {
    await apiClient.delete(`/api/workspaces/${encodeURIComponent(workspaceId)}/invites`);
  },

  async deleteChannel(workspaceId: string, channelId: string): Promise<void> {
    await apiClient.delete(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/channels/${encodeURIComponent(channelId)}`
    );
  },

  async leaveWorkspace(workspaceId: string): Promise<void> {
    await apiClient.post(`/api/workspaces/${encodeURIComponent(workspaceId)}/leave`);
  },
};

// ==========================================
// CHAT REST API (FOR RECENT MESSAGES)
// ==========================================
interface ChatHistoryRecord {
  id: string;
  noteId: string;
  senderId: string;
  senderName?: string | null;
  senderRole?: ChatMessage['senderRole'] | null;
  senderAvatarColor?: string | null;
  senderAvatarUrl?: string | null;
  content: string;
  timestamp: string;
}

export const chatApi = {
  async getRecentMessages(room: string = 'general-chat'): Promise<ChatMessage[]> {
    try {
      const res = await apiClient.get<ChatHistoryRecord[]>(`/api/chat/history/${encodeURIComponent(room)}`);
      setBackendStatus(true);
      return res.data.map((message) => ({
        id: message.id,
        room: message.noteId,
        senderId: message.senderId,
        senderName: message.senderName || (message.senderId === 'AI_BOT' ? 'SyncSpace AI' : message.senderId),
        senderRole: message.senderRole || (message.senderId === 'AI_BOT' ? 'ADMIN' : 'VIEWER'),
        senderAvatarColor: message.senderAvatarColor || '#5865F2',
        senderAvatarUrl: resolveMediaUrl(message.senderAvatarUrl),
        content: message.content,
        timestamp: message.timestamp,
        isBot: message.senderId === 'AI_BOT',
        botBadge: message.senderId === 'AI_BOT' ? 'BOT' : undefined,
      }));
    } catch (err) {
      setBackendStatusFromError(err);
      if (!MOCK_MODE) throw err;
      return getStoredChat(room);
    }
  },
};

// ==========================================
// AI ASSISTANT API
// ==========================================
const formatNoteContext = (title: string, blocks: ContentBlock[]) => [
  `Title: ${title}`,
  ...blocks.map((block) =>
    `${block.type}: ${block.content}${block.metadata ? ` (${JSON.stringify(block.metadata)})` : ''}`
  ),
].join('\n');

const requestAiAnswer = async (question: string, context?: string): Promise<string> => {
  try {
    const response = await apiClient.post<{ answer: string }>(
      '/api/ai/chat',
      { question, context },
      { timeout: 90000 }
    );
    if (!response.data.answer.trim()) {
      throw new Error('AI service returned an empty response.');
    }
    setBackendStatus(true);
    return response.data.answer;
  } catch (err) {
    setBackendStatusFromError(err);
    throw err;
  }
};

const requestAiCommand = async (command: 'summarize' | 'tasks', payload: string): Promise<string> => {
  try {
    const response = await apiClient.post<{ result: string }>(
      '/api/ai/command',
      { command, payload },
      { timeout: 90000 }
    );
    if (!response.data.result.trim()) {
      throw new Error('AI service returned an empty response.');
    }
    setBackendStatus(true);
    return response.data.result;
  } catch (err) {
    setBackendStatusFromError(err);
    throw err;
  }
};

export const aiApi = {
  async askChatQuestion(question: string): Promise<{ answer: string }> {
    return { answer: await requestAiAnswer(question) };
  },

  async summarizeNote(title: string, blocks: ContentBlock[]): Promise<{ summary: string }> {
    const summary = await requestAiCommand('summarize', formatNoteContext(title, blocks));
    return { summary };
  },

  async extractTasks(title: string, blocks: ContentBlock[]): Promise<{ tasks: string }> {
    const tasks = await requestAiCommand('tasks', formatNoteContext(title, blocks));
    return { tasks };
  },

  async askQuestion(question: string, noteContext: { title: string; blocks: ContentBlock[] }): Promise<{ answer: string }> {
    return {
      answer: await requestAiAnswer(question, formatNoteContext(noteContext.title, noteContext.blocks)),
    };
  },
};
