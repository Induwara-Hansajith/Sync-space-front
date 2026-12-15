import { FolderOpen, Image as ImageIcon, Link2, Plus, Trash2, Upload, X } from "lucide-react";
import React, { useRef, useState } from "react";
import { ContentBlock, Note, NoteCollaborator, PublicUserProfile, Role, User } from "../../types";
import { InlineBlockEditor } from "./InlineBlockEditor";
import { RoleManagerModal } from "./RoleManagerModal";

const COVER_PRESETS = [
    {
        name: "Cybernetic Flow",
        url: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=1400&q=80",
    },
    {
        name: "Deep Space Nebula",
        url: "https://images.unsplash.com/photo-1506703719100-a0f3a48c0f86?auto=format&fit=crop&w=1400&q=80",
    },
    {
        name: "Microservices Mesh",
        url: "https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=1400&q=80",
    },
    {
        name: "Neon Matrix",
        url: "https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=1400&q=80",
    },
];

interface NoteWorkspaceProps {
    activeNote: Note | null;
    currentUser: User;
    simulatedRole: Role | null;
    userProfilesById?: Record<string, PublicUserProfile>;
    userProfilesByEmail?: Record<string, PublicUserProfile>;
    onCreateNote: () => void;
    onUpdateNote: (updatedNote: Note) => void;
    isRoleModalOpen: boolean;
    onRoleModalClose: () => void;
}

export const NoteWorkspace: React.FC<NoteWorkspaceProps> = ({
    activeNote,
    currentUser,
    simulatedRole,
    userProfilesById = {},
    userProfilesByEmail = {},
    onCreateNote,
    onUpdateNote,
    isRoleModalOpen,
    onRoleModalClose,
}) => {
    const [isCoverModalOpen, setIsCoverModalOpen] = useState(false);
    const [customCoverUrl, setCustomCoverUrl] = useState("");
    const coverFileInputRef = useRef<HTMLInputElement>(null);

    const handleCoverFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file && activeNote) {
            const reader = new FileReader();
            reader.onloadend = () => {
                if (typeof reader.result === "string") {
                    const updated = { ...activeNote, coverImage: reader.result };
                    onUpdateNote(updated);
                    setIsCoverModalOpen(false);
                }
            };
            reader.readAsDataURL(file);
        }
    };

    const handleSetCover = (url: string) => {
        if (!activeNote) return;
        const updated = { ...activeNote, coverImage: url };
        onUpdateNote(updated);
        setIsCoverModalOpen(false);
        setCustomCoverUrl("");
    };

    const handleRemoveCover = () => {
        if (!activeNote) return;
        const updated = { ...activeNote, coverImage: undefined };
        onUpdateNote(updated);
    };

    // Determine effective role: simulated role takes precedence for QA testing,
    // otherwise look up user's role on the note's collaborators, or fall back to user's global role.
    const getEffectiveRole = (): Role => {
        if (simulatedRole) return simulatedRole;
        if (!activeNote) return currentUser.role;

        const collab = activeNote.collaborators.find(c => c.userId === currentUser.id);
        return collab ? collab.role : currentUser.role;
    };

    const effectiveRole = getEffectiveRole();
    const isAdmin = effectiveRole === "ADMIN";
    const canEdit = effectiveRole === "ADMIN" || effectiveRole === "EDITOR";

    const handleTitleChange = (newTitle: string) => {
        if (!activeNote || !canEdit) return;
        const updated = { ...activeNote, title: newTitle };
        onUpdateNote(updated);
    };

    const handleBlocksUpdate = (newBlocks: ContentBlock[]) => {
        if (!activeNote || !canEdit) return;
        const updated = { ...activeNote, blocks: newBlocks };
        onUpdateNote(updated);
    };

    const handleCollaboratorsUpdate = (collaborators: NoteCollaborator[]) => {
        if (!activeNote || !isAdmin) return;
        const updated = { ...activeNote, collaborators };
        onUpdateNote(updated);
    };

    const handleAddComment = (commentText: string) => {
        if (!activeNote) return;
        const newComment = {
            id: `c-${Date.now()}`,
            noteId: activeNote.id,
            authorId: currentUser.id,
            authorName: currentUser.displayName,
            authorAvatarColor: currentUser.avatarColor,
            content: commentText,
            createdAt: new Date().toISOString(),
        };
        const updated = {
            ...activeNote,
            comments: [...(activeNote.comments || []), newComment],
        };
        onUpdateNote(updated);
    };

    const handleDeleteComment = (commentId: string) => {
        if (!activeNote) return;
        const updated = {
            ...activeNote,
            comments: activeNote.comments.filter(c => c.id !== commentId),
        };
        onUpdateNote(updated);
    };

    if (!activeNote) {
        return (
            <div className="w-full h-full flex flex-col items-center justify-center bg-discordLight text-discordMuted p-6">
                <FolderOpen className="w-16 h-16 text-discordBlurple/40 mb-3" />
                <h3 className="text-lg font-bold text-white mb-1">No Active Workspace Note</h3>
                <p className="text-sm max-w-sm text-center mb-4">
                    Select an existing note from the collection or create a new collaborative note.
                </p>
                <button
                    onClick={onCreateNote}
                    className="px-4 py-2 bg-discordBlurple hover:bg-discordBlurple/90 text-white rounded-md text-sm font-semibold flex items-center gap-2 shadow"
                >
                    <Plus className="w-4 h-4" /> Create First Note
                </button>
            </div>
        );
    }

    return (
        <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-discordBlack">
            <main className="min-h-0 flex-1 overflow-y-auto px-5 py-8 sm:px-8">
                <div className="mx-auto w-full max-w-[820px]">
                    {/* Hidden Cover File Input */}
                    <input
                        ref={coverFileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleCoverFileUpload}
                    />

                    {/* Cover Image Banner (if note has cover) */}
                    {activeNote.coverImage ? (
                        <div className="relative group/cover mb-6 rounded-2xl overflow-hidden h-52 border border-white/10 shadow-2xl bg-discordOled">
                            <img
                                src={activeNote.coverImage}
                                alt="Note Cover Banner"
                                className="w-full h-full object-cover transition-transform duration-500 group-hover/cover:scale-[1.02]"
                            />
                            {canEdit && (
                                <div className="absolute top-3 right-3 opacity-0 group-hover/cover:opacity-100 transition-opacity flex items-center gap-2 bg-black/85 backdrop-blur-md px-2.5 py-1.5 rounded-lg border border-white/10 shadow-xl">
                                    <button
                                        type="button"
                                        onClick={() => setIsCoverModalOpen(true)}
                                        className="px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/10 rounded flex items-center gap-1.5 transition"
                                    >
                                        <ImageIcon className="w-3.5 h-3.5 text-indigo-400" />
                                        <span>Change Cover</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => coverFileInputRef.current?.click()}
                                        className="px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/10 rounded flex items-center gap-1.5 transition"
                                    >
                                        <Upload className="w-3.5 h-3.5 text-discordBlurple" />
                                        <span>Upload Local</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleRemoveCover}
                                        className="px-2.5 py-1 text-xs font-semibold text-discordRed hover:bg-discordRed/20 rounded flex items-center gap-1.5 transition"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span>Remove</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    ) : (
                        /* Add Cover Image Button when note has no cover */
                        canEdit && (
                            <div className="mb-4 flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setIsCoverModalOpen(true)}
                                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-discordOled hover:bg-discordMid border border-white/10 text-xs font-medium text-discordMuted hover:text-white transition shadow-sm group/btn"
                                >
                                    <ImageIcon className="w-3.5 h-3.5 text-indigo-400 group-hover/btn:scale-110 transition-transform" />
                                    <span>Add Cover Image</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => coverFileInputRef.current?.click()}
                                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-discordOled hover:bg-discordMid border border-white/10 text-xs font-medium text-discordMuted hover:text-white transition shadow-sm"
                                >
                                    <Upload className="w-3.5 h-3.5 text-discordBlurple" />
                                    <span>Upload From Device</span>
                                </button>
                            </div>
                        )
                    )}

                    {/* Editable Title Header */}
                    <div className="mb-6">
                        <input
                            type="text"
                            disabled={!canEdit}
                            value={activeNote.title}
                            onChange={e => handleTitleChange(e.target.value)}
                            placeholder="Untitled Note..."
                            className={`w-full bg-transparent border-b border-transparent focus:border-discordBlurple/50 text-3xl font-extrabold text-white outline-none transition pb-1 ${
                                !canEdit ? "cursor-default" : ""
                            }`}
                        />
                        <div className="flex items-center gap-3 mt-2 text-xs text-discordMuted">
                            <span>
                                Created by <strong className="text-discordText">{activeNote.createdBy}</strong>
                            </span>
                            <span>&bull;</span>
                            <span>
                                Updated{" "}
                                {new Date(activeNote.updatedAt).toLocaleTimeString([], {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                })}
                            </span>
                            <span>&bull;</span>
                            <span className="px-2 py-0.5 rounded bg-discordOled text-discordBlurple font-mono text-[10px] border border-white/10">
                                {activeNote.category}
                            </span>
                        </div>
                    </div>

                    {/* Inline Block Editor (CRITICAL: with polymorphic blocks, no separate attachments) */}
                    <InlineBlockEditor
                        blocks={activeNote.blocks}
                        comments={activeNote.comments || []}
                        effectiveRole={effectiveRole}
                        currentUser={currentUser}
                        userProfilesById={userProfilesById}
                        onUpdateBlocks={handleBlocksUpdate}
                        onAddComment={handleAddComment}
                        onDeleteComment={handleDeleteComment}
                    />
                </div>
            </main>

            {/* Cover Image Selector Modal */}
            {isCoverModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
                    <div className="relative w-full max-w-lg bg-discordDark rounded-xl border border-white/10 shadow-2xl p-5 text-discordText">
                        <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-lg bg-rose-500/20 text-rose-300 flex items-center justify-center">
                                    <ImageIcon className="w-4 h-4" />
                                </div>
                                <div>
                                    <h3 className="text-sm font-bold text-white">Add Note Cover Image</h3>
                                    <p className="text-[11px] text-discordMuted">
                                        Upload from your device, choose a wallpaper, or enter a URL
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={() => setIsCoverModalOpen(false)}
                                className="text-discordMuted hover:text-white p-1 rounded hover:bg-discordMid"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {/* Upload from device */}
                        <div className="mb-4 p-3 rounded-lg bg-discordOled border border-white/10 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <Upload className="w-4 h-4 text-discordBlurple" />
                                <span className="text-xs font-medium text-white">Upload from Computer</span>
                            </div>
                            <button
                                type="button"
                                onClick={() => coverFileInputRef.current?.click()}
                                className="px-3 py-1.5 bg-discordBlurple hover:bg-discordBlurple/90 text-white rounded text-xs font-semibold flex items-center gap-1.5 shadow"
                            >
                                <Upload className="w-3.5 h-3.5" />
                                <span>Choose Image</span>
                            </button>
                        </div>

                        {/* Custom URL Input */}
                        <div className="mb-4">
                            <label className="block text-[11px] font-bold uppercase tracking-wider text-discordMuted mb-1 flex items-center gap-1">
                                <Link2 className="w-3.5 h-3.5" /> Image Link / URL
                            </label>
                            <div className="flex gap-2">
                                <input
                                    type="url"
                                    placeholder="https://images.unsplash.com/..."
                                    value={customCoverUrl}
                                    onChange={e => setCustomCoverUrl(e.target.value)}
                                    className="flex-1 bg-discordOled border border-white/10 focus:border-discordBlurple rounded px-3 py-1.5 text-xs text-white placeholder-discordMuted/50 outline-none"
                                />
                                <button
                                    type="button"
                                    disabled={!customCoverUrl.trim()}
                                    onClick={() => handleSetCover(customCoverUrl.trim())}
                                    className="px-3 py-1.5 bg-discordBlurple hover:bg-discordBlurple/90 disabled:opacity-40 text-white rounded text-xs font-semibold"
                                >
                                    Apply
                                </button>
                            </div>
                        </div>

                        {/* Curated Presets */}
                        <div>
                            <div className="text-[11px] font-bold uppercase tracking-wider text-discordMuted mb-2">
                                Curated Wallpapers
                            </div>
                            <div className="grid grid-cols-2 gap-2.5">
                                {COVER_PRESETS.map(preset => (
                                    <button
                                        key={preset.name}
                                        type="button"
                                        onClick={() => handleSetCover(preset.url)}
                                        className="group relative h-20 rounded-lg overflow-hidden border border-white/10 hover:border-discordBlurple transition text-left"
                                    >
                                        <img
                                            src={preset.url}
                                            alt={preset.name}
                                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                        />
                                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent flex items-end p-2">
                                            <span className="text-[11px] font-medium text-white truncate drop-shadow">
                                                {preset.name}
                                            </span>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Role Manager Modal (Visible to ADMIN) */}
            <RoleManagerModal
                isOpen={isRoleModalOpen}
                onClose={onRoleModalClose}
                collaborators={activeNote.collaborators}
                currentUser={currentUser}
                userProfilesById={userProfilesById}
                userProfilesByEmail={userProfilesByEmail}
                onUpdateCollaborators={handleCollaboratorsUpdate}
            />
        </div>
    );
};
