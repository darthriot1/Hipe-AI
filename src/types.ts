export type VibeMode = 'electric' | 'focus' | 'creative' | 'zen' | 'roast';
export type VoiceOption = 'Kore' | 'Puck' | 'Fenrir' | 'Zephyr';
export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';
export type MemoryCategory = 'preference' | 'identity' | 'project' | 'goal' | 'fact';

export interface ImageAttachment {
  data: string;
  mimeType: string;
  previewUrl: string;
}

export interface Citation {
  url: string;
  title?: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  images?: ImageAttachment[];
  citations?: Citation[];
  timestamp: number;
  mode?: VibeMode;
  audioBase64?: string;
  isStreaming?: boolean;
  isSearching?: boolean;
  learnedMemories?: string[];
}

export interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  summary?: string;
  messageCount?: number;
  createdAt: number;
  updatedAt: number;
  mode: VibeMode;
  enableSearch: boolean;
  messagesLoaded?: boolean;
}

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  content: string;
  sourceSessionId?: string;
  confidence: number;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface UserPreferences {
  displayName: string;
  preferredVibe: VibeMode;
  preferredVoice: VoiceOption;
  preferredThinkingLevel: ThinkingLevel;
  autoSearchEnabled: boolean;
  customInstructions: string;
}

export interface VibeConfig {
  id: VibeMode;
  name: string;
  tagline: string;
  color: string;
  borderAccent: string;
  badgeBg: string;
  iconName: string;
  description: string;
}
