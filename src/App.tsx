import { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import { auth, googleProvider } from './firebase.ts';
import {
  DEFAULT_PREFERENCES,
  clearMemoryServiceCache,
  loadAccountProfile,
  initializeUserWorkspace,
  saveUserProfile,
  recordAccountUsage,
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
import { HipeOrb } from './components/HipeOrb.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { AuthPage } from './components/AuthPage.tsx';
import type { AuthViewMode } from './components/AuthPage.tsx';
import { LegalModal } from './components/LegalModal.tsx';
import { authFetch } from './utils/authFetch.ts';
import {
  AccountProfile,
  ChatSession,
  EmailPreferences,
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
import { isDuplicateMemoryContent, shouldTriggerMemoryExtraction } from './utils/memoryUtils.ts';
import { ArrowDown, ShieldAlert, Brain, Globe, Loader2, MailWarning, RefreshCw } from 'lucide-react';

const ModesView = lazy(() =>
  import('./components/ModesView.tsx').then((m) => ({ default: m.ModesView }))
);
const MemoryVaultView = lazy(() =>
  import('./components/MemoryVaultView.tsx').then((m) => ({ default: m.MemoryVaultView }))
);
const DiagnosticsView = lazy(() =>
  import('./components/DiagnosticsView.tsx').then((m) => ({ default: m.DiagnosticsView }))
);
const AccountSettingsView = lazy(() =>
  import('./components/AccountSettingsView.tsx').then((m) => ({ default: m.AccountSettingsView }))
);

const STORAGE_SESSIONS_KEY = 'hipe_sessions_v2';
const STORAGE_MEMORIES_KEY = 'hipe_memories_v2';
const STORAGE_PREFS_KEY = 'hipe_prefs_v2';

function mapAuthError(err: any, fallback: string): string {
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  if (code === 'auth/operation-not-allowed' || msg.includes('PASSWORD_LOGIN_DISABLED')) {
    return 'Email & password sign-in is not yet enabled in Firebase Authentication for this project. Enable the Email/Password provider in Firebase Console (Authentication → Sign-in method), or use Continue with Google right now.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Please sign in or reset your password.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Incorrect email or password. Please try again or reset your password.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/weak-password') {
    return 'Password is too weak. Use at least 8 characters with uppercase, lowercase, a number, and a symbol.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a few minutes before trying again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error. Please check your connection and try again.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Popup was blocked by your browser. Allow popups for this site and try again.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Sign-in popup was cancelled because another sign-in request started.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'An account already exists with this email using a different sign-in method.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This preview domain is not authorized for Google Sign-In in Firebase Console yet.';
  }
  return msg || fallback;
}

function getInitialUnauthRoute(): 'landing' | AuthViewMode {
  if (typeof window === 'undefined') return 'landing';
  const path = window.location.pathname.toLowerCase();
  if (path === '/signup' || path === '/register') return 'signup';
  if (path === '/login' || path === '/signin') return 'login';
  if (path === '/reset-password' || path === '/forgot-password') return 'forgot';
  return 'landing';
}

function clearLocalWorkspaceStorage() {
  try {
    localStorage.removeItem(STORAGE_SESSIONS_KEY);
    localStorage.removeItem(STORAGE_MEMORIES_KEY);
    localStorage.removeItem(STORAGE_PREFS_KEY);
  } catch {
    // ignore storage access issues
  }
}

function formatAppError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed?.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
      if (typeof parsed?.error?.message === 'string' && parsed.error.message.trim()) {
        return parsed.error.message.trim();
      }
      if (typeof parsed?.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim();
      }
    } catch {
      // fall through to raw text
    }
  }
  return trimmed;
}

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
    enableSearch: prefs.autoSearchEnabled ?? false,
    messagesLoaded: true,
  };
}

export default function App() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [accountProfile, setAccountProfile] = useState<AccountProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [unauthRoute, setUnauthRoute] = useState<'landing' | AuthViewMode>(() => getInitialUnauthRoute());
  const [legalDoc, setLegalDoc] = useState<'terms' | 'privacy' | null>(null);
  const [verifyBannerNote, setVerifyBannerNote] = useState<string | null>(null);
  const [verifyBannerBusy, setVerifyBannerBusy] = useState(false);
  const [emailVerifiedState, setEmailVerifiedState] = useState(false);
  const [workspaceHydrating, setWorkspaceHydrating] = useState(false);

  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [sessions, setSessions] = useState<ChatSession[]>(() => [makeLocalSession(DEFAULT_PREFERENCES)]);

  const [activeSessionId, setActiveSessionId] = useState<string>(() => sessions[0]?.id || '');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeView, setActiveView] = useState<'chat' | 'modes' | 'memory' | 'diagnostics' | 'account'>('chat');
  const [currentMode, setCurrentMode] = useState<VibeMode>(DEFAULT_PREFERENCES.preferredVibe);
  const [currentVoice, setCurrentVoice] = useState<VoiceOption>(DEFAULT_PREFERENCES.preferredVoice);
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>(
    DEFAULT_PREFERENCES.preferredThinkingLevel
  );
  const [enableSearch, setEnableSearch] = useState<boolean>(DEFAULT_PREFERENCES.autoSearchEnabled);
  const [isLoading, setIsLoading] = useState(false);

  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [synthesizingMessageId, setSynthesizingMessageId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failedRequest, setFailedRequest] = useState<{
    text: string;
    images: ImageAttachment[];
    mode: VibeMode;
    searchUsed: boolean;
    sessionId: string;
    userMessage: Message;
    assistantMsgId: string;
    isQuota429: boolean;
    isRetryable: boolean;
  } | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const activeRequestIdRef = useRef<string | null>(null);
  const activeUidRef = useRef<string | null>(null);
  const pendingSignupNameRef = useRef<string | null>(null);
  const memoriesRef = useRef<MemoryItem[]>(memories);
  const preferencesRef = useRef<UserPreferences>(preferences);
  const accountProfileRef = useRef<AccountProfile | null>(accountProfile);

  useEffect(() => {
    memoriesRef.current = memories;
  }, [memories]);

  useEffect(() => {
    preferencesRef.current = preferences;
  }, [preferences]);

  useEffect(() => {
    accountProfileRef.current = accountProfile;
  }, [accountProfile]);

  const navigateUnauth = useCallback((route: 'landing' | AuthViewMode) => {
    setUnauthRoute(route);
    setAuthError(null);
    const pathMap: Record<'landing' | AuthViewMode, string> = {
      landing: '/',
      signup: '/signup',
      login: '/login',
      forgot: '/reset-password',
    };
    const nextPath = pathMap[route];
    if (window.location.pathname !== nextPath) {
      window.history.pushState({ route }, '', nextPath);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setUnauthRoute(getInitialUnauthRoute());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Ensure <html> keeps dark theme class
  useEffect(() => {
    document.documentElement.classList.add('dark');
  }, []);

  const resetWorkspaceState = useCallback(() => {
    abortControllerRef.current?.abort();
    inFlightRef.current = false;
    activeRequestIdRef.current = null;
    voiceManager.stop();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    clearMemoryServiceCache();
    clearLocalWorkspaceStorage();
    const fresh = makeLocalSession(DEFAULT_PREFERENCES);
    setSessions([fresh]);
    setActiveSessionId(fresh.id);
    setMemories([]);
    setPreferences(DEFAULT_PREFERENCES);
    setAccountProfile(null);
    setCurrentMode(DEFAULT_PREFERENCES.preferredVibe);
    setCurrentVoice(DEFAULT_PREFERENCES.preferredVoice);
    setThinkingLevel(DEFAULT_PREFERENCES.preferredThinkingLevel);
    setEnableSearch(DEFAULT_PREFERENCES.autoSearchEnabled);
    setSpeakingMessageId(null);
    setSynthesizingMessageId(null);
    setIsLoading(false);
    setFailedRequest(null);
    setErrorMessage(null);
    setVerifyBannerNote(null);
    setActiveView('chat');
  }, []);

  // Firebase Auth listener & Strictly Isolated Cloud Workspace Sync
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      const prevUid = activeUidRef.current;

      if (!firebaseUser) {
        if (prevUid !== null) {
          resetWorkspaceState();
        }
        activeUidRef.current = null;
        setUser(null);
        setEmailVerifiedState(false);
        setWorkspaceHydrating(false);
        setAuthReady(true);
        return;
      }

      // If switching directly from one account to another, wipe all cached state first
      if (prevUid && prevUid !== firebaseUser.uid) {
        resetWorkspaceState();
      } else {
        clearMemoryServiceCache(firebaseUser.uid);
        clearLocalWorkspaceStorage();
      }

      activeUidRef.current = firebaseUser.uid;
      setUser(firebaseUser);
      setEmailVerifiedState(Boolean(firebaseUser.emailVerified));
      setAuthReady(true);
      setWorkspaceHydrating(true);
      setErrorMessage(null);

      // Update URL cleanly into workspace after login/signup
      if (
        window.location.pathname === '/login' ||
        window.location.pathname === '/signin' ||
        window.location.pathname === '/signup' ||
        window.location.pathname === '/register' ||
        window.location.pathname === '/reset-password'
      ) {
        window.history.replaceState({}, '', '/');
      }

      try {
        const uid = firebaseUser.uid;
        const loaded = await loadAccountProfile(uid);

        // Guard against race if user switched accounts mid-flight
        if (activeUidRef.current !== uid) return;

        let cloudPrefs: UserPreferences;
        let cloudAccount: AccountProfile;

        if (!loaded) {
          const fullName =
            pendingSignupNameRef.current ||
            firebaseUser.displayName ||
            (firebaseUser.email ? firebaseUser.email.split('@')[0] : 'Friend');
          const wasSignup = Boolean(pendingSignupNameRef.current);
          pendingSignupNameRef.current = null;
          const initialized = await initializeUserWorkspace(uid, {
            fullName,
            email: firebaseUser.email || '',
            acceptedTerms: wasSignup,
          });
          cloudPrefs = initialized.preferences;
          cloudAccount = initialized.account;
        } else {
          cloudPrefs = loaded.preferences;
          cloudAccount = loaded.account;
        }

        if (activeUidRef.current !== uid) return;

        setPreferences(cloudPrefs);
        setAccountProfile(cloudAccount);
        setCurrentMode(cloudPrefs.preferredVibe);
        setCurrentVoice(cloudPrefs.preferredVoice);
        setThinkingLevel(cloudPrefs.preferredThinkingLevel);
        setEnableSearch(cloudPrefs.autoSearchEnabled);

        // Strictly load ONLY this authenticated user's cloud memories (never merge local leftovers)
        const cloudMemories = await loadMemories(uid);
        if (activeUidRef.current !== uid) return;
        setMemories(cloudMemories);

        // Strictly load ONLY this authenticated user's cloud sessions
        const cloudSessions = await loadSessions(uid);
        if (activeUidRef.current !== uid) return;

        if (cloudSessions.length > 0) {
          const first = cloudSessions[0];
          const firstMsgs = await loadSessionMessages(uid, first.id);
          if (activeUidRef.current !== uid) return;
          const hydrated = cloudSessions.map((s, idx) =>
            idx === 0 ? { ...s, messages: firstMsgs, messagesLoaded: true } : s
          );
          setSessions(hydrated);
          setActiveSessionId(first.id);
        } else {
          const fresh = makeLocalSession(cloudPrefs);
          await ensureSessionDoc(uid, fresh);
          if (activeUidRef.current !== uid) return;
          setSessions([fresh]);
          setActiveSessionId(fresh.id);
        }
      } catch (err: any) {
        if (activeUidRef.current === firebaseUser.uid) {
          console.error('Failed to sync user workspace:', err);
          setErrorMessage(formatAppError(err, 'Unable to load your workspace.'));
        }
      } finally {
        if (activeUidRef.current === firebaseUser.uid) {
          setWorkspaceHydrating(false);
        }
      }
    });

    return unsubscribe;
  }, [resetWorkspaceState]);

  const currentSession = sessions.find((s) => s.id === activeSessionId) || sessions[0];

  // Lazy load messages when switching to a cloud session
  const handleSelectSession = async (id: string) => {
    setActiveSessionId(id);
    setActiveView('chat');
    setFailedRequest(null);
    setErrorMessage(null);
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
        setErrorMessage(formatAppError(err, 'Failed to load messages.'));
      }
    }
  };

  // Auth handlers: Google, Email Sign Up, Email Sign In, Password Reset, Sign Out
  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    setErrorMessage(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      if (err?.code !== 'auth/popup-closed-by-user') {
        const msg = mapAuthError(err, 'Sign in failed.');
        setAuthError(msg);
        setErrorMessage(msg);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailSignUp = async (input: { fullName: string; email: string; password: string }) => {
    setAuthLoading(true);
    setAuthError(null);
    pendingSignupNameRef.current = input.fullName.trim();
    try {
      const cred = await createUserWithEmailAndPassword(auth, input.email, input.password);
      await updateProfile(cred.user, { displayName: input.fullName.trim() }).catch(() => {});
      await sendEmailVerification(cred.user).catch(() => {});
    } catch (err: any) {
      pendingSignupNameRef.current = null;
      const msg = mapAuthError(err, 'Could not create your account.');
      setAuthError(msg);
      throw err;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailSignIn = async (input: { email: string; password: string }) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, input.email, input.password);
    } catch (err: any) {
      const msg = mapAuthError(err, 'Could not sign in.');
      setAuthError(msg);
      throw err;
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordReset = async (email: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, email);
    } catch (err: any) {
      const msg = mapAuthError(err, 'Could not send reset email.');
      setAuthError(msg);
      throw err;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setAuthLoading(true);
    try {
      await signOut(auth);
      resetWorkspaceState();
      navigateUnauth('landing');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Sign out failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResendBannerVerification = async () => {
    if (!auth.currentUser) return;
    setVerifyBannerBusy(true);
    setVerifyBannerNote(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setVerifyBannerNote('Verification email sent. Check your inbox.');
    } catch (err: any) {
      setVerifyBannerNote(mapAuthError(err, 'Could not send verification email.'));
    } finally {
      setVerifyBannerBusy(false);
    }
  };

  const handleRefreshBannerVerification = async () => {
    if (!auth.currentUser) return;
    setVerifyBannerBusy(true);
    setVerifyBannerNote(null);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      const verified = Boolean(auth.currentUser.emailVerified);
      setEmailVerifiedState(verified);
      setVerifyBannerNote(verified ? 'Email verified.' : 'Not verified yet — click the link in your email first.');
    } catch {
      setVerifyBannerNote('Could not check verification status.');
    } finally {
      setVerifyBannerBusy(false);
    }
  };

  // Scroll helpers
  const handleScroll = () => {
    if (!scrollContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
    setShowScrollBottom(scrollHeight - scrollTop - clientHeight > 150);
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
    setFailedRequest(null);

    if (user) {
      try {
        await ensureSessionDoc(user.uid, fresh);
      } catch (err: any) {
        setErrorMessage(formatAppError(err, 'Failed to save new session.'));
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
        try {
          await deleteSessionDoc(user.uid, id);
          await ensureSessionDoc(user.uid, fresh);
        } catch (err: any) {
          setErrorMessage(formatAppError(err, 'Failed to delete session from cloud.'));
        }
      }
    } else {
      setSessions(remaining);
      if (activeSessionId === id) {
        handleSelectSession(remaining[0].id);
      }
      if (user) {
        try {
          await deleteSessionDoc(user.uid, id);
        } catch (err: any) {
          setErrorMessage(formatAppError(err, 'Failed to delete session from cloud.'));
        }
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
      try {
        await updateSessionDoc(user.uid, id, { title: clean });
      } catch (err: any) {
        setErrorMessage(formatAppError(err, 'Failed to rename session.'));
      }
    }
  };

  // Select or cycle vibe mode
  const handleSelectMode = async (mode: VibeMode) => {
    setCurrentMode(mode);
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSessionId ? { ...s, mode } : s))
    );
    if (user && activeSessionId) {
      try {
        await updateSessionDoc(user.uid, activeSessionId, { mode });
      } catch (err: any) {
        setErrorMessage(formatAppError(err, 'Failed to update session vibe mode.'));
      }
    }
  };

  const handleCycleMode = () => {
    const modes: VibeMode[] = ['electric', 'focus', 'creative', 'zen', 'roast'];
    const nextIdx = (modes.indexOf(currentMode) + 1) % modes.length;
    handleSelectMode(modes[nextIdx]);
  };

  // Toggle real-time Google search
  const handleToggleSearch = async (forceValue?: boolean) => {
    const nextSearch = typeof forceValue === 'boolean' ? forceValue : !enableSearch;
    setEnableSearch(nextSearch);
    setSessions((prev) =>
      prev.map((s) => (s.id === activeSessionId ? { ...s, enableSearch: nextSearch } : s))
    );
    if (user && activeSessionId) {
      try {
        await updateSessionDoc(user.uid, activeSessionId, { enableSearch: nextSearch });
      } catch (err: any) {
        setErrorMessage(formatAppError(err, 'Failed to save Web Search preference.'));
      }
    }
  };

  const handleDisableSearchEverywhere = async () => {
    const nextPrefs = { ...preferencesRef.current, autoSearchEnabled: false };
    setPreferences(nextPrefs);
    await handleToggleSearch(false);
    if (user) {
      try {
        await saveUserProfile(user.uid, nextPrefs);
      } catch (err: any) {
        setErrorMessage(formatAppError(err, 'Failed to save Web Search default.'));
      }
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
    const clean = content.trim().slice(0, 500);
    const existingDuplicate = memoriesRef.current.find((m) =>
      isDuplicateMemoryContent(clean, [m.content])
    );
    if (existingDuplicate) {
      return existingDuplicate;
    }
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
      try {
        await updateMemory(user.uid, id, patch);
      } catch (err: any) {
        setErrorMessage(formatAppError(err, 'Failed to update memory.'));
      }
    }
  };

  const handleDeleteMemory = async (id: string) => {
    setMemories((prev) => prev.filter((m) => m.id !== id));
    if (user) {
      try {
        await deleteMemory(user.uid, id);
      } catch (err: any) {
        setErrorMessage(formatAppError(err, 'Failed to delete memory.'));
      }
    }
  };

  const handleSavePreferences = async (nextPrefs: UserPreferences) => {
    setPreferences(nextPrefs);
    setCurrentMode(nextPrefs.preferredVibe);
    setCurrentVoice(nextPrefs.preferredVoice);
    setThinkingLevel(nextPrefs.preferredThinkingLevel);
    setEnableSearch(nextPrefs.autoSearchEnabled);
    if (user) {
      try {
        await saveUserProfile(user.uid, nextPrefs);
      } catch (err: any) {
        setErrorMessage(formatAppError(err, 'Failed to save preferences.'));
      }
    }
  };

  // Automatic Background Memory & Session Summary Extraction (gated & deduplicated to save API calls)
  const runMemoryExtraction = async (
    sessionId: string,
    assistantMsgId: string,
    userText: string,
    assistantText: string,
    currentSummary: string,
    currentTitle: string,
    currentMsgCount: number
  ) => {
    if (!shouldTriggerMemoryExtraction(userText, currentTitle, currentMsgCount)) {
      return;
    }

    try {
      const res = await authFetch('/api/memory/extract', {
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
          messageCount: currentMsgCount,
        }),
      });

      if (!res.ok) return;
      const data = await res.json();
      if (data.skipped) return;

      const extractedList: Array<{ category: MemoryCategory; content: string; confidence: number }> =
        Array.isArray(data.newMemories) ? data.newMemories : [];

      const existingContents = memoriesRef.current.map((m) => m.content);
      const newlySavedLabels: string[] = [];

      for (const item of extractedList) {
        const text = (item.content || '').trim();
        if (!text || isDuplicateMemoryContent(text, existingContents)) continue;
        existingContents.push(text);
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
  const handleSendMessage = async (
    text: string,
    images: ImageAttachment[] = [],
    modeOverride?: VibeMode,
    options?: {
      searchOverride?: boolean;
      baseMessages?: Message[];
      reuseUserMessage?: Message;
    }
  ) => {
    if (!text.trim() && images.length === 0) return;
    if (inFlightRef.current || isLoading || !currentSession) return;

    inFlightRef.current = true;
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    activeRequestIdRef.current = requestId;

    const effectiveMode = modeOverride ?? currentMode;
    const effectiveSearch = options?.searchOverride ?? enableSearch;
    setErrorMessage(null);
    setFailedRequest(null);
    const targetSessionId = currentSession.id;

    const userMessage: Message = options?.reuseUserMessage ?? {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      content: text,
      images: images.length > 0 ? images : undefined,
      timestamp: Date.now(),
    };
    const userMsgId = userMessage.id;

    const assistantMsgId = `asst_${Date.now() + 1}_${Math.random().toString(36).slice(2, 6)}`;
    const assistantMessage: Message = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: Date.now() + 1,
      mode: effectiveMode,
      isStreaming: true,
      isSearching: effectiveSearch,
      statusNote: undefined,
      failed: false,
    };

    const currentMessages = options?.baseMessages ?? currentSession.messages ?? [];
    const userAlreadyPresent = Boolean(
      options?.reuseUserMessage && currentMessages.some((m) => m.id === userMsgId)
    );
    const isFirstMessage = !userAlreadyPresent && currentMessages.length === 0;
    const provisionalTitle = isFirstMessage
      ? text.slice(0, 36) + (text.length > 36 ? '...' : '') || 'Visual Inquiry'
      : currentSession.title;

    const payloadSource = userAlreadyPresent
      ? currentMessages
      : [...currentMessages, userMessage];
    const newMessages = [...payloadSource, assistantMessage];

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

    // Ensure session and new user message exist in Firestore (skip when retrying an existing user message)
    if (user && !options?.reuseUserMessage) {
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

    let rafId: number | null = null;
    try {
      const payloadMessages = payloadSource.map((m) => ({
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

      const res = await authFetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: payloadMessages,
          mode: effectiveMode,
          enableSearch: effectiveSearch,
          thinkingLevel,
          memories: memoriesRef.current.map((m) => ({
            category: m.category,
            content: m.content,
            pinned: m.pinned,
          })),
          sessionSummaries: otherSummaries,
          currentSessionSummary: currentSession.summary,
          userPreferences: {
            displayName: preferencesRef.current.displayName,
            customInstructions: preferencesRef.current.customInstructions,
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
      let receivedDone = false;
      let flushPending = false;

      const flushStreamedText = () => {
        flushPending = false;
        rafId = null;
        if (activeRequestIdRef.current !== requestId) return;
        const snapshot = streamedContent;
        setSessions((prev) =>
          prev.map((s) => {
            if (s.id !== targetSessionId) return s;
            return {
              ...s,
              messages: s.messages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: snapshot,
                      isSearching: false,
                      statusNote: undefined,
                    }
                  : m
              ),
            };
          })
        );
      };

      const scheduleDeltaFlush = () => {
        if (flushPending) return;
        flushPending = true;
        rafId = window.requestAnimationFrame(flushStreamedText);
      };

      const processSseEvent = async (evt: string) => {
        if (activeRequestIdRef.current !== requestId) return;
        const line = evt.trim();
        if (!line.startsWith('data: ')) return;

        let data: any;
        try {
          data = JSON.parse(line.slice(6));
        } catch (parseErr) {
          console.warn('Error parsing SSE event:', parseErr);
          return;
        }

        if (data.type === 'error') {
          throw new Error(data.error || 'Hipe encountered an unexpected error.');
        }

        if (data.type === 'status') {
          let nextIsSearching: boolean | undefined;
          let nextStatusNote: string | undefined;

          if (data.status === 'searching') {
            nextIsSearching = true;
            nextStatusNote = undefined;
          } else if (data.status === 'retrying') {
            nextIsSearching = false;
            nextStatusNote = `${data.model || 'Primary model'} is busy (${data.reason || 'temporary error'}) — retrying...`;
          } else if (data.status === 'fallback') {
            nextIsSearching = false;
            nextStatusNote = `${data.fromModel || 'Primary model'} is busy (${data.reason || 'high demand'}) — switching to ${data.model || 'backup model'}...`;
          } else if (data.status === 'search_fallback') {
            nextIsSearching = false;
            nextStatusNote = data.reason || 'Live web search unavailable — answering without search...';
          } else if (data.status === 'streaming') {
            nextStatusNote = undefined;
          } else {
            return;
          }

          setSessions((prev) =>
            prev.map((s) => {
              if (s.id !== targetSessionId) return s;
              return {
                ...s,
                messages: s.messages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        ...(nextIsSearching !== undefined ? { isSearching: nextIsSearching } : {}),
                        statusNote: nextStatusNote,
                      }
                    : m
                ),
              };
            })
          );
        } else if (data.type === 'delta' && data.text) {
          streamedContent += data.text;
          scheduleDeltaFlush();
        } else if (data.type === 'done') {
          if (rafId !== null) {
            window.cancelAnimationFrame(rafId);
            rafId = null;
            flushPending = false;
          }
          receivedDone = true;
          const finalContent = data.fullText || streamedContent;
          finalCitations = data.citations || [];
          const modelUsed = typeof data.modelUsed === 'string' ? data.modelUsed : undefined;
          const usedFallback = Boolean(data.usedFallback);
          const meta = data.meta && typeof data.meta === 'object' ? data.meta : undefined;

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
                        statusNote: undefined,
                        failed: false,
                        modelUsed,
                        usedFallback,
                        meta,
                      }
                    : m
                ),
              };
            })
          );

          // Persist completed assistant message & cumulative usage to Firestore
          if (user) {
            try {
              await ensureSessionDoc(user.uid, {
                ...currentSession,
                title: provisionalTitle,
              });
              await createMessageDoc(user.uid, targetSessionId, {
                ...assistantMessage,
                content: finalContent,
                citations: finalCitations,
                isStreaming: false,
              });
              const prevUsage = accountProfileRef.current?.usage || {
                totalMessages: 0,
                totalTokens: 0,
                totalSearches: 0,
              };
              const nextUsage = {
                totalMessages: prevUsage.totalMessages + 1,
                totalTokens: prevUsage.totalTokens + Number(meta?.totalTokens || 0),
                totalSearches: prevUsage.totalSearches + (meta?.searchApplied ? 1 : 0),
              };
              setAccountProfile((prev) =>
                prev ? { ...prev, usage: { ...nextUsage, lastActiveAt: Date.now() } } : prev
              );
              recordAccountUsage(user.uid, nextUsage);
            } catch (saveErr: any) {
              console.warn('Firestore save assistant message error:', saveErr);
              setErrorMessage(
                formatAppError(saveErr, 'Response received, but could not save to cloud history.')
              );
            }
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
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          if (buffer.trim()) {
            await processSseEvent(buffer);
          }
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const evt of events) {
          await processSseEvent(evt);
        }
      }

      if (!receivedDone) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (!streamedContent.trim()) {
          throw new Error('Connection closed before Hipe finished responding (503). Please try again.');
        }
        setSessions((prev) =>
          prev.map((s) => {
            if (s.id !== targetSessionId) return s;
            return {
              ...s,
              messages: s.messages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: m.content || streamedContent,
                      isStreaming: false,
                      isSearching: false,
                      statusNote: undefined,
                    }
                  : m
              ),
            };
          })
        );
      }
    } catch (err: any) {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (err.name === 'AbortError') {
        setSessions((prev) =>
          prev.map((s) => {
            if (s.id !== targetSessionId) return s;
            return {
              ...s,
              messages: s.messages.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, isStreaming: false, isSearching: false, statusNote: undefined }
                  : m
              ),
            };
          })
        );
      } else {
        const readableMsg = formatAppError(err, 'Something interrupted Hipe.');
        console.error('Chat generation error:', readableMsg);
        setErrorMessage(readableMsg);
        const isQuota429 =
          readableMsg.includes('429') || readableMsg.toLowerCase().includes('quota');
        const isRetryable =
          /503|502|504|500|429|overloaded|high demand|timeout|temporarily unavailable|empty response|connection closed|failed to fetch|network/i.test(
            readableMsg
          );

        setFailedRequest({
          text,
          images,
          mode: effectiveMode,
          searchUsed: effectiveSearch,
          sessionId: targetSessionId,
          userMessage,
          assistantMsgId,
          isQuota429,
          isRetryable,
        });

        setSessions((prev) =>
          prev.map((s) => {
            if (s.id !== targetSessionId) return s;
            return {
              ...s,
              messages: s.messages.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: m.content || `*(Hipe encountered an issue: ${readableMsg})*`,
                      isStreaming: false,
                      isSearching: false,
                      statusNote: undefined,
                      failed: true,
                    }
                  : m
              ),
            };
          })
        );
      }
    } finally {
      if (activeRequestIdRef.current === requestId) {
        inFlightRef.current = false;
        activeRequestIdRef.current = null;
        setIsLoading(false);
        abortControllerRef.current = null;
      }
    }
  };

  const handleRetryFailedRequest = () => {
    if (inFlightRef.current || isLoading) return;
    const failed = failedRequest;
    if (!failed || failed.sessionId !== currentSession?.id) return;

    const filteredMessages = (currentSession.messages || []).filter(
      (m) => m.id !== failed.assistantMsgId
    );
    setErrorMessage(null);
    setFailedRequest(null);

    handleSendMessage(failed.text, failed.images, failed.mode, {
      searchOverride: failed.searchUsed,
      baseMessages: filteredMessages,
      reuseUserMessage: failed.userMessage,
    });
  };

  const handleDisableSearchAndRetry = async () => {
    if (inFlightRef.current || isLoading) return;
    const failed = failedRequest;
    await handleDisableSearchEverywhere();
    setErrorMessage(null);
    setFailedRequest(null);

    if (!failed || failed.sessionId !== currentSession?.id) return;

    const filteredMessages = (currentSession.messages || []).filter(
      (m) => m.id !== failed.assistantMsgId
    );

    handleSendMessage(failed.text, failed.images, failed.mode, {
      searchOverride: false,
      baseMessages: filteredMessages,
      reuseUserMessage: failed.userMessage,
    });
  };

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
  };

  const handleRegenerate = async () => {
    if (inFlightRef.current || isLoading) return;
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
    const assistantMsgsToRemove = msgs.slice(lastUserIndex + 1);
    const keptThroughUser = msgs.slice(0, lastUserIndex + 1);

    setSessions((prev) =>
      prev.map((s) => (s.id === activeSessionId ? { ...s, messages: keptThroughUser } : s))
    );

    if (user && assistantMsgsToRemove.length > 0) {
      try {
        await Promise.all(
          assistantMsgsToRemove
            .filter((m) => !m.failed)
            .map((m) => deleteMessageDoc(user.uid, activeSessionId, m.id))
        );
      } catch (err: any) {
        setErrorMessage(formatAppError(err, 'Could not remove previous message from cloud history.'));
      }
    }

    handleSendMessage(userMsg.content, userMsg.images || [], undefined, {
      baseMessages: keptThroughUser,
      reuseUserMessage: userMsg,
    });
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
      const res = await authFetch('/api/tts', {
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

  const handleStopVoice = useCallback(() => {
    voiceManager.stop();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
  }, []);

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

  // 1. Auth readiness gate
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#060609] text-neutral-100 flex flex-col items-center justify-center gap-4">
        <HipeOrb size="md" state="idle" showHalo={false} />
        <div className="flex items-center gap-2 text-xs text-neutral-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-400" />
          <span>Loading Hipe AI...</span>
        </div>
      </div>
    );
  }

  // 2. Unauthenticated routes: Landing Page, Registration, Sign In, Password Reset
  if (!user) {
    return (
      <>
        {unauthRoute === 'landing' ? (
          <LandingPage
            onOpenSignUp={() => navigateUnauth('signup')}
            onOpenSignIn={() => navigateUnauth('login')}
            onOpenLegal={(doc) => setLegalDoc(doc)}
          />
        ) : (
          <AuthPage
            mode={unauthRoute}
            onChangeMode={(m) => navigateUnauth(m)}
            onBackToLanding={() => navigateUnauth('landing')}
            onEmailSignUp={handleEmailSignUp}
            onEmailSignIn={handleEmailSignIn}
            onPasswordReset={handlePasswordReset}
            onGoogleSignIn={handleSignIn}
            onOpenLegal={(doc) => setLegalDoc(doc)}
            isSubmitting={authLoading}
            externalError={authError}
            onClearError={() => setAuthError(null)}
          />
        )}
        <LegalModal docType={legalDoc} onClose={() => setLegalDoc(null)} />
      </>
    );
  }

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
        onOpenDiagnostics={() => setActiveView('diagnostics')}
        onOpenAccountSettings={() => setActiveView('account')}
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

        {!emailVerifiedState && activeView === 'chat' && (
          <div className="px-4 md:px-6 py-2.5 bg-amber-950/30 border-b border-amber-800/40 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
            <div className="flex items-center gap-2 min-w-0">
              <MailWarning className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">
                {verifyBannerNote || 'Please verify your email address to protect your account and recovery options.'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={verifyBannerBusy}
                onClick={handleResendBannerVerification}
                className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-medium transition-colors cursor-pointer"
              >
                Resend
              </button>
              <button
                type="button"
                disabled={verifyBannerBusy}
                onClick={handleRefreshBannerVerification}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-neutral-900/80 hover:bg-neutral-800 border border-neutral-800 text-neutral-200 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${verifyBannerBusy ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>
        )}

        {workspaceHydrating ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-neutral-400 text-xs">
            <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
            <span>Loading your private workspace...</span>
          </div>
        ) : activeView !== 'chat' ? (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center text-neutral-400 gap-2 text-xs">
                <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
                <span>Loading view...</span>
              </div>
            }
          >
            {activeView === 'modes' ? (
              <ModesView
                currentMode={currentMode}
                onSelectMode={handleSelectMode}
                onBackToChat={() => setActiveView('chat')}
              />
            ) : activeView === 'diagnostics' ? (
              <DiagnosticsView
                onBackToChat={() => setActiveView('chat')}
                memoryCount={memories.length}
                sessionCount={sessions.length}
              />
            ) : activeView === 'account' ? (
              <AccountSettingsView
                user={user}
                accountProfile={accountProfile}
                preferences={preferences}
                memoryCount={memories.length}
                sessionCount={sessions.length}
                onAccountUpdated={(patch: {
                  fullName?: string;
                  displayName?: string;
                  emailPreferences?: EmailPreferences;
                }) => {
                  if (patch.displayName !== undefined) {
                    setPreferences((prev) => ({ ...prev, displayName: patch.displayName! }));
                  }
                  setAccountProfile((prev) =>
                    prev
                      ? {
                          ...prev,
                          ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}),
                          ...(patch.emailPreferences !== undefined
                            ? { emailPreferences: patch.emailPreferences }
                            : {}),
                        }
                      : prev
                  );
                }}
                onOpenMemories={() => setActiveView('memory')}
                onOpenLegal={(doc) => setLegalDoc(doc)}
                onSignOut={handleSignOut}
                onAccountDeleted={() => {
                  resetWorkspaceState();
                  navigateUnauth('landing');
                }}
                onBackToChat={() => setActiveView('chat')}
              />
            ) : (
              <MemoryVaultView
                user={user}
                authLoading={authLoading}
                onSignIn={handleSignIn}
                onSignOut={handleSignOut}
                memories={memories}
                onAddMemory={async (cat, text, pinned) => {
                  try {
                    await handleAddMemory(cat, text, pinned);
                  } catch (err: any) {
                    setErrorMessage(formatAppError(err, 'Failed to save memory.'));
                  }
                }}
                onUpdateMemory={handleUpdateMemory}
                onDeleteMemory={handleDeleteMemory}
                preferences={preferences}
                onSavePreferences={handleSavePreferences}
                onBackToChat={() => setActiveView('chat')}
              />
            )}
          </Suspense>
        ) : (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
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
                    {enableSearch && errorMessage.includes('429') ? (
                      <button
                        onClick={
                          failedRequest && failedRequest.sessionId === currentSession?.id
                            ? handleDisableSearchAndRetry
                            : () => {
                                handleDisableSearchEverywhere();
                                setErrorMessage(null);
                                setFailedRequest(null);
                              }
                        }
                        disabled={isLoading}
                        className="px-2.5 py-1 rounded bg-rose-900/60 hover:bg-rose-800 disabled:opacity-50 text-rose-100 font-medium transition-colors"
                      >
                        {failedRequest && failedRequest.sessionId === currentSession?.id
                          ? 'Turn Web Search Off & Retry'
                          : 'Turn Web Search Off'}
                      </button>
                    ) : (
                      failedRequest &&
                      failedRequest.sessionId === currentSession?.id &&
                      failedRequest.isRetryable && (
                        <button
                          onClick={handleRetryFailedRequest}
                          disabled={isLoading}
                          className="px-2.5 py-1 rounded bg-rose-900/60 hover:bg-rose-800 disabled:opacity-50 text-rose-100 font-medium transition-colors"
                        >
                          Retry
                        </button>
                      )
                    )}
                    <button
                      onClick={() => {
                        setErrorMessage(null);
                        setFailedRequest(null);
                      }}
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
                          handleSendMessage(item.prompt, [], item.mode);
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
      <LegalModal docType={legalDoc} onClose={() => setLegalDoc(null)} />
    </div>
  );
}
