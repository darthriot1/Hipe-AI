import React, { useState } from 'react';
import {
  Brain,
  Plus,
  Pin,
  PinOff,
  Trash2,
  Edit2,
  Check,
  X,
  Search,
  LogIn,
  LogOut,
  Save,
  User,
  Globe,
} from 'lucide-react';
import { User as FirebaseUser } from 'firebase/auth';
import {
  MemoryCategory,
  MemoryItem,
  ThinkingLevel,
  UserPreferences,
  VibeMode,
  VoiceOption,
} from '../types.ts';
import { VIBE_MODES } from '../utils/vibeModes.ts';

interface MemoryVaultViewProps {
  user: FirebaseUser | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  memories: MemoryItem[];
  onAddMemory: (category: MemoryCategory, content: string, pinned: boolean) => Promise<void>;
  onUpdateMemory: (
    id: string,
    patch: { content?: string; category?: MemoryCategory; pinned?: boolean }
  ) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  preferences: UserPreferences;
  onSavePreferences: (prefs: UserPreferences) => Promise<void>;
  onBackToChat: () => void;
}

const CATEGORIES: Array<{ id: 'all' | MemoryCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'preference', label: 'Preferences' },
  { id: 'identity', label: 'Identity' },
  { id: 'project', label: 'Projects' },
  { id: 'goal', label: 'Goals' },
  { id: 'fact', label: 'Facts' },
];

export const MemoryVaultView: React.FC<MemoryVaultViewProps> = ({
  user,
  authLoading,
  onSignIn,
  onSignOut,
  memories,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  preferences,
  onSavePreferences,
  onBackToChat,
}) => {
  const [filterCategory, setFilterCategory] = useState<'all' | MemoryCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('preference');
  const [isAdding, setIsAdding] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('fact');

  const [draftPrefs, setDraftPrefs] = useState<UserPreferences>(preferences);
  const [prefsSaved, setPrefsSaved] = useState(false);
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);

  // Keep draft synced if preferences prop updates on auth load
  React.useEffect(() => {
    setDraftPrefs(preferences);
  }, [preferences]);

  const filteredMemories = memories
    .filter((m) => (filterCategory === 'all' ? true : m.category === filterCategory))
    .filter((m) =>
      searchQuery.trim()
        ? m.content.toLowerCase().includes(searchQuery.toLowerCase()) ||
          m.category.toLowerCase().includes(searchQuery.toLowerCase())
        : true
    )
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim() || isAdding) return;
    setIsAdding(true);
    try {
      await onAddMemory(newCategory, newContent.trim(), false);
      setNewContent('');
    } finally {
      setIsAdding(false);
    }
  };

  const handleSaveEdit = async (id: string) => {
    if (!editContent.trim()) return;
    await onUpdateMemory(id, {
      content: editContent.trim(),
      category: editCategory,
    });
    setEditingId(null);
  };

  const handleSavePrefsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingPrefs(true);
    try {
      await onSavePreferences(draftPrefs);
      setPrefsSaved(true);
      setTimeout(() => setPrefsSaved(false), 2500);
    } finally {
      setIsSavingPrefs(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-5xl w-full mx-auto space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-800 pb-6">
        <div className="space-y-1">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-neutral-100 flex items-center gap-2.5">
            <Brain className="w-6 h-6 text-violet-400" />
            <span>Hipe Memory Vault</span>
          </h1>
          <p className="text-sm text-neutral-400 max-w-2xl">
            Hipe automatically remembers your preferences, ongoing projects, and key context across every session, while grounding factual answers in real-time Google Search.
          </p>
        </div>

        <button
          onClick={onBackToChat}
          className="px-4 py-2 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-200 transition-colors whitespace-nowrap shrink-0 self-start"
        >
          Back to Chat
        </button>
      </div>

      {/* Cloud Account Sync Strip */}
      <section className="p-5 rounded-xl bg-neutral-900/50 border border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-full bg-neutral-950 border border-neutral-800 flex items-center justify-center shrink-0 overflow-hidden">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'User'}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <User className="w-5 h-5 text-violet-400" />
            )}
          </div>
          <div>
            <h2 className="text-sm font-semibold text-neutral-100">
              {user ? user.displayName || user.email || 'Signed In' : 'Local Browser Memory Active'}
            </h2>
            <p className="text-xs text-neutral-400">
              {user
                ? 'Cloud sync enabled — memories, preferences, and conversations persist across devices.'
                : 'Sign in with Google to sync Hipe’s memory bank and conversation history across devices.'}
            </p>
          </div>
        </div>

        <div className="shrink-0">
          {user ? (
            <button
              onClick={onSignOut}
              disabled={authLoading}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-neutral-950 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-200 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          ) : (
            <button
              onClick={onSignIn}
              disabled={authLoading}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign in with Google</span>
            </button>
          )}
        </div>
      </section>

      {/* Two-Column Layout: Left = Preferences, Right = Memory Bank */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Preferences Column */}
        <form
          onSubmit={handleSavePrefsSubmit}
          className="lg:col-span-5 p-5 rounded-xl bg-neutral-900/40 border border-neutral-800 space-y-4"
        >
          <div className="border-b border-neutral-800 pb-3">
            <h2 className="text-base font-semibold text-neutral-100">User Preferences</h2>
            <p className="text-xs text-neutral-400">
              Defaults recalled whenever you start a new session with Hipe.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-neutral-300">
              What should Hipe call you?
            </label>
            <input
              type="text"
              maxLength={100}
              value={draftPrefs.displayName}
              onChange={(e) => setDraftPrefs({ ...draftPrefs, displayName: e.target.value })}
              placeholder="e.g., Shane"
              className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-violet-500/60"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-neutral-300">Default Vibe</label>
              <select
                value={draftPrefs.preferredVibe}
                onChange={(e) =>
                  setDraftPrefs({ ...draftPrefs, preferredVibe: e.target.value as VibeMode })
                }
                className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-100 focus:outline-none focus:border-violet-500/60"
              >
                {(Object.keys(VIBE_MODES) as VibeMode[]).map((k) => (
                  <option key={k} value={k}>
                    {VIBE_MODES[k].name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-neutral-300">Default Voice</label>
              <select
                value={draftPrefs.preferredVoice}
                onChange={(e) =>
                  setDraftPrefs({ ...draftPrefs, preferredVoice: e.target.value as VoiceOption })
                }
                className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-100 focus:outline-none focus:border-violet-500/60"
              >
                {(['Kore', 'Puck', 'Fenrir', 'Zephyr'] as VoiceOption[]).map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 items-end">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-neutral-300">Reasoning Depth</label>
              <select
                value={draftPrefs.preferredThinkingLevel}
                onChange={(e) =>
                  setDraftPrefs({
                    ...draftPrefs,
                    preferredThinkingLevel: e.target.value as ThinkingLevel,
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-100 focus:outline-none focus:border-violet-500/60"
              >
                <option value="minimal">Minimal (Fastest)</option>
                <option value="low">Balanced</option>
                <option value="medium">In-Depth</option>
                <option value="high">Max Reasoning</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() =>
                setDraftPrefs({
                  ...draftPrefs,
                  autoSearchEnabled: !draftPrefs.autoSearchEnabled,
                })
              }
              className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                draftPrefs.autoSearchEnabled
                  ? 'bg-cyan-950/50 border-cyan-800 text-cyan-300'
                  : 'bg-neutral-950 border-neutral-800 text-neutral-400'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Real-Time Search: {draftPrefs.autoSearchEnabled ? 'On' : 'Off'}</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-neutral-300">
              Custom Instructions
            </label>
            <textarea
              rows={4}
              maxLength={1000}
              value={draftPrefs.customInstructions}
              onChange={(e) =>
                setDraftPrefs({ ...draftPrefs, customInstructions: e.target.value })
              }
              placeholder="e.g., Always give TypeScript examples, skip fluff, and challenge weak assumptions."
              className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-violet-500/60 resize-none"
            />
            <div className="text-[11px] text-neutral-500 text-right font-mono tabular-nums">
              {draftPrefs.customInstructions.length} / 1000
            </div>
          </div>

          <button
            type="submit"
            disabled={isSavingPrefs}
            className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white transition-colors"
          >
            {prefsSaved ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Preferences Saved</span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span>{isSavingPrefs ? 'Saving...' : 'Save Preferences'}</span>
              </>
            )}
          </button>
        </form>

        {/* Memory Bank Column */}
        <div className="lg:col-span-7 space-y-4">
          {/* Add Memory Form */}
          <form
            onSubmit={handleCreate}
            className="p-4 rounded-xl bg-neutral-900/40 border border-neutral-800 space-y-3"
          >
            <div className="text-xs font-semibold text-neutral-200">
              Teach Hipe something directly
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                className="px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-200 focus:outline-none focus:border-violet-500/60"
              >
                <option value="preference">Preference</option>
                <option value="identity">Identity</option>
                <option value="project">Project</option>
                <option value="goal">Goal</option>
                <option value="fact">Fact</option>
              </select>

              <input
                type="text"
                maxLength={500}
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="e.g., User prefers clean minimalist UIs and TypeScript..."
                className="flex-1 px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-violet-500/60"
              />

              <button
                type="submit"
                disabled={!newContent.trim() || isAdding}
                className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Remember</span>
              </button>
            </div>
          </form>

          {/* Filter & Search Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-neutral-900 rounded-lg border border-neutral-800 overflow-x-auto">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setFilterCategory(cat.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filterCategory === cat.id
                      ? 'bg-neutral-800 text-neutral-100'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="relative sm:w-52">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search memories..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-neutral-900 border border-neutral-800 text-xs text-neutral-200 placeholder:text-neutral-500 focus:outline-none focus:border-violet-500/60"
              />
            </div>
          </div>

          {/* Memory List */}
          <div className="divide-y divide-neutral-800/80 border border-neutral-800 rounded-xl bg-neutral-900/30 overflow-hidden">
            {filteredMemories.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-sm font-medium text-neutral-300">
                  {memories.length === 0
                    ? 'Hipe has not stored any memories yet.'
                    : 'No memories match this filter.'}
                </p>
                <p className="text-xs text-neutral-500 max-w-md mx-auto">
                  As you chat with Hipe, your preferences, projects, and goals are automatically learned and recalled across future conversations.
                </p>
              </div>
            ) : (
              filteredMemories.map((mem) => {
                const isEditing = editingId === mem.id;
                const dateLabel = new Date(mem.updatedAt).toLocaleDateString();

                return (
                  <div
                    key={mem.id}
                    className="p-4 hover:bg-neutral-900/50 transition-colors flex items-start justify-between gap-4"
                  >
                    <div className="flex-1 min-w-0 space-y-1.5">
                      {/* Zero-pill quiet metadata line */}
                      <div className="flex items-center gap-2 text-xs text-neutral-400">
                        <span className="capitalize font-medium text-violet-400">
                          {mem.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px] tabular-nums">{dateLabel}</span>
                        {mem.pinned && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-cyan-400 font-medium">Pinned</span>
                          </>
                        )}
                      </div>

                      {isEditing ? (
                        <div className="space-y-2 pt-1">
                          <div className="flex gap-2">
                            <select
                              value={editCategory}
                              onChange={(e) =>
                                setEditCategory(e.target.value as MemoryCategory)
                              }
                              className="px-2 py-1 rounded bg-neutral-950 border border-neutral-800 text-xs text-neutral-200"
                            >
                              <option value="preference">Preference</option>
                              <option value="identity">Identity</option>
                              <option value="project">Project</option>
                              <option value="goal">Goal</option>
                              <option value="fact">Fact</option>
                            </select>
                            <input
                              type="text"
                              maxLength={500}
                              value={editContent}
                              onChange={(e) => setEditContent(e.target.value)}
                              className="flex-1 px-2.5 py-1 rounded bg-neutral-950 border border-violet-500/60 text-xs text-neutral-100 focus:outline-none"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => handleSaveEdit(mem.id)}
                              className="flex items-center gap-1 px-2.5 py-1 rounded bg-violet-600 text-white text-xs font-medium"
                            >
                              <Check className="w-3 h-3" />
                              Save
                            </button>
                            <button
                              onClick={() => setEditingId(null)}
                              className="flex items-center gap-1 px-2.5 py-1 rounded bg-neutral-800 text-neutral-300 text-xs"
                            >
                              <X className="w-3 h-3" />
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-sm text-neutral-200 leading-relaxed">
                          {mem.content}
                        </p>
                      )}
                    </div>

                    {!isEditing && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => onUpdateMemory(mem.id, { pinned: !mem.pinned })}
                          className={`p-1.5 rounded-lg transition-colors ${
                            mem.pinned
                              ? 'text-cyan-400 bg-cyan-950/40'
                              : 'text-neutral-500 hover:text-neutral-200 hover:bg-neutral-800'
                          }`}
                          title={mem.pinned ? 'Unpin memory' : 'Pin memory'}
                        >
                          {mem.pinned ? (
                            <PinOff className="w-3.5 h-3.5" />
                          ) : (
                            <Pin className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          onClick={() => {
                            setEditingId(mem.id);
                            setEditContent(mem.content);
                            setEditCategory(mem.category);
                          }}
                          className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-200 hover:bg-neutral-800 transition-colors"
                          title="Edit memory"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={() => onDeleteMemory(mem.id)}
                          className="p-1.5 rounded-lg text-neutral-500 hover:text-rose-400 hover:bg-neutral-800 transition-colors"
                          title="Forget memory"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
