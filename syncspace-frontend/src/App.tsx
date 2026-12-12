import React, { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import { User, Note, Role } from './types';
import { authApi, notesApi, onBackendStatusChange } from './services/api';
import { webSocketService } from './services/websocket';
import { AuthScreen } from './components/auth/AuthScreen';
import { ProfileModal } from './components/profile/ProfileModal';
import { AiSidebar } from './components/ai/AiSidebar';
import { NoteWorkspace } from './components/notes/NoteWorkspace';
import { TeamChatPanel } from './components/chat/TeamChatPanel';
import { Server } from 'lucide-react';

export const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [notes, setNotes] = useState<Note[]>([]);
  const [activeNote, setActiveNote] = useState<Note | null>(null);
  const [simulatedRole, setSimulatedRole] = useState<Role | null>(null);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isBackendLive, setIsBackendLive] = useState<boolean | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const isMockMode = import.meta.env.VITE_ENABLE_MOCK_MODE === 'true';
  const noteSaveQueues = useRef(new Map<string, Promise<void>>());
  const noteUpdateVersions = useRef(new Map<string, number>());
  const noteServerVersions = useRef(new Map<string, string>());
  const conflictedNoteIds = useRef(new Set<string>());
  const noteSyncErrorNotified = useRef(false);

  useEffect(() => {
    let active = true;
    authApi.me()
      .then((user) => {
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

  // Monitor backend live status
  useEffect(() => {
    const unsub = onBackendStatusChange((live) => {
      setIsBackendLive(live);
    });
    return unsub;
  }, []);

  // Fetch initial notes
  useEffect(() => {
    if (currentUser) {
      notesApi.getNotes().then((loadedNotes) => {
        loadedNotes.forEach((note) => noteServerVersions.current.set(note.id, note.updatedAt));
        setNotes(loadedNotes);
        if (loadedNotes.length > 0) {
          setActiveNote(loadedNotes[0]);
        }
      }).catch(() => {
        showToast('Unable to load notes. Check the API Gateway connection.');
      });
    }
  }, [currentUser]);

  const handleLogin = (user: User) => {
    setCurrentUser(user);
    showToast(`Logged in as ${user.displayName} (${user.role})`);
  };

  const handleLogout = async () => {
    try {
      await authApi.logout();
      webSocketService.disconnect();
      noteServerVersions.current.clear();
      conflictedNoteIds.current.clear();
      setNotes([]);
      setActiveNote(null);
      setCurrentUser(null);
      setSimulatedRole(null);
      showToast('Logged out of Sync-Space');
    } catch {
      showToast('Could not confirm sign-out. Please try again.');
    }
  };

  const handleUpdateProfile = async (updatedUser: User) => {
    try {
      const savedUser = await authApi.updateProfile(updatedUser);
      setCurrentUser(savedUser);
      showToast('Profile and status saved successfully');
    } catch {
      showToast('Profile changes were not saved. Check the API Gateway connection.');
      throw new Error('Profile update failed');
    }
  };

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  }, []);

  useEffect(() => {
    const noteId = activeNote?.id;
    if (!currentUser || !noteId) return;

    let active = true;
    let requestInFlight = false;

    const syncActiveNote = async () => {
      if (
        requestInFlight
        || noteSaveQueues.current.has(noteId)
        || conflictedNoteIds.current.has(noteId)
      ) {
        return;
      }

      requestInFlight = true;
      try {
        const latestVersion = await notesApi.getNoteVersion(noteId);
        if (latestVersion === noteServerVersions.current.get(noteId)) {
          noteSyncErrorNotified.current = false;
          return;
        }

        const latest = await notesApi.getNoteById(noteId);
        if (
          !active
          || noteSaveQueues.current.has(noteId)
          || conflictedNoteIds.current.has(noteId)
        ) {
          return;
        }

        noteServerVersions.current.set(noteId, latest.updatedAt);
        setNotes((current) => current.map((note) =>
          note.id === latest.id && note.updatedAt !== latest.updatedAt ? latest : note
        ));
        setActiveNote((current) =>
          current?.id === latest.id && current.updatedAt !== latest.updatedAt ? latest : current
        );
        noteSyncErrorNotified.current = false;
      } catch {
        if (active && !noteSyncErrorNotified.current) {
          noteSyncErrorNotified.current = true;
          showToast('Live note sync is temporarily unavailable. Check your connection.');
        }
      } finally {
        requestInFlight = false;
      }
    };

    const intervalId = window.setInterval(() => {
      void syncActiveNote();
    }, 2500);
    void syncActiveNote();

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [activeNote?.id, currentUser?.id, showToast]);

  const handleCreateNote = async () => {
    if (!currentUser) return;
    try {
      const newNote = await notesApi.createNote({
        title: 'New Architecture Note',
        category: 'General',
        createdBy: currentUser.displayName,
        collaborators: [
          {
            userId: currentUser.id,
            userEmail: currentUser.email,
            displayName: currentUser.displayName,
            role: 'ADMIN',
          },
        ],
        blocks: [
          {
            id: `b-h-${Date.now()}`,
            type: 'HEADING',
            content: 'New Collaboration Workspace',
            metadata: { level: 1 },
          },
          {
            id: `b-p-${Date.now()}`,
            type: 'PARAGRAPH',
            content: 'Add blocks, code snippets, inline images, or documents to collaborate in real-time.',
          },
        ],
      });

      setNotes((prev) => [newNote, ...prev]);
      setActiveNote(newNote);
      noteServerVersions.current.set(newNote.id, newNote.updatedAt);
      showToast('New collaborative note created');
    } catch {
      showToast('Note was not created. Check the API Gateway connection.');
    }
  };

  const handleUpdateNote = (updated: Note) => {
    if (conflictedNoteIds.current.has(updated.id)) return;

    setNotes((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
    setActiveNote(updated);

    const version = (noteUpdateVersions.current.get(updated.id) || 0) + 1;
    noteUpdateVersions.current.set(updated.id, version);
    const previousSave = noteSaveQueues.current.get(updated.id) || Promise.resolve();
    const nextSave = previousSave.then(async () => {
      if (conflictedNoteIds.current.has(updated.id)) return;

      try {
        const expectedUpdatedAt = noteServerVersions.current.get(updated.id) || updated.updatedAt;
        const saved = await notesApi.updateNote(updated.id, { ...updated, updatedAt: expectedUpdatedAt });
        noteServerVersions.current.set(saved.id, saved.updatedAt);
        if (noteUpdateVersions.current.get(updated.id) === version) {
          setNotes((prev) => prev.map((note) => note.id === saved.id ? saved : note));
          setActiveNote((current) => current?.id === saved.id ? saved : current);
        } else {
          setNotes((prev) => prev.map((note) =>
            note.id === saved.id ? { ...note, updatedAt: saved.updatedAt } : note
          ));
          setActiveNote((current) =>
            current?.id === saved.id ? { ...current, updatedAt: saved.updatedAt } : current
          );
        }
      } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 409) {
          conflictedNoteIds.current.add(updated.id);
          try {
            const latest = await notesApi.getNoteById(updated.id);
            noteServerVersions.current.set(latest.id, latest.updatedAt);
            setNotes((prev) => prev.map((note) => note.id === latest.id ? latest : note));
            setActiveNote((current) => current?.id === latest.id ? latest : current);
            showToast('A collaborator updated this note. Latest version loaded; reapply your edit.');
          } catch {
            showToast('A collaborator updated this note, but the latest version could not be loaded. Refresh before editing.');
          }
          return;
        }
        showToast('Note changes were not saved. Check the API Gateway connection.');
      }
    });
    noteSaveQueues.current.set(updated.id, nextSave);
    void nextSave.finally(() => {
      if (noteSaveQueues.current.get(updated.id) === nextSave) {
        noteSaveQueues.current.delete(updated.id);
        conflictedNoteIds.current.delete(updated.id);
      }
    });
  };

  const handleDeleteNote = async (noteId: string) => {
    try {
      await notesApi.deleteNote(noteId);
    } catch {
      showToast('Note was not deleted. Check the API Gateway connection.');
      return;
    }
    setNotes((prev) => {
      const filtered = prev.filter((n) => n.id !== noteId);
      setActiveNote(filtered[0] || null);
      return filtered;
    });
    noteServerVersions.current.delete(noteId);
    conflictedNoteIds.current.delete(noteId);
    showToast('Note deleted');
  };

  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center text-sm text-discordMuted">
        Connecting to Sync-Space...
      </div>
    );
  }

  if (!currentUser) {
    return <AuthScreen onLogin={handleLogin} />;
  }

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-black font-sans">
      {/* Subtle Top Workspace Status Bar */}
      <header className="h-9 px-3.5 bg-[#08090a] border-b border-[#18191c] flex items-center justify-between text-xs text-discordMuted shrink-0 select-none">
        <div className="flex items-center gap-2">
          <img
            src="/logo.jpg"
            alt="Sync-Space Logo"
            className="w-5 h-5 rounded-full object-cover border border-discordHover/80 shadow-sm"
          />
          <span className="font-semibold text-white tracking-wide">Sync-Space</span>
          <span className="text-discordHover">/</span>
          <span className="text-[11px] text-discordText">Engineering Workspace</span>
          {simulatedRole && (
            <span className="ml-2 px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-400 border border-amber-500/30 text-[10px] font-mono">
              QA Simulation Active: {simulatedRole}
            </span>
          )}
        </div>

        {/* Backend & Gateway Status Indicator */}
        <div className="flex items-center gap-3">
          {toastMessage && (
            <div className="text-[11px] text-discordGreen font-medium animate-fadeIn">
              {toastMessage}
            </div>
          )}
          <div
            className="flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded bg-discordMid border border-discordHover"
            title={
              isBackendLive === true
                ? 'Connected to the API Gateway'
                : isBackendLive === false
                  ? isMockMode
                    ? 'The API Gateway is unavailable. Local mock data is enabled.'
                    : 'The API Gateway is unavailable. Requests are not being saved.'
                  : 'Waiting for an API Gateway response.'
            }
          >
            <Server className={`w-3 h-3 ${isBackendLive === true ? 'text-discordGreen' : isBackendLive === false ? 'text-discordRed' : 'text-discordMuted'}`} />
            <span className="font-mono">
              Gateway: {isBackendLive === true ? 'Connected' : isBackendLive === false ? isMockMode ? 'Mock Mode' : 'Unavailable' : 'Checking'}
            </span>
          </div>
        </div>
      </header>

      {/* 3-Column Discord-Style Workspace Layout */}
      <div className="flex-1 flex flex-row overflow-hidden">
        {/* Left Panel (20% width) — Private AI Assistant */}
        <div className="w-1/5 min-w-[260px] max-w-[340px] h-full shrink-0">
          <AiSidebar
            user={currentUser}
            activeNote={activeNote}
            onOpenProfile={() => setIsProfileOpen(true)}
            onLogout={handleLogout}
          />
        </div>

        {/* Center Panel (50% width) — Workspace Notes & Inline Block Editor */}
        <div className="w-1/2 flex-1 h-full min-w-0">
          <NoteWorkspace
            notes={notes}
            activeNote={activeNote}
            currentUser={currentUser}
            simulatedRole={simulatedRole}
            onSelectNote={setActiveNote}
            onCreateNote={handleCreateNote}
            onUpdateNote={handleUpdateNote}
            onDeleteNote={handleDeleteNote}
            onSimulateRoleChange={setSimulatedRole}
          />
        </div>

        {/* Right Panel (30% width) — Real-Time Team Chat */}
        <div className="w-[30%] min-w-[300px] max-w-[440px] h-full shrink-0">
          <TeamChatPanel currentUser={currentUser} />
        </div>
      </div>

      {/* User Profile Modal */}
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
