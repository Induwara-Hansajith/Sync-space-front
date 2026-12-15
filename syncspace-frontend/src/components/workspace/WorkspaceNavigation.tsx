import React, { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Hash,
  LogOut,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Channel, ChatNotificationItem, Note, OnlineMember, PublicUserProfile, Server, User, WorkspaceInvite } from '../../types';
import { UserAvatar } from '../ui/UserAvatar';

interface ServerRailProps {
  servers: Server[];
  activeServerId: string;
  unreadByWorkspace?: Record<string, number>;
  onSelect: (server: Server) => void;
  onOpenWorkspaceManager: () => void;
}

export const ServerRail: React.FC<ServerRailProps> = ({
  servers,
  activeServerId,
  unreadByWorkspace,
  onSelect,
  onOpenWorkspaceManager,
}) => (
  <nav aria-label="Workspaces" className="flex h-full w-[72px] shrink-0 flex-col items-center gap-3 border-r border-discordHairline bg-discordOled py-3">
    <div className="flex min-h-0 flex-1 flex-col items-center gap-2 overflow-y-auto">
      {servers.map((server) => {
        const selected = server.id === activeServerId;
        const unread = unreadByWorkspace?.[server.id] || 0;
        return (
          <button
            key={server.id}
            type="button"
            onClick={() => onSelect(server)}
            title={`${server.name} · ${server.memberCount} members${unread ? ` · ${unread} unread` : ''}`}
            aria-label={`Open ${server.name}`}
            aria-current={selected ? 'page' : undefined}
            className={`group relative flex h-12 w-12 shrink-0 items-center justify-center text-lg font-black text-white shadow-lg transition-all duration-150 hover:rounded-[14px] ${
              selected
                ? 'rounded-[14px] bg-discordActive ring-1 ring-discordBlurple/35 shadow-indigo-950/30'
                : 'rounded-[17px] bg-discordDark text-slate-300 hover:bg-discordMid'
            }`}
          >
            <span className={`absolute -left-[13px] w-1 rounded-r-full transition-all ${selected ? 'h-7 bg-discordBlurple' : unread > 0 ? 'h-2.5 bg-white' : 'h-0 bg-discordMuted group-hover:h-4'}`} />
            <span>{server.name.slice(0, 1).toUpperCase()}</span>
            {unread > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-discordRed px-1 text-[9px] font-bold leading-none text-white ring-2 ring-discordOled">
                {unread > 99 ? '99+' : unread}
              </span>
            )}
          </button>
        );
      })}
    </div>
    <button
      type="button"
      onClick={onOpenWorkspaceManager}
      title="Create or join a workspace"
      aria-label="Create or join a workspace"
      className="flex h-11 w-11 items-center justify-center rounded-2xl bg-discordDark text-discordYellow transition hover:rounded-[14px] hover:bg-discordYellow/10"
    >
      <Plus className="h-5 w-5" />
    </button>
    <div className="mt-auto flex flex-col items-center gap-2 pb-1">
      <span className="h-px w-8 bg-white/10" />
      <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-400/10 text-indigo-200">
        <Sparkles className="h-4 w-4" />
      </div>
    </div>
  </nav>
);

interface ChannelSidebarProps {
  server: Server;
  channels: Channel[];
  activeChannelId: string;
  notes: Note[];
  user: User;
  onlineMembers: OnlineMember[];
  userProfilesById?: Record<string, PublicUserProfile>;
  isPresenceReady: boolean;
  isLoading: boolean;
  unreadByRoom?: Record<string, number>;
  notifications?: ChatNotificationItem[];
  desktopPermission?: NotificationPermission | 'unsupported';
  onRequestDesktopPermission?: () => void;
  onSelectNotification?: (item: ChatNotificationItem) => void;
  onMarkAllNotificationsRead?: () => void;
  onClearNotifications?: () => void;
  onSelectChannel: (channel: Channel) => void;
  onDeleteNoteChannel: (channel: Channel) => void;
  deletingChannelId: string | null;
  onCreateNote: () => void;
  onOpenProfile: () => void;
  onLogout: () => void;
  onOpenWorkspaceManager: () => void;
}

const CHANNEL_GROUPS = [
  { title: 'TEXT CHANNELS', type: 'TEXT' },
  { title: 'NOTE CHANNELS', type: 'NOTE' },
] as const;

export const ChannelSidebar: React.FC<ChannelSidebarProps> = ({
  server,
  channels,
  activeChannelId,
  notes,
  user,
  onlineMembers,
  userProfilesById = {},
  isPresenceReady,
  isLoading,
  unreadByRoom,
  notifications = [],
  desktopPermission = 'unsupported',
  onRequestDesktopPermission,
  onSelectNotification,
  onMarkAllNotificationsRead,
  onClearNotifications,
  onSelectChannel,
  onDeleteNoteChannel,
  deletingChannelId,
  onCreateNote,
  onOpenProfile,
  onLogout,
  onOpenWorkspaceManager,
}) => {
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const unreadNotificationCount = useMemo(
    () => notifications.filter((item) => !item.read).length,
    [notifications]
  );
  const channelsByType = useMemo(
    () => ({
      TEXT: channels.filter((channel) => channel.type === 'TEXT'),
      NOTE: channels.filter((channel) => channel.type === 'NOTE'),
      SHARED_DOC: channels.filter((channel) => channel.type === 'SHARED_DOC'),
    }),
    [channels]
  );
  const noteCategories = useMemo(
    () => [...new Set(channelsByType.NOTE.map((channel) => channel.category))],
    [channelsByType.NOTE]
  );
  const textCategories = useMemo(
    () => [...new Set(channelsByType.TEXT.map((channel) => channel.category))],
    [channelsByType.TEXT]
  );
  const toggleCollapsed = (key: string) => {
    setCollapsed((current) => current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key]);
  };

  const channelButton = (channel: Channel) => {
    const selected = channel.id === activeChannelId;
    const unreadCount = channel.type !== 'SHARED_DOC' ? (unreadByRoom?.[channel.roomId] || 0) : 0;
    return (
      <div key={channel.id} className="group flex items-center gap-1">
        <button
          type="button"
          onClick={() => onSelectChannel(channel)}
          title={channel.name}
          className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors ${
            selected
              ? 'bg-discordActive/55 text-discordText'
              : unreadCount > 0
                ? 'font-semibold text-white hover:bg-discordHover/25'
                : 'text-slate-400 hover:bg-discordHover/20 hover:text-slate-200'
          }`}
        >
          {channel.type === 'TEXT' ? <Hash className={`h-4 w-4 shrink-0 ${selected || unreadCount > 0 ? 'text-indigo-300' : 'text-slate-500'}`} /> : <BookOpen className={`h-4 w-4 shrink-0 ${selected || unreadCount > 0 ? 'text-indigo-300' : 'text-slate-500'}`} />}
          <span className="min-w-0 flex-1 truncate">{channel.name}</span>
          {unreadCount > 0 && (
            <span className="shrink-0 rounded-full bg-discordBlurple px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
          {channel.type !== 'TEXT' && unreadCount === 0 && (
            <span className="hidden text-[10px] text-slate-600 group-hover:block">{notes.find((note) => note.id === channel.noteId)?.blocks.length}</span>
          )}
        </button>
        {channel.type === 'NOTE' && (server.role === 'OWNER' || server.role === 'ADMIN') && (
          <button
            type="button"
            aria-label={`Remove note channel ${channel.name}`}
            title="Remove note channel (the note will be kept)"
            disabled={deletingChannelId !== null}
            onClick={() => onDeleteNoteChannel(channel)}
            className="shrink-0 rounded-md p-1.5 text-slate-600 transition hover:bg-red-400/10 hover:text-red-300 disabled:cursor-wait disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <aside className="flex h-full w-[256px] shrink-0 flex-col border-r border-discordHairline bg-discordDark">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-discordHairline px-4">
        <button
          type="button"
          onClick={onOpenWorkspaceManager}
          className="flex min-w-0 items-center gap-2 text-left"
          title="Workspace options"
        >
          <span className="truncate text-[13px] font-semibold tracking-wide text-slate-100">{server.name}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
        </button>
        <button
          type="button"
          onClick={onOpenWorkspaceManager}
          aria-label="Workspace settings and invitations"
          title="Workspace settings and invitations"
          className="rounded-md p-1.5 text-slate-500 transition hover:bg-white/[0.06] hover:text-slate-200"
        >
          <Users className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-4">
        {CHANNEL_GROUPS.map((group) => (
          <section key={group.type} className="mb-5">
            <div className="mb-1 flex w-full items-center px-1.5 py-1">
              <button
                type="button"
                onClick={() => toggleCollapsed(group.title)}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[10px] font-bold tracking-[0.13em] text-slate-500 transition hover:text-slate-300"
              >
                {collapsed.includes(group.title) ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                <span>{group.title}</span>
              </button>
              {group.type === 'NOTE' && (server.role === 'OWNER' || server.role === 'ADMIN') && (
                <button
                  type="button"
                  aria-label="Create a note channel"
                  onClick={onCreateNote}
                  className="ml-auto rounded p-0.5 text-slate-600 hover:bg-white/10 hover:text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {!collapsed.includes(group.title) && (
              <div className="space-y-0.5">
                {group.type === 'TEXT' && textCategories.map((category) => {
                  const categoryChannels = channelsByType.TEXT.filter((channel) => channel.category === category);
                  const key = `text-category:${category}`;
                  const showCategoryLabel = category.trim().toUpperCase() !== group.title;
                  return (
                    <div key={key} className="pt-1">
                      {showCategoryLabel && (
                        <button
                          type="button"
                          onClick={() => toggleCollapsed(key)}
                          className="flex w-full items-center gap-1.5 px-1.5 py-1 text-[10px] font-medium text-slate-600 hover:text-slate-400"
                        >
                          {collapsed.includes(key) ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                          <span className="truncate">{category.toUpperCase()}</span>
                        </button>
                      )}
                      {!collapsed.includes(key) && categoryChannels.map(channelButton)}
                    </div>
                  );
                })}
                {group.type === 'NOTE' && isLoading && (
                  <div className="space-y-2 px-2 py-2" aria-label="Loading note channels">
                    {[1, 2, 3].map((item) => <div key={item} className="h-7 animate-pulse rounded-md bg-white/[0.045]" />)}
                  </div>
                )}
                {group.type === 'NOTE' && !isLoading && noteCategories.map((category) => {
                  const categoryChannels = channelsByType.NOTE.filter((channel) => channel.category === category);
                  const key = `category:${category}`;
                  return (
                    <div key={key} className="pt-1">
                      <button
                        type="button"
                        onClick={() => toggleCollapsed(key)}
                        className="flex w-full items-center gap-1.5 px-1.5 py-1 text-[10px] font-medium text-slate-600 hover:text-slate-400"
                      >
                        {collapsed.includes(key) ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        <span className="truncate">{category.toUpperCase()}</span>
                      </button>
                      {!collapsed.includes(key) && categoryChannels.map(channelButton)}
                    </div>
                  );
                })}
                {group.type === 'NOTE' && !isLoading && channelsByType.NOTE.length === 0 && (
                  <p className="px-2 py-2 text-xs text-slate-600">No notes yet</p>
                )}
              </div>
            )}
          </section>
        ))}

        <section>
          <button
            type="button"
            onClick={() => toggleCollapsed('SHARED DOCS')}
            className="mb-1 flex w-full items-center gap-1.5 px-1.5 py-1 text-[10px] font-bold tracking-[0.13em] text-slate-500 transition hover:text-slate-300"
          >
            {collapsed.includes('SHARED DOCS') ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            <span>SHARED DOCS</span>
          </button>
          {!collapsed.includes('SHARED DOCS') && (
            <div className="space-y-0.5">
              {channelsByType.SHARED_DOC.length
                ? channelsByType.SHARED_DOC.map(channelButton)
                : <p className="px-2 py-1.5 text-[11px] text-slate-600">Attachments appear here</p>}
            </div>
          )}
        </section>
      </div>

      <section className="shrink-0 border-t border-discordHairline px-3 py-2.5" aria-label="Online workspace members">
        <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold tracking-[0.12em] text-slate-500">
          <span>ONLINE</span>
          <span>{onlineMembers.length}</span>
        </div>
        {onlineMembers.length > 0 ? (
          <ul className="max-h-32 space-y-1.5 overflow-y-auto">
            {onlineMembers.map((member) => {
              const isSelf = member.userId === user.id;
              const profile = userProfilesById[member.userId];
              const avatarSrc = isSelf
                ? user.avatarUrl
                : member.avatarUrl !== undefined
                  ? member.avatarUrl
                  : profile?.avatarUrl;
              const avatarColor = isSelf
                ? user.avatarColor
                : member.avatarColor || profile?.avatarColor || '#5865F2';
              const displayName = isSelf ? user.displayName : (profile?.displayName || member.displayName);
              return (
                <li key={member.userId} className="flex min-w-0 items-center gap-2 text-xs text-slate-200" title={displayName}>
                  <UserAvatar
                    src={avatarSrc}
                    name={displayName}
                    color={avatarColor}
                    className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white shadow"
                  >
                    <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-discordDark bg-discordGreen" />
                  </UserAvatar>
                  <span className="truncate">{displayName}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-[11px] text-slate-600" role="status">
            {isPresenceReady ? 'No members online' : 'Connecting to live presence…'}
          </p>
        )}
      </section>

      <div className="relative shrink-0 border-t border-discordHairline p-2.5">
        {showNotifications && (
          <div className="absolute bottom-full left-2 right-2 z-40 mb-2 rounded-xl border border-discordHairline bg-discordMid p-3 shadow-2xl">
            <div className="mb-2 flex items-center justify-between gap-2 text-xs font-semibold text-slate-200">
              <span>Notifications</span>
              <div className="flex items-center gap-2">
                {unreadNotificationCount > 0 && onMarkAllNotificationsRead && (
                  <button
                    type="button"
                    onClick={onMarkAllNotificationsRead}
                    className="text-[10px] font-medium text-indigo-300 hover:text-indigo-200"
                  >
                    Mark read
                  </button>
                )}
                {notifications.length > 0 && onClearNotifications && (
                  <button
                    type="button"
                    onClick={onClearNotifications}
                    className="text-[10px] font-medium text-slate-400 hover:text-slate-200"
                  >
                    Clear
                  </button>
                )}
                <button type="button" aria-label="Close notifications" onClick={() => setShowNotifications(false)}>
                  <X className="h-3.5 w-3.5 text-slate-500 hover:text-slate-200" />
                </button>
              </div>
            </div>

            {desktopPermission === 'default' && onRequestDesktopPermission && (
              <button
                type="button"
                onClick={onRequestDesktopPermission}
                className="mb-2 flex w-full items-center justify-between rounded-lg border border-indigo-400/25 bg-indigo-500/10 px-2.5 py-1.5 text-left text-[10px] font-medium text-indigo-200 transition hover:bg-indigo-500/20"
              >
                <span>Enable browser notifications</span>
                <span className="font-semibold text-indigo-300">Allow</span>
              </button>
            )}

            {notifications.length === 0 ? (
              <p className="text-[11px] leading-relaxed text-slate-500">
                You’re all caught up. New chat messages will appear here.
              </p>
            ) : (
              <ul className="max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
                {notifications.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectNotification?.(item);
                        setShowNotifications(false);
                      }}
                      className={`flex w-full items-start gap-2 rounded-lg border p-2 text-left transition ${
                        item.read
                          ? 'border-transparent bg-white/[0.02] text-slate-400 hover:bg-white/[0.05]'
                          : 'border-discordBlurple/30 bg-discordBlurple/10 text-slate-100 hover:bg-discordBlurple/15'
                      }`}
                    >
                      <UserAvatar
                        src={
                          item.senderId && userProfilesById[item.senderId] !== undefined
                            ? userProfilesById[item.senderId].avatarUrl
                            : item.senderAvatarUrl
                        }
                        name={item.senderName}
                        color={
                          (item.senderId ? userProfilesById[item.senderId]?.avatarColor : undefined)
                          || item.senderAvatarColor
                          || '#5865F2'
                        }
                        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white overflow-hidden"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="truncate font-semibold text-slate-100">{item.senderName}</span>
                          <span className="shrink-0 text-[9px] text-slate-500">
                            {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </span>
                        <span className="block truncate text-[10px] text-indigo-300">
                          #{item.channelName}{item.workspaceId !== server.id ? ` · ${item.workspaceName}` : ''}
                        </span>
                        <span className="mt-0.5 line-clamp-2 block break-words text-[11px] text-slate-300">
                          {item.content}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="flex items-center gap-2 rounded-xl bg-white/[0.035] p-2">
          <div className="relative h-8 w-8 shrink-0">
            <div className="h-full w-full overflow-hidden rounded-full bg-indigo-500/30 text-center text-xs font-bold leading-8 text-indigo-100">
              {user.avatarUrl ? <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" /> : user.displayName.slice(0, 1).toUpperCase()}
            </div>
            <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-discordDark ${user.status === 'ONLINE' ? 'bg-discordGreen' : user.status === 'IDLE' ? 'bg-discordYellow' : user.status === 'DND' ? 'bg-discordRed' : 'bg-discordMuted'}`} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold text-slate-100">{user.displayName}</div>
            <div className="truncate text-[10px] capitalize text-slate-500">{user.role.toLowerCase()} · {user.status.toLowerCase()}</div>
          </div>
          <button
            type="button"
            onClick={() => setShowNotifications((current) => !current)}
            aria-label="Notifications"
            title={unreadNotificationCount > 0 ? `${unreadNotificationCount} unread notifications` : 'Notifications'}
            className="relative rounded-md p-1.5 text-slate-500 transition hover:bg-white/[0.08] hover:text-slate-200"
          >
            <Bell className={`h-4 w-4 ${unreadNotificationCount > 0 ? 'text-indigo-300' : ''}`} />
            {unreadNotificationCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-discordRed px-1 text-[9px] font-bold leading-none text-white">
                {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
              </span>
            )}
          </button>
          <button type="button" onClick={onOpenProfile} aria-label="User settings" title="User settings" className="rounded-md p-1.5 text-slate-500 transition hover:bg-white/[0.08] hover:text-slate-200">
            <Settings className="h-4 w-4" />
          </button>
          <button type="button" onClick={onLogout} aria-label="Sign out" title="Sign out" className="rounded-md p-1.5 text-slate-500 transition hover:bg-rose-400/10 hover:text-rose-300">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};

interface WorkspaceManagerNoticeProps {
  onClose: () => void;
  workspaces: Server[];
  activeWorkspace: Server | null;
  initialInviteCode?: string;
  onSelectWorkspace: (workspace: Server) => void;
  onCreateWorkspace: (name: string, description: string) => Promise<void>;
  onJoinWorkspace: (code: string) => Promise<void>;
  onCreateInvite: () => Promise<WorkspaceInvite>;
  onRevokeInvite: () => Promise<void>;
  onCreateTextChannel: (name: string, category: string) => Promise<void>;
}

export const WorkspaceManagerNotice: React.FC<WorkspaceManagerNoticeProps> = ({
  onClose,
  workspaces,
  activeWorkspace,
  initialInviteCode = '',
  onSelectWorkspace,
  onCreateWorkspace,
  onJoinWorkspace,
  onCreateInvite,
  onRevokeInvite,
  onCreateTextChannel,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [inviteCode, setInviteCode] = useState(initialInviteCode);
  const [channelName, setChannelName] = useState('');
  const [channelCategory, setChannelCategory] = useState('GENERAL');
  const [generatedInvite, setGeneratedInvite] = useState<WorkspaceInvite | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const canManage = activeWorkspace?.role === 'OWNER' || activeWorkspace?.role === 'ADMIN';

  useEffect(() => {
    setGeneratedInvite(null);
    setCopied(false);
  }, [activeWorkspace?.id]);

  const runAction = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The request could not be completed.');
    } finally {
      setBusy(false);
    }
  };

  const submitCreate = (event: FormEvent) => {
    event.preventDefault();
    void runAction(async () => {
      await onCreateWorkspace(name, description);
      setName('');
      setDescription('');
    });
  };

  const submitJoin = (event: FormEvent) => {
    event.preventDefault();
    void runAction(async () => {
      await onJoinWorkspace(inviteCode.trim());
      setInviteCode('');
    });
  };

  const submitTextChannel = (event: FormEvent) => {
    event.preventDefault();
    void runAction(async () => {
      await onCreateTextChannel(channelName, channelCategory);
      setChannelName('');
    });
  };

  const copyInvite = async () => {
    if (!generatedInvite) return;
    const link = `${window.location.origin}/?invite=${encodeURIComponent(generatedInvite.code)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError('Clipboard access was denied. Copy the invite link manually.');
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="workspace-manager-title">
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-discordHairline bg-discordDark p-5 shadow-2xl">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2 id="workspace-manager-title" className="text-base font-semibold text-white">Workspaces</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">Create a workspace or join one with an invite code. Workspace invites expire after seven days.</p>
          </div>
          {workspaces.length > 0 && (
            <button type="button" aria-label="Close dialog" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-white/[0.06] hover:text-white"><X className="h-4 w-4" /></button>
          )}
        </div>

        {workspaces.length > 0 && (
          <div className="mb-5">
            <p className="mb-2 text-[10px] font-bold tracking-[0.13em] text-slate-500">YOUR WORKSPACES</p>
            <div className="flex flex-wrap gap-2">
              {workspaces.map((workspace) => (
                <button
                  key={workspace.id}
                  type="button"
                  onClick={() => onSelectWorkspace(workspace)}
                  className={`rounded-lg border px-3 py-2 text-xs transition ${
                    workspace.id === activeWorkspace?.id
                      ? 'border-indigo-300/30 bg-indigo-300/10 text-indigo-100'
                      : 'border-discordHairline bg-white/[0.025] text-slate-400 hover:text-white'
                  }`}
                >
                  {workspace.name}<span className="ml-2 text-[10px] text-slate-500">{workspace.memberCount}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <form onSubmit={submitCreate} className="rounded-xl border border-discordHairline bg-white/[0.02] p-3">
            <h3 className="mb-3 text-sm font-semibold text-slate-100">Create a workspace</h3>
            <label className="mb-2 block text-[11px] text-slate-400">
              Name
              <input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full rounded-lg border border-discordHairline bg-discordBlack px-3 py-2 text-xs text-discordText outline-none focus:border-indigo-400/50" />
            </label>
            <label className="mb-3 block text-[11px] text-slate-400">
              Description
              <textarea maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} rows={2} className="mt-1 w-full resize-none rounded-lg border border-discordHairline bg-discordBlack px-3 py-2 text-xs text-discordText outline-none focus:border-indigo-400/50" />
            </label>
            <button disabled={busy} className="w-full rounded-lg bg-indigo-500 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-50">Create workspace</button>
          </form>

          <form onSubmit={submitJoin} className="rounded-xl border border-discordHairline bg-white/[0.02] p-3">
            <h3 className="mb-3 text-sm font-semibold text-slate-100">Join a workspace</h3>
            <label className="mb-3 block text-[11px] text-slate-400">
              Invite code or link
              <input required maxLength={256} value={inviteCode} onChange={(event) => setInviteCode(event.target.value)} placeholder="Paste an invite code" className="mt-1 w-full rounded-lg border border-discordHairline bg-discordBlack px-3 py-2 text-xs text-discordText outline-none focus:border-indigo-400/50" />
            </label>
            <button disabled={busy} className="mt-7 w-full rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.1] disabled:opacity-50">Join workspace</button>
          </form>
        </div>

        {activeWorkspace && (
          <section className="mt-4 rounded-xl border border-discordHairline bg-white/[0.02] p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">{activeWorkspace.name}</h3>
                <p className="mt-0.5 text-[11px] text-slate-500">{activeWorkspace.role.toLowerCase()} · {activeWorkspace.memberCount} members</p>
              </div>
              {canManage && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction(async () => {
                    setGeneratedInvite(await onCreateInvite());
                    setCopied(false);
                  })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300/20 bg-indigo-300/[0.08] px-3 py-2 text-[11px] font-semibold text-indigo-100 hover:bg-indigo-300/[0.14] disabled:opacity-50"
                >
                  <Users className="h-3.5 w-3.5" /> Generate invite
                </button>
              )}
            </div>
            {generatedInvite && (
              <div className="mt-3 rounded-lg border border-discordBlurple/25 bg-discordBlurple/[0.06] p-3">
                <p className="mb-2 text-[11px] text-discordText">Invite expires {new Date(generatedInvite.expiresAt).toLocaleString()}</p>
                <div className="flex gap-2">
                  <input readOnly value={`${window.location.origin}/?invite=${encodeURIComponent(generatedInvite.code)}`} className="min-w-0 flex-1 rounded-md border border-white/10 bg-black/20 px-2 py-1.5 text-[10px] text-slate-300" />
                  <button type="button" onClick={() => void copyInvite()} className="rounded-md bg-discordBlurple/15 px-2.5 text-[10px] font-semibold text-discordText">{copied ? 'Copied' : 'Copy'}</button>
                </div>
              </div>
            )}
            {canManage && (
              <form onSubmit={submitTextChannel} className="mt-3 flex flex-wrap gap-2 border-t border-discordHairline pt-3">
                <input required maxLength={100} value={channelName} onChange={(event) => setChannelName(event.target.value)} placeholder="New text channel" className="min-w-0 flex-1 rounded-lg border border-discordHairline bg-discordBlack px-3 py-2 text-xs text-discordText outline-none focus:border-indigo-400/50" />
                <input maxLength={100} value={channelCategory} onChange={(event) => setChannelCategory(event.target.value)} aria-label="Channel category" className="w-28 rounded-lg border border-discordHairline bg-discordBlack px-3 py-2 text-xs text-discordText outline-none focus:border-indigo-400/50" />
                <button disabled={busy} className="rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2 text-xs text-slate-200 hover:bg-white/[0.1] disabled:opacity-50">Add text channel</button>
              </form>
            )}
            {canManage && (
              <button type="button" disabled={busy} onClick={() => void runAction(async () => {
                await onRevokeInvite();
                setGeneratedInvite(null);
              })} className="mt-3 text-[10px] text-slate-500 transition hover:text-rose-300 disabled:opacity-50">Revoke current invite code</button>
            )}
          </section>
        )}

        {error && <p role="alert" className="mt-3 rounded-lg border border-rose-300/15 bg-rose-300/[0.05] px-3 py-2 text-xs text-rose-200">{error}</p>}
        {workspaces.length > 0 && <button type="button" onClick={onClose} className="mt-4 w-full rounded-lg bg-white/[0.06] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.1]">Done</button>}
      </div>
    </div>
  );
};
