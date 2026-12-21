export type VibeMode = 'electric' | 'focus' | 'creative' | 'zen' | 'roast';
export type VoiceOption = 'Kore' | 'Puck' | 'Fenrir' | 'Zephyr';
export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';
export type MemoryCategory = 'preference' | 'identity' | 'project' | 'goal' | 'fact';
export type TaskType = 'simple' | 'creative' | 'coding' | 'research' | 'complex';

export interface ImageAttachment {
  data: string;
  mimeType: string;
  previewUrl: string;
}

export interface Citation {
  url: string;
  title?: string;
}

export interface MessageMeta {
  taskType?: TaskType;
  effectiveThinkingLevel?: ThinkingLevel;
  latencyMs?: number;
  ttfbMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
  memoriesInjected?: number;
  memoriesTotal?: number;
  searchApplied?: boolean;
  searchSkippedReason?: string;
  searchFallbackReason?: string;
  dailyUsage?: {
    dateKey: string;
    messages: number;
    tokens: number;
    searches: number;
  };
}

export type AccountPlan = 'free' | 'premium';
export type SubscriptionStatus = 'none' | 'active' | 'trialing' | 'past_due' | 'canceled';

export interface EmailPreferences {
  productUpdates: boolean;
  tipsAndGuides: boolean;
  securityAlerts: boolean;
}

export interface AccountUsage {
  totalMessages: number;
  totalTokens: number;
  totalSearches: number;
  lastActiveAt?: number;
}

export interface DailyUsageSnapshot {
  dateKey: string;
  messages: number;
  tokens: number;
  searches: number;
}

export interface PlanLimits {
  planId: AccountPlan;
  label: string;
  dailyMessages: number;
  dailyTokens: number;
  dailySearches: number;
  maxMemories: number;
}

export interface AccountProfile {
  uid: string;
  fullName: string;
  email: string;
  plan: AccountPlan;
  subscriptionStatus: SubscriptionStatus;
  emailPreferences: EmailPreferences;
  usage: AccountUsage;
  termsAcceptedAt?: number;
  privacyAcceptedAt?: number;
  createdAt: number;
  updatedAt: number;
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
  statusNote?: string;
  modelUsed?: string;
  usedFallback?: boolean;
  failed?: boolean;
  learnedMemories?: string[];
  meta?: MessageMeta;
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
