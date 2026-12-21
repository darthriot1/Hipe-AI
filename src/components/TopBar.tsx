import React from 'react';
import { Menu, Plus, Sparkles, Volume2, Globe, Brain } from 'lucide-react';
import { HipeOrb } from './HipeOrb.tsx';
import { VibeMode } from '../types.ts';
import { VIBE_MODES } from '../utils/vibeModes.ts';

interface TopBarProps {
  currentMode: VibeMode;
  onNewChat: () => void;
  onToggleSidebar: () => void;
  enableSearch: boolean;
  onToggleSearch: () => void;
  isSpeaking: boolean;
  onStopSpeech: () => void;
  activeView: 'chat' | 'modes' | 'memory' | 'diagnostics' | 'account';
  setActiveView: (view: 'chat' | 'modes' | 'memory' | 'diagnostics' | 'account') => void;
  memoryCount: number;
}

export const TopBar: React.FC<TopBarProps> = ({
  currentMode,
  onNewChat,
  onToggleSidebar,
  enableSearch,
  onToggleSearch,
  isSpeaking,
  onStopSpeech,
  activeView,
  setActiveView,
  memoryCount,
}) => {
  const currentVibe = VIBE_MODES[currentMode];

  return (
    <header className="h-16 px-4 md:px-6 border-b border-neutral-800 bg-neutral-950/85 backdrop-blur-md sticky top-0 z-30 flex items-center justify-between gap-4 md:gap-8 select-none">
      {/* Zone 1: Single-line Brand Wordmark */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          onClick={onToggleSidebar}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-100 hover:bg-neutral-900 md:hidden transition-colors"
          aria-label="Toggle navigation drawer"
        >
          <Menu className="w-5 h-5" />
        </button>

        <button
          onClick={() => setActiveView('chat')}
          className="flex items-center gap-2.5 cursor-pointer group whitespace-nowrap shrink-0"
        >
          <HipeOrb size="sm" state={isSpeaking ? 'speaking' : 'idle'} showHalo={false} />
          <span className="text-xl font-bold tracking-tight text-neutral-100 group-hover:text-violet-300 transition-colors whitespace-nowrap shrink-0">
            Hipe
          </span>
        </button>
      </div>

      {/* Zone 2: 4 Concise Single-Line Navigation Links */}
      <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-neutral-400">
        <button
          onClick={() => setActiveView('chat')}
          className={`hover:text-neutral-100 transition-colors whitespace-nowrap shrink-0 relative py-1 ${
            activeView === 'chat' ? 'text-neutral-100 font-semibold' : ''
          }`}
        >
          Conversation
          {activeView === 'chat' && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-violet-400 rounded-full" />
          )}
        </button>

        <button
          onClick={() => setActiveView('memory')}
          className={`hover:text-neutral-100 transition-colors whitespace-nowrap shrink-0 relative py-1 flex items-center gap-1.5 ${
            activeView === 'memory' ? 'text-neutral-100 font-semibold' : ''
          }`}
        >
          <Brain className="w-3.5 h-3.5 text-violet-400" />
          <span>Memory ({memoryCount})</span>
          {activeView === 'memory' && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-violet-400 rounded-full" />
          )}
        </button>

        <button
          onClick={() => setActiveView('modes')}
          className={`hover:text-neutral-100 transition-colors whitespace-nowrap shrink-0 relative py-1 flex items-center gap-1.5 ${
            activeView === 'modes' ? 'text-neutral-100 font-semibold' : ''
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-violet-400" />
          <span>{currentVibe.name}</span>
          {activeView === 'modes' && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-violet-400 rounded-full" />
          )}
        </button>

        <button
          onClick={onToggleSearch}
          className={`hover:text-neutral-100 transition-colors whitespace-nowrap shrink-0 relative py-1 flex items-center gap-1.5 ${
            enableSearch ? 'text-cyan-400' : 'text-neutral-400'
          }`}
          title="Toggle real-time Google Search grounding"
        >
          <Globe className="w-3.5 h-3.5" />
          <span>Web Search: {enableSearch ? 'On' : 'Off'}</span>
        </button>
      </nav>

      {/* Zone 3: Primary Action */}
      <div className="flex items-center gap-2 shrink-0">
        {isSpeaking && (
          <button
            onClick={onStopSpeech}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-cyan-300 bg-cyan-950/70 border border-cyan-800 whitespace-nowrap shrink-0"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Stop Audio</span>
          </button>
        )}

        <button
          onClick={onNewChat}
          className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 active:scale-95 rounded-lg shadow-sm shadow-violet-950/60 transition-all whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Chat</span>
        </button>
      </div>
    </header>
  );
};
