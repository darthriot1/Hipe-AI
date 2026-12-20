import { useState, useEffect, useRef } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User as FirebaseUser } from 'firebase/auth';
import { auth, googleProvider } from './firebase.ts';
import {
  DEFAULT_PREFERENCES,
  loadUserProfile,
  saveUserProfile,
  loadMemories,
  createMemory,
  updateMemory,
  deleteMemory,
  loadSessions,
  ensureSessionDoc,
  updateSessionDoc,
  deleteSessionDoc,
  loadSessionMessages,
  createMessageDoc,
  deleteMessageDoc,
} from './services/memoryService.ts';
import { TopBar } from './components/TopBar.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { MessageItem } from './components/MessageItem.tsx';
import { InputBar } from './components/InputBar.tsx';
import { ModesView } from './components/ModesView.tsx';
import { MemoryVaultView } from './components/MemoryVaultView.tsx';
import { HipeOrb } from './components/HipeOrb.tsx';
import {
  ChatSession,
  Message,
  VibeMode,
  VoiceOption,
  ThinkingLevel,
  ImageAttachment,
  MemoryItem,
  MemoryCategory,
  UserPreferences,
} from './types.ts';
import { VIBE_MODES, STARTER_PROMPTS } from './utils/vibeModes.ts';
import { voiceManager } from './utils/audioPlayer.ts';
import { ArrowDown, ShieldAlert, Brain, Globe } from 'lucide-react';

const STORAGE_SESSIONS_KEY = 'hipe_sessions_v2';
const STORAGE_MEMORIES_KEY = 'hipe_memories_v2';
const STORAGE_PREFS_KEY = 'hipe_prefs_v2';

function makeLocalSession(prefs: UserPreferences): ChatSession {
  return {
    id: `session_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: 'New Spark',
    messages: [],
    summary: '',
    messageCount: 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    mode: prefs.preferredVibe || 'electric',
    enableSearch: prefs.autoSearchEnabled ?? true,
    messagesLoaded: true,
  };
}

export default function App() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);

  const [preferences, setPreferences] = useState<UserPreferences>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_PREFS_KEY);
      if (saved) return { ...DEFAULT_PREFERENCES, ...JSON.parse(saved) };
    } catch {
      // ignore
    }
    return DEFAULT_PREFERENCES;
  });

  const [memories, setMemories] = useState<MemoryItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MEMORIES_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [];
  });

  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_SESSIONS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as ChatSession[];
        if (parsed.length > 0) return parsed.map((s) => ({ ...s, messagesLoaded: true }));
      }
    } catch {
      // ignore
    }
    return [makeLocalSession(DEFAULT_PREFERENCES)];
  });

  const [activeSessionId, setActiveSessionId] = useState<string>(() => sessions[0]?.id || '');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeView, setActiveView] = useState<'chat' | 'modes' | 'memory'>('chat');
  const [currentMode, setCurrentMode] = useState<VibeMode>(preferences.preferredVibe);
  const [currentVoice, setCurrentVoice] = useState<VoiceOption>(preferences.preferredVoice);
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>(
    preferences.preferredThinkingLevel
  );
  const [enableSearch, setEnableSearch] = useState<boolean>(preferences.autoSearchEnabled);
  const [isLoading, setIsLoading] = useState(false);

  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [synthesizingMessageId, setSynthesizingMessageId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const memoriesRef = useRef<MemoryItem[]>(memories);
  const preferencesRef = useRef<UserPreferences>(preferences);

  useEffect(() => {
    memoriesRef.current = memories;
  }, [memories]);

  useEffect(() => {
    preferencesRef.current = preferences;
  }, [preferences]);

  // Ensure <html> keeps dark theme class
  useEffect(() => {
    document.documentElement.classList.add('dark');
  }, []);

  // Persist local fallback when signed out
  useEffect(() => {
    if (!authReady || user) return;
    try {
      localStorage.setItem(STORAGE_SESSIONS_KEY, JSON.stringify(sessions));
    } catch (e) {
      console.warn('Failed to save sessions locally:', e);
    }
  }, [sessions, authReady, user]);

  useEffect(() => {
    if (!authReady || user) return;
    try {
      localStorage.setItem(STORAGE_MEMORIES_KEY, JSON.stringify(memories));
    } catch (e) {
      console.warn('Failed to save memories locally:', e);
    }
  }, [memories, authReady, user]);

  useEffect(() => {
    if (!authReady || user) return;
    try {
      localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(preferences));
    } catch (e) {
      console.warn('Failed to save preferences locally:', e);
    }
  }, [preferences, authReady, user]);

  // Firebase Auth listener & Cloud Sync Boot
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);

      if (!firebaseUser) {
        return;
      }

      try {
        const uid = firebaseUser.uid;
        // 1. Load or initialize user profile/preferences
        let cloudPrefs = await loadUserProfile(uid);
        if (!cloudPrefs) {
          cloudPrefs = {
            ...preferencesRef.current,
            displayName: preferencesRef.current.displayName || firebaseUser.displayName || '',
          };
          await saveUserProfile(uid, cloudPrefs);
        }
        setPreferences(cloudPrefs);
        setCurrentMode(cloudPrefs.preferredVibe);
        setCurrentVoice(cloudPrefs.preferredVoice);
        setThinkingLevel(cloudPrefs.preferredThinkingLevel);
        setEnableSearch(cloudPrefs.autoSearchEnabled);

        // 2. Load cloud memories & merge any local-only memories
        const cloudMemories = await loadMemories(uid);
        const existingTexts = new Set(cloudMemories.map((m) => m.content.toLowerCase()));
        const localOnlyMemories = memoriesRef.current.filter(
          (m) => !existingTexts.has(m.content.toLowerCase())
        );

        const newlyCreated: MemoryItem[] = [];
        for (const lm of localOnlyMemories.slice(0, 20)) {
          const created = await createMemory(uid, {
            category: lm.category,
            content: lm.content,
            pinned: lm.pinned,
            confidence: lm.confidence,
          });
          newlyCreated.push(created);
        }
        setMemories([...newlyCreated, ...cloudMemories]);

        // 3. Load cloud sessions
        const cloudSessions = await loadSessions(uid);
        if (cloudSessions.length > 0) {
          const first = cloudSessions[0];
          const firstMsgs = await loadSessionMessages(uid, first.id);
          const hydrated = cloudSessions.map((s, idx) =>
            idx === 0 ? { ...s, messages: firstMsgs, messagesLoaded: true } : s
          );
          setSessions(hydrated);
          setActiveSessionId(first.id);
        } else {
          // Create initial cloud session
          const fresh = makeLocalSession(cloudPrefs);
          await ensureSessionDoc(uid, fresh);
          setSessions([fresh]);
          setActiveSessionId(fresh.id);
        }
      } catch (err: any) {
        console.error('Failed to sync cloud memory:', err);
        setErrorMessage(err?.message || 'Unable to load cloud memory.');
      }
    });

    return unsubscribe;
  }, []);

  const currentSession = sessions.find((s) => s.id === activeSessionId) || sessions[0];

  // Lazy load messages when switching to a cloud session
  const handleSelectSession = async (id: string) => {
    setActiveSessionId(id);
    setActiveView('chat');
    const target = sessions.find((s) => s.id === id);
    if (target) {
      setCurrentMode(target.mode);
      setEnableSearch(target.enableSearch);
    }

    if (user && target && !target.messagesLoaded) {
      try {
        const loadedMsgs = await loadSessionMessages(user.uid, id);
        setSessions((prev) =>
          prev.map((s) =>
            s.id === id ? { ...s, messages: loadedMsgs, messagesLoaded: true } : s
          )
        );
      } catch (err: any) {
        console.error('Failed to load session messages:', err);
        setErrorMessage(err?.message || 'Failed to load messages.');
      }
    }
  };

  // Sign in / out handlers
  const handleSignIn = async () => {
    setAuthLoading(true);
    setErrorMessage(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        setErrorMessage(err?.message || 'Sign in failed.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setAuthLoading(true);
    try {
      await signOut(auth);
      const localFresh = makeLocalSession(DEFAULT_PREFERENCES);
      setSessions([localFresh]);
      setActiveSessionId(localFresh.id);
      setMemories([]);
      setPreferences(DEFAULT_PREFERENCES);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Sign out failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  // Scroll helpers
  const handleScroll = () => {
    if (!scrollContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
    setShowScrollBottom(scrollHeight - scrollTop - clientHeight < 150);
  };

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  };

  useEffect(() => {
    scrollToBottom('smooth');
  }, [currentSession?.messages?.length, isLoading]);

  // Create new session
  const handleNewSession = async () => {
    voiceManager.stop();
    setSpeakingMessageId(null);
    const fresh = makeLocalSession({
      ...preferences,
      preferredVibe: currentMode,
      autoSearchEnabled: enableSearch,
    });
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setActiveView('chat');
    setErrorMessage(null);

    if (user) {
      try {
        await ensureSessionDoc(user.uid, fresh);
      } catch (err: any) {
        setErrorMessage(err?.message || 'Failed to save new session.');
      }
    }
  };

  // Delete session
  const handleDeleteSession = async (id: string) => {
    voiceManager.stop();
    setSpeakingMessageId(null);

    const remaining = sessions.filter((s) => s.id !== id);
    if (remaining.length === 0) {
      const fresh = makeLocalSession(preferences);
      setSessions([fresh]);
      setActiveSessionId(fresh.id);
      if (user) {
        await deleteSessionDoc(user.uid, id);
        await ensureSessionDoc(user.uid, fresh);
      }
    } else {
      setSessions(remaining);
      if (activeSessionId === id) {
        handleSelectSession(remaining[0].id);
      }
      if (user) {
        await deleteSessionDoc(user.uid, id);
      }
    }
  };

  // Rename session
  const handleRenameSession = async (id: string, newTitle: string) => {
    const clean = newTitle.trim().slice(0, 120);
    if (!clean) return;
    setSessions((prev) =>
      prev.map((s) => (s.id === id ? { ...s, title: clean, updatedAt: Date.now() } : s))
    );
    if (user) {
      await updateSessionDoc(user.uid, id, { title: clean });
    }
  };

  // Select or cycle vibe mode
  const handleSelectMode = async (mode: VibeMode) => {
    setCurrentMode(mode);
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSessionId ? { ...s, mode } : s))
    );
    if (user && activeSessionId) {
      await updateSessionDoc(user.uid, activeSessionId, { mode });
    }
  };

  const handleCycleMode = () => {
    const modes: VibeMode[] = ['electric', 'focus', 'creative', 'zen', 'roast'];
    const nextIdx = (modes.indexOf(currentMode) + 1) % modes.length;
    handleSelectMode(modes[nextIdx]);
  };

  // Toggle real-time Google search
  const handleToggleSearch = async () => {
    const nextSearch = !enableSearch;
    setEnableSearch(nextSearch);
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSessionId ? { ...s, enableSearch: nextSearch } : s))
    );
    if (user && activeSessionId) {
      await updateSessionDoc(user.uid, activeSessionId, { enableSearch: nextSearch });
    }
  };

  // Memory CRUD handlers
  const handleAddMemory = async (
    category: MemoryCategory,
    content: string,
    pinned = false,
    sourceSessionId?: string,
    confidence = 0.95
  ): Promise<MemoryItem> => {
    if (user) {
      const created = await createMemory(user.uid, {
        category,
        content,
        pinned,
        sourceSessionId,
        confidence,
      });
      setMemories((prev) => [created, ...prev]);
      return created;
    } else {
      const now = Date.now();
      const localItem: MemoryItem = {
        id: `mem_${now}_${Math.random().toString(36).slice(2, 7)}`,
        category,
        content: content.trim().slice(0, 500),
        sourceSessionId,
        confidence,
        pinned,
        createdAt: now,
        updatedAt: now,
      };
      setMemories((prev) => [localItem, ...prev]);
      return localItem;
    }
  };

  const handleUpdateMemory = async (
    id: string,
    patch: { content?: string; category?: MemoryCategory; pinned?: boolean }
  ) => {
    setMemories((prev) =>
      prev.map((m) => (m.id === id ? { ...m, ...patch, updatedAt: Date.now() } : m))
    );
    if (user) {
      await updateMemory(user.uid, id, patch);
    }
  };

  const handleDeleteMemory = async (id: string) => {
    setMemories((prev) => prev.filter((m) => m.id !== id));
    if (user) {
      await deleteMemory(user.uid, id);
    }
  };

  const handleSavePreferences = async (nextPrefs: UserPreferences) => {
    setPreferences(nextPrefs);
    setCurrentMode(nextPrefs.preferredVibe);
    setCurrentVoice(nextPrefs.preferredVoice);
    setThinkingLevel(nextPrefs.preferredThinkingLevel);
    setEnableSearch(nextPrefs.autoSearchEnabled);
    if (user) {
      await saveUserProfile(user.uid, nextPrefs);
    }
  };

  // Automatic Background Memory & Session Summary Extraction
  const runMemoryExtraction = async (
    sessionId: string,
    assistantMsgId: string,
    userText: string,
    assistantText: string,
    currentSummary: string,
    currentTitle: string,
    currentMsgCount: number
  ) => {
    try {
      const res = await fetch('/api/memory/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          latestUserMessage: userText,
          latestAssistantMessage: assistantText,
          existingMemories: memoriesRef.current.map((m) => ({
            category: m.category,
            content: m.content,
          })),
          currentSummary,
          currentTitle,
        }),
      });

      if (!res.ok) return;
      const data = await res.json();

      const extractedList: Array<{ category: MemoryCategory; content: string; confidence: number }> =
        Array.isArray(data.newMemories) ? data.newMemories : [];

      const existingLower = new Set(memoriesRef.current.map((m) => m.content.toLowerCase()));
      const newlySavedLabels: string[] = [];

      for (const item of extractedList) {
        const text = (item.content || '').trim();
        if (!text || existingLower.has(text.toLowerCase())) continue;
        existingLower.add(text.toLowerCase());
        await handleAddMemory(
          item.category || 'fact',
          text,
          false,
          sessionId,
          item.confidence ?? 0.9
        );
        newlySavedLabels.push(text);
      }

      const nextSummary =
        typeof data.sessionSummary === 'string' && data.sessionSummary.trim()
          ? data.sessionSummary.trim()
          : currentSummary;
      const nextTitle =
        currentTitle === 'New Spark' &&
        typeof data.suggestedTitle === 'string' &&
        data.suggestedTitle.trim()
          ? data.suggestedTitle.trim().slice(0, 120)
          : currentTitle;

      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== sessionId) return s;
          const updatedMsgs =
            newlySavedLabels.length > 0
              ? s.messages.map((m) =>
                  m.id === assistantMsgId ? { ...m, learnedMemories: newlySavedLabels } : m
                )
              : s.messages;
          return {
            ...s,
            title: nextTitle,
            summary: nextSummary,
            messageCount: currentMsgCount,
            messages: updatedMsgs,
          };
        })
      );

      if (user) {
        await updateSessionDoc(user.uid, sessionId, {
          title: nextTitle !== currentTitle ? nextTitle : undefined,
          summary: nextSummary,
          messageCount: currentMsgCount,
        });
      }
    } catch (err) {
      console.warn('Background memory extraction skipped:', err);
    }
  };

  // Send message and stream reply from Hipe backend
  const handleSendMessage = async (text: string, images: ImageAttachment[] = []) => {
    if (!text.trim() && images.length === 0) return;
    if (isLoading || !currentSession) return;

    setErrorMessage(null);
    const targetSessionId = currentSession.id;

    const userMsgId = `msg_${Date.now()}`;
    const userMessage: Message = {
      id: userMsgId,
      role: 'user',
      content: text,
      images: images.length > 0 ? images : undefined,
      timestamp: Date.now(),
    };

    const assistantMsgId = `asst_${Date.now() + 1}`;
    const assistantMessage: Message = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: Date.now() + 1,
      mode: currentMode,
      isStreaming: true,
      isSearching: enableSearch,
    };

    const currentMessages = currentSession.messages || [];
    const isFirstMessage = currentMessages.length === 0;
    const provisionalTitle = isFirstMessage
      ? text.slice(0, 36) + (text.length > 36 ? '...' : '') || 'Visual Inquiry'
      : currentSession.title;

    const newMessages = [...currentMessages, userMessage, assistantMessage];

    setSessions((prev) =>
      prev.map((s) =>
        s.id === targetSessionId
          ? {
              ...s,
              title: provisionalTitle,
              messages: newMessages,
              messageCount: newMessages.length,
              updatedAt: Date.now(),
            }
          : s
      )
    );

    setIsLoading(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Ensure session and user message exist in Firestore
    if (user) {
      try {
        await ensureSessionDoc(user.uid, {
          ...currentSession,
          title: provisionalTitle,
        });
        await createMessageDoc(user.uid, targetSessionId, userMessage);
      } catch (err: any) {
        console.warn('Firestore save user message error:', err);
      }
    }

    try {
      const payloadMessages = [...currentMessages, userMessage].map((m) => ({
        role: m.role,
        content: m.content,
        images: m.images?.map((img) => ({
          data: img.data,
          mimeType: img.mimeType,
        })),
      }));

      // Gather cross-session summaries from other threads
      const otherSummaries = sessions
        .filter((s) => s.id !== targetSessionId && s.summary?.trim())
        .slice(0, 5)
        .map((s) => ({ title: s.title, summary: s.summary || '' }));

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: payloadMessages,
          mode: currentMode,
          enableSearch,
          thinkingLevel,
          memories: memoriesRef.current.map((m) => ({
            category: m.category,
            content: m.content,
            pinned: m.pinned,
          })),
          sessionSummaries: otherSummaries,
          currentSessionSummary: currentSession.summary,
          userPreferences: {
            displayName: preferences.displayName,
            customInstructions: preferences.customInstructions,
          },
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || `Server returned error status ${res.status}`);
      }

      if (!res.body) {
        throw new Error('No response body returned from server.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let streamedContent = '';
      let buffer = '';
      let finalCitations: Message['citations'] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const evt of events) {
          const line = evt.trim();
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.slice(6));
              if (data.type === 'status' && data.status === 'searching') {
                setSessions((prev) =>
                  prev.map((s) => {
                    if (s.id !== targetSessionId) return s;
                    return {
                      ...s,
                      messages: s.messages.map((m) =>
                        m.id === assistantMsgId ? { ...m, isSearching: true } : m
                      ),
                    };
                  })
                );
              } else if (data.type === 'delta' && data.text) {
                streamedContent += data.text;
                setSessions((prev) =>
                  prev.map((s) => {
                    if (s.id !== targetSessionId) return s;
                    return {
                      ...s,
                      messages: s.messages.map((m) =>
                        m.id === assistantMsgId
                          ? { ...m, content: streamedContent, isSearching: false }
                          : m
                      ),
                    };
                  })
                );
              } else if (data.type === 'done') {
                const finalContent = data.fullText || streamedContent;
                finalCitations = data.citations || [];
                setSessions((prev) =>
                  prev.map((s) => {
                    if (s.id !== targetSessionId) return s;
                    return {
                      ...s,
                      messages: s.messages.map((m) =>
                        m.id === assistantMsgId
                          ? {
                              ...m,
                              content: finalContent,
                              citations: finalCitations,
                              isStreaming: false,
                              isSearching: false,
                            }
                          : m
                      ),
                    };
                  })
                );

                // Persist completed assistant message to Firestore
                if (user) {
                  await createMessageDoc(user.uid, targetSessionId, {
                    ...assistantMessage,
                    content: finalContent,
                    citations: finalCitations,
                    isStreaming: false,
                  });
                }

                // Trigger background memory + summary extraction
                runMemoryExtraction(
                  targetSessionId,
                  assistantMsgId,
                  text,
                  finalContent,
                  currentSession.summary || '',
                  currentSession.title,
                  newMessages.length
                );
              } else if (data.type === 'error') {
                throw new Error(data.error);
              }
            } catch (err: any) {
              if (err.message && err.message !== 'Unexpected end of JSON input') {
                console.warn('Error parsing SSE event:', err);
              }
            }
          }
        }
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        setSessions((prev) =>
          prev.map((s) => {
            if (s.id !== targetSessionId) return s;
            return {
              ...s,
              messages: s.messages.map((m) =>
                m.id === assistantMsgId ? { ...m, isStreaming: false, isSearching: false } : m
              ),
            };
          })
        );
      } else {
        console.error('Chat generation error:', err);
        setErrorMessage(err.message || 'Something interrupted Hipe.');
        setSessions((prev) =>
          prev.map((s) => {
            if (s.id !== targetSessionId) return s;
            return {
              ...s,
              messages: s.messages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content:
                        m.content ||
                        `*(Hipe encountered an issue: ${err.message || 'Connection lost'}.)*`,
                      isStreaming: false,
                      isSearching: false,
                    }
                  : m
              ),
            };
          })
        );
      }
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  };

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
  };

  const handleRegenerate = async () => {
    const msgs = currentSession?.messages || [];
    if (msgs.length < 2) return;

    let lastUserIndex = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'user') {
        lastUserIndex = i;
        break;
      }
    }

    if (lastUserIndex === -1) return;

    const userMsg = msgs[lastUserIndex];
    const removedMsgs = msgs.slice(lastUserIndex);
    const truncated = msgs.slice(0, lastUserIndex);

    setSessions((prev) =>
      prev.map((s) => (s.id === activeSessionId ? { ...s, messages: truncated } : s))
    );

    if (user) {
      await Promise.all(
        removedMsgs.map((m) => deleteMessageDoc(user.uid, activeSessionId, m.id))
      );
    }

    handleSendMessage(userMsg.content, userMsg.images || []);
  };

  // Voice playback using Gemini 3.8 Flash Lite TTS
  const handlePlayVoice = async (messageId: string, text: string) => {
    voiceManager.stop();

    const targetMsg = currentSession?.messages.find((m) => m.id === messageId);
    if (targetMsg?.audioBase64) {
      setSpeakingMessageId(messageId);
      voiceManager.playBase64Wav(targetMsg.audioBase64, messageId, () => {
        setSpeakingMessageId(null);
      });
      return;
    }

    setSynthesizingMessageId(messageId);

    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: currentVoice }),
      });

      if (!res.ok) throw new Error('TTS request failed');

      const data = await res.json();
      if (data.audioBase64) {
        setSessions((prev) =>
          prev.map((s) => {
            if (s.id !== activeSessionId) return s;
            return {
              ...s,
              messages: s.messages.map((m) =>
                m.id === messageId ? { ...m, audioBase64: data.audioBase64 } : m
              ),
            };
          })
        );

        setSpeakingMessageId(messageId);
        voiceManager.playBase64Wav(data.audioBase64, messageId, () => {
          setSpeakingMessageId(null);
        });
      }
    } catch (err) {
      console.error('Failed to play voice:', err);
      if ('speechSynthesis' in window) {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.05;
        utterance.onend = () => setSpeakingMessageId(null);
        utterance.onerror = () => setSpeakingMessageId(null);
        setSpeakingMessageId(messageId);
        window.speechSynthesis.speak(utterance);
      }
    } finally {
      setSynthesizingMessageId(null);
    }
  };

  const handleStopVoice = () => {
    voiceManager.stop();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
  };

  const handleExportMarkdown = () => {
    const msgs = currentSession?.messages || [];
    if (msgs.length === 0) return;

    let md = `# ${currentSession.title}\n`;
    md += `*Vibe Mode: ${VIBE_MODES[currentMode].name} · Generated with Hipe AI*\n\n---\n\n`;

    for (const m of msgs) {
      const speaker = m.role === 'user' ? '### User' : `### Hipe (${m.mode || currentMode})`;
      md += `${speaker} (${new Date(m.timestamp).toLocaleTimeString()})\n\n`;
      md += `${m.content}\n\n`;
      if (m.citations && m.citations.length > 0) {
        md += `**Sources:**\n`;
        m.citations.forEach((c) => {
          md += `- [${c.title || c.url}](${c.url})\n`;
        });
        md += `\n`;
      }
      md += `---\n\n`;
    }

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${currentSession.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const currentVibe = VIBE_MODES[currentMode];

  return (
    <div className="flex h-screen overflow-hidden bg-neutral-950 text-neutral-100">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        onNewSession={handleNewSession}
        onDeleteSession={handleDeleteSession}
        onRenameSession={handleRenameSession}
        currentMode={currentMode}
        onSelectMode={handleSelectMode}
        currentVoice={currentVoice}
        onSelectVoice={setCurrentVoice}
        enableSearch={enableSearch}
        onToggleSearch={handleToggleSearch}
        thinkingLevel={thinkingLevel}
        onSelectThinking={setThinkingLevel}
        onExportMarkdown={handleExportMarkdown}
        memoryCount={memories.length}
        onOpenMemoryVault={() => setActiveView('memory')}
        user={user}
        onSignIn={handleSignIn}
      />

      <div className="flex-1 flex flex-col h-full min-w-0 bg-neutral-950/60 relative">
        <TopBar
          currentMode={currentMode}
          onNewChat={handleNewSession}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          enableSearch={enableSearch}
          onToggleSearch={handleToggleSearch}
          isSpeaking={!!speakingMessageId}
          onStopSpeech={handleStopVoice}
          activeView={activeView}
          setActiveView={setActiveView}
          memoryCount={memories.length}
        />

        {activeView === 'modes' ? (
          <ModesView
            currentMode={currentMode}
            onSelectMode={handleSelectMode}
            onBackToChat={() => setActiveView('chat')}
          />
        ) : activeView === 'memory' ? (
          <MemoryVaultView
            user={user}
            authLoading={authLoading}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            memories={memories}
            onAddMemory={async (cat, text, pinned) => {
              await handleAddMemory(cat, text, pinned);
            }}
            onUpdateMemory={handleUpdateMemory}
            onDeleteMemory={handleDeleteMemory}
            preferences={preferences}
            onSavePreferences={handleSavePreferences}
            onBackToChat={() => setActiveView('chat')}
          />
        ) : (
          <div className="flex-1 flex flex-col h-[calc(100vh-64px)] overflow-hidden">
            <div
              ref={scrollContainerRef}
              onScroll={handleScroll}
              className="flex-1 overflow-y-auto px-4 md:px-8 py-6 max-w-4xl w-full mx-auto"
            >
              {errorMessage && (
                <div className="mb-4 p-3 rounded-xl bg-rose-950/40 border border-rose-800/80 text-rose-300 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{errorMessage}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {enableSearch && errorMessage.includes('429') && (
                      <button
                        onClick={() => {
                          handleToggleSearch();
                          setErrorMessage(null);
                        }}
                        className="px-2.5 py-1 rounded bg-rose-900/60 hover:bg-rose-800 text-rose-100 font-medium transition-colors"
                      >
                        Turn Web Search Off
                      </button>
                    )}
                    <button
                      onClick={() => setErrorMessage(null)}
                      className="underline text-rose-400 hover:text-rose-200"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {currentSession?.messages?.length === 0 ? (
                <div className="py-8 md:py-14 text-center max-w-2xl mx-auto space-y-8 animate-in fade-in duration-300">
                  <div className="flex justify-center">
                    <HipeOrb
                      size="xl"
                      state={isLoading ? 'thinking' : 'idle'}
                      onClick={() =>
                        handleSendMessage('Hey Hipe! What do you remember about me so far?')
                      }
                    />
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center justify-center gap-2 text-xs text-neutral-400">
                      <span className="text-violet-400 font-medium">{currentVibe.name}</span>
                      <span aria-hidden="true">·</span>
                      <span className="flex items-center gap-1 text-cyan-400">
                        <Globe className="w-3 h-3" />
                        Real-Time Google Search {enableSearch ? 'Active' : 'Off'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <button
                        onClick={() => setActiveView('memory')}
                        className="flex items-center gap-1 text-neutral-300 hover:text-violet-300 transition-colors"
                      >
                        <Brain className="w-3 h-3 text-violet-400" />
                        {memories.length} Memories Loaded
                      </button>
                    </div>

                    <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-neutral-100 text-balance">
                      {preferences.displayName
                        ? `Welcome back, ${preferences.displayName}.`
                        : "I'm Hipe. Let's build brilliance."}
                    </h1>

                    <p className="text-sm md:text-base text-neutral-400 leading-relaxed max-w-lg mx-auto">
                      Persistent memory across sessions, real-time Google Search grounding, voice synthesis, and adaptive cognitive vibes.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left pt-2">
                    {STARTER_PROMPTS.slice(0, 4).map((item, idx) => (
                      <div
                        key={idx}
                        onClick={() => {
                          handleSelectMode(item.mode);
                          handleSendMessage(item.prompt);
                        }}
                        className="p-3.5 rounded-xl bg-neutral-900/60 hover:bg-neutral-900 border border-neutral-800 hover:border-violet-500/50 transition-all cursor-pointer group shadow-sm flex flex-col justify-between"
                      >
                        <div className="space-y-1">
                          <span className="text-[11px] font-semibold text-violet-400">
                            {item.category}
                          </span>
                          <h2 className="text-xs font-bold text-neutral-200 group-hover:text-white transition-colors">
                            {item.title}
                          </h2>
                          <p className="text-xs text-neutral-400 line-clamp-2 leading-relaxed">
                            {item.prompt}
                          </p>
                        </div>
                        <div className="mt-3 flex items-center justify-between text-[10px] text-neutral-500">
                          <span>{VIBE_MODES[item.mode].name}</span>
                          <span className="text-violet-400 group-hover:translate-x-0.5 transition-transform">
                            Try ↵
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-2 pb-6">
                  {currentSession.messages.map((message, idx) => {
                    const isLatest = idx === currentSession.messages.length - 1;
                    return (
                      <MessageItem
                        key={message.id}
                        message={message}
                        isLatest={isLatest && message.role === 'assistant'}
                        onRegenerate={handleRegenerate}
                        voice={currentVoice}
                        isPlaying={speakingMessageId === message.id}
                        onPlayVoice={handlePlayVoice}
                        onStopVoice={handleStopVoice}
                        isSynthesizingVoice={synthesizingMessageId === message.id}
                      />
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            {showScrollBottom && (
              <button
                onClick={() => scrollToBottom('smooth')}
                className="absolute right-8 bottom-24 p-2 rounded-full bg-neutral-900 border border-neutral-700 text-neutral-300 hover:text-white shadow-lg hover:scale-105 transition-all z-20"
                aria-label="Scroll to bottom"
              >
                <ArrowDown className="w-4 h-4" />
              </button>
            )}

            <InputBar
              onSendMessage={handleSendMessage}
              isLoading={isLoading}
              onStopGeneration={handleStopGeneration}
              currentMode={currentMode}
              onCycleMode={handleCycleMode}
              enableSearch={enableSearch}
              onToggleSearch={handleToggleSearch}
            />
          </div>
        )}
      </div>
    </div>
  );
}
