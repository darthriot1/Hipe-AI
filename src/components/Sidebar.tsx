import React, { useState } from 'react';
import {
  Plus,
  MessageSquare,
  Trash2,
  Edit2,
  Check,
  X,
  Volume2,
  Sparkles,
  Download,
  Search,
  Globe,
  Sliders,
  Brain,
  LogIn,
  User,
  Activity,
} from 'lucide-react';
import { User as FirebaseUser } from 'firebase/auth';
import { ChatSession, VibeMode, VoiceOption, ThinkingLevel } from '../types.ts';
import { VIBE_MODES } from '../utils/vibeModes.ts';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  sessions: ChatSession[];
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onDeleteSession: (id: string) => void;
  onRenameSession: (id: string, newTitle: string) => void;
  currentMode: VibeMode;
  onSelectMode: (mode: VibeMode) => void;
  currentVoice: VoiceOption;
  onSelectVoice: (voice: VoiceOption) => void;
  enableSearch: boolean;
  onToggleSearch: () => void;
  thinkingLevel: ThinkingLevel;
  onSelectThinking: (level: ThinkingLevel) => void;
  onExportMarkdown: () => void;
  memoryCount: number;
  onOpenMemoryVault: () => void;
  onOpenDiagnostics?: () => void;
  onOpenAccountSettings?: () => void;
  user: FirebaseUser | null;
  onSignIn: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onRenameSession,
  currentMode,
  onSelectMode,
  currentVoice,
  onSelectVoice,
  enableSearch,
  onToggleSearch,
  thinkingLevel,
  onSelectThinking,
  onExportMarkdown,
  memoryCount,
  onOpenMemoryVault,
  onOpenDiagnostics,
  onOpenAccountSettings,
  user,
  onSignIn,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredSessions = sessions.filter((s) =>
    s.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const startEditing = (s: ChatSession, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(s.id);
    setEditTitle(s.title);
  };

  const saveEditing = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (editTitle.trim()) {
      onRenameSession(id, editTitle.trim());
    }
    setEditingId(null);
  };

  const cancelEditing = (e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(null);
  };

  const voices: VoiceOption[] = ['Kore', 'Puck', 'Fenrir', 'Zephyr'];
  const thinkingLevels: Array<{ id: ThinkingLevel; label: string; desc: string }> = [
    { id: 'minimal', label: 'Minimal', desc: 'Fastest replies' },
    { id: 'low', label: 'Balanced', desc: 'Default speed & reasoning' },
    { id: 'medium', label: 'In-Depth', desc: 'Deeper analysis' },
    { id: 'high', label: 'Max', desc: 'Full architectural logic' },
  ];

  return (
    <>
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-neutral-950/80 backdrop-blur-sm z-40 md:hidden"
        />
      )}

      <aside
        className={`fixed md:static inset-y-0 left-0 z-50 w-72 bg-neutral-950 border-r border-neutral-800 flex flex-col transition-transform duration-300 ease-in-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        {/* Top: New Chat & Memory Vault Shortcut */}
        <div className="p-4 border-b border-neutral-800 space-y-2.5">
          <button
            onClick={() => {
              onNewSession();
              if (window.innerWidth < 768) onClose();
            }}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-sm font-medium text-neutral-100 transition-all hover:border-violet-500/40 group"
          >
            <Plus className="w-4 h-4 text-violet-400 group-hover:scale-110 transition-transform" />
            <span>New Chat</span>
          </button>

          <button
            onClick={() => {
              onOpenMemoryVault();
              if (window.innerWidth < 768) onClose();
            }}
            className="w-full flex items-center justify-between py-2 px-3 rounded-lg bg-neutral-900/50 hover:bg-neutral-900 border border-neutral-800/80 text-xs font-medium text-neutral-300 hover:text-neutral-100 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Brain className="w-3.5 h-3.5 text-violet-400" />
              <span>Memory Vault</span>
            </span>
            <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
              {memoryCount} saved
            </span>
          </button>

          {sessions.length > 3 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
              <input
                type="text"
                placeholder="Search threads..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-neutral-900/60 border border-neutral-800/80 rounded-md text-xs text-neutral-200 placeholder:text-neutral-500 focus:outline-none focus:border-violet-500/50"
              />
            </div>
          )}
        </div>

        {/* Middle: Conversations list */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          <div className="px-2 py-1 text-[11px] font-medium text-neutral-500">
            Recent Threads ({filteredSessions.length})
          </div>

          {filteredSessions.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-neutral-500">
              {searchQuery ? 'No matching threads found.' : 'No conversations yet.'}
            </div>
          ) : (
            filteredSessions.map((session) => {
              const isActive = session.id === activeSessionId;
              const isEdit = editingId === session.id;

              return (
                <div
                  key={session.id}
                  onClick={() => {
                    onSelectSession(session.id);
                    if (window.innerWidth < 768) onClose();
                  }}
                  className={`group relative flex items-center justify-between px-3 py-2 rounded-lg text-xs cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-violet-950/40 text-violet-200 border border-violet-500/30'
                      : 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-900/60'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1 pr-2">
                    <MessageSquare
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isActive ? 'text-violet-400' : 'text-neutral-500'
                      }`}
                    />
                    {isEdit ? (
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="bg-neutral-900 text-neutral-100 px-1 py-0.5 rounded text-xs w-full border border-violet-500/50 focus:outline-none"
                        autoFocus
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveEditing(session.id, e as any);
                          if (e.key === 'Escape') cancelEditing(e as any);
                        }}
                      />
                    ) : (
                      <span className="truncate">{session.title}</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    {isEdit ? (
                      <>
                        <button
                          onClick={(e) => saveEditing(session.id, e)}
                          className="p-1 hover:text-emerald-400 text-neutral-400"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                        <button
                          onClick={cancelEditing}
                          className="p-1 hover:text-rose-400 text-neutral-400"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={(e) => startEditing(session, e)}
                          className="p-1 hover:text-neutral-200 text-neutral-500"
                          title="Rename"
                        >
                          <Edit2 className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSession(session.id);
                          }}
                          className="p-1 hover:text-rose-400 text-neutral-500"
                          title="Delete"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Panel: Personality Vibe, Voice, Reasoning, Search & Account */}
        <div className="p-3 border-t border-neutral-800 bg-neutral-950/90 space-y-3">
          {/* Vibe Selector */}
          <div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-neutral-400 mb-1.5">
              <span className="flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-violet-400" />
                Vibe Mode
              </span>
              <span className="text-[10px] text-violet-400 font-mono">
                {VIBE_MODES[currentMode].name}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {(Object.keys(VIBE_MODES) as VibeMode[]).map((modeKey) => {
                const vibe = VIBE_MODES[modeKey];
                const isSelected = currentMode === modeKey;
                return (
                  <button
                    key={modeKey}
                    onClick={() => onSelectMode(modeKey)}
                    title={`${vibe.name}: ${vibe.tagline}`}
                    className={`py-1.5 px-1 rounded text-[10px] font-medium text-center truncate transition-all ${
                      isSelected
                        ? 'bg-violet-600 text-white font-semibold shadow-sm'
                        : 'bg-neutral-900 text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800'
                    }`}
                  >
                    {vibe.name.split(' ')[0]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Voice Output Selection */}
          <div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-neutral-400 mb-1.5">
              <span className="flex items-center gap-1">
                <Volume2 className="w-3 h-3 text-cyan-400" />
                Voice Tone
              </span>
              <span className="text-[10px] text-cyan-400 font-mono">{currentVoice}</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {voices.map((v) => (
                <button
                  key={v}
                  onClick={() => onSelectVoice(v)}
                  className={`py-1 rounded text-[10px] text-center transition-colors ${
                    currentVoice === v
                      ? 'bg-cyan-950 text-cyan-300 border border-cyan-700/60 font-semibold'
                      : 'bg-neutral-900 text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          {/* Thinking Level */}
          <div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-neutral-400 mb-1.5">
              <span className="flex items-center gap-1">
                <Sliders className="w-3 h-3 text-indigo-400" />
                Reasoning
              </span>
              <span className="text-[10px] text-indigo-400 font-mono">{thinkingLevel}</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {thinkingLevels.map((t) => (
                <button
                  key={t.id}
                  onClick={() => onSelectThinking(t.id)}
                  title={`${t.label}: ${t.desc}`}
                  className={`py-1 rounded text-[10px] text-center transition-colors ${
                    thinkingLevel === t.id
                      ? 'bg-indigo-950 text-indigo-300 border border-indigo-700/60 font-semibold'
                      : 'bg-neutral-900 text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Web Grounding & Export buttons */}
          <div className="flex items-center gap-2 pt-1">
            <button
              onClick={onToggleSearch}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded text-[11px] font-medium border transition-colors ${
                enableSearch
                  ? 'bg-cyan-950/50 text-cyan-300 border-cyan-800'
                  : 'bg-neutral-900 text-neutral-400 border-neutral-800 hover:text-neutral-200'
              }`}
            >
              <Globe className="w-3 h-3" />
              <span>Web Search</span>
            </button>

            <button
              onClick={onExportMarkdown}
              className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded text-[11px] font-medium bg-neutral-900 text-neutral-400 border border-neutral-800 hover:text-neutral-200 transition-colors"
              title="Export thread as Markdown file"
            >
              <Download className="w-3 h-3" />
              <span>Export</span>
            </button>

            {onOpenDiagnostics && (
              <button
                onClick={() => {
                  onOpenDiagnostics();
                  if (window.innerWidth < 768) onClose();
                }}
                className="flex items-center justify-center gap-1 py-1.5 px-2 rounded text-[11px] font-medium bg-neutral-900 text-neutral-400 border border-neutral-800 hover:text-cyan-300 hover:border-cyan-800/60 transition-colors"
                title="View backend health, latency, and token diagnostics"
              >
                <Activity className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Cloud Sync / Google Sign In */}
          <div className="pt-2 border-t border-neutral-800/80">
            {user ? (
              <button
                onClick={() => {
                  if (onOpenAccountSettings) {
                    onOpenAccountSettings();
                  } else {
                    onOpenMemoryVault();
                  }
                  if (window.innerWidth < 768) onClose();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg hover:bg-neutral-900 text-left transition-colors"
                title="Open Account Settings"
              >
                <div className="w-6 h-6 rounded-full bg-neutral-800 overflow-hidden shrink-0 flex items-center justify-center">
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'User'}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <User className="w-3.5 h-3.5 text-violet-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-neutral-200 truncate">
                    {user.displayName || user.email}
                  </div>
                  <div className="text-[10px] text-neutral-500">Account Settings · Free Plan</div>
                </div>
              </button>
            ) : (
              <button
                onClick={onSignIn}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-200 transition-colors"
              >
                <LogIn className="w-3.5 h-3.5 text-violet-400" />
                <span>Sign in to sync memory</span>
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  );
};
