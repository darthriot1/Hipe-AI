import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase.ts';
import {
  AccountProfile,
  AccountUsage,
  ChatSession,
  EmailPreferences,
  MemoryCategory,
  MemoryItem,
  Message,
  UserPreferences,
} from '../types.ts';
import { recordDbCacheHit, recordDbOp } from '../utils/diagnosticsClient.ts';

const sanitizeId = (raw: string): string => {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
  return cleaned || `id_${Date.now()}`;
};

const toMillis = (val: unknown): number => {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
};

const toOptionalMillis = (val: unknown): number | undefined => {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return undefined;
};

// Lightweight in-memory read cache (per uid) to eliminate redundant Firestore reads across view/thread switches
const CACHE_TTL_MS = 60_000;
const profileCache = new Map<string, { value: { preferences: UserPreferences; account: AccountProfile } | null; exp: number }>();
const memoriesCache = new Map<string, { value: MemoryItem[]; exp: number }>();
const sessionMessagesCache = new Map<string, { value: Message[]; exp: number }>();
const knownSessionIds = new Set<string>();

export function clearMemoryServiceCache(uid?: string) {
  if (!uid) {
    profileCache.clear();
    memoriesCache.clear();
    sessionMessagesCache.clear();
    knownSessionIds.clear();
    return;
  }
  profileCache.delete(uid);
  memoriesCache.delete(uid);
  for (const key of sessionMessagesCache.keys()) {
    if (key.startsWith(`${uid}:`)) sessionMessagesCache.delete(key);
  }
  for (const key of knownSessionIds) {
    if (key.startsWith(`${uid}:`)) knownSessionIds.delete(key);
  }
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  displayName: '',
  preferredVibe: 'electric',
  preferredVoice: 'Kore',
  preferredThinkingLevel: 'low',
  autoSearchEnabled: false,
  customInstructions: '',
};

export const DEFAULT_EMAIL_PREFERENCES: EmailPreferences = {
  productUpdates: true,
  tipsAndGuides: true,
  securityAlerts: true,
};

function parseProfileSnapshot(uid: string, data: Record<string, any>): {
  preferences: UserPreferences;
  account: AccountProfile;
} {
  const preferences: UserPreferences = {
    displayName: typeof data.displayName === 'string' ? data.displayName : '',
    preferredVibe: data.preferredVibe || 'electric',
    preferredVoice: data.preferredVoice || 'Kore',
    preferredThinkingLevel: data.preferredThinkingLevel || 'low',
    autoSearchEnabled: typeof data.autoSearchEnabled === 'boolean' ? data.autoSearchEnabled : false,
    customInstructions: typeof data.customInstructions === 'string' ? data.customInstructions : '',
  };

  const rawEmailPrefs = data.emailPreferences && typeof data.emailPreferences === 'object' ? data.emailPreferences : {};
  const emailPreferences: EmailPreferences = {
    productUpdates: typeof rawEmailPrefs.productUpdates === 'boolean' ? rawEmailPrefs.productUpdates : true,
    tipsAndGuides: typeof rawEmailPrefs.tipsAndGuides === 'boolean' ? rawEmailPrefs.tipsAndGuides : true,
    securityAlerts: typeof rawEmailPrefs.securityAlerts === 'boolean' ? rawEmailPrefs.securityAlerts : true,
  };

  const rawUsage = data.usage && typeof data.usage === 'object' ? data.usage : {};
  const usage: AccountUsage = {
    totalMessages: typeof rawUsage.totalMessages === 'number' ? rawUsage.totalMessages : 0,
    totalTokens: typeof rawUsage.totalTokens === 'number' ? rawUsage.totalTokens : 0,
    totalSearches: typeof rawUsage.totalSearches === 'number' ? rawUsage.totalSearches : 0,
    lastActiveAt: toOptionalMillis(rawUsage.lastActiveAt),
  };

  const account: AccountProfile = {
    uid,
    fullName: typeof data.fullName === 'string' && data.fullName.trim() ? data.fullName : preferences.displayName,
    email: typeof data.email === 'string' ? data.email : '',
    plan: data.plan === 'premium' ? 'premium' : 'free',
    subscriptionStatus:
      data.subscriptionStatus === 'active' ||
      data.subscriptionStatus === 'trialing' ||
      data.subscriptionStatus === 'past_due' ||
      data.subscriptionStatus === 'canceled'
        ? data.subscriptionStatus
        : 'none',
    emailPreferences,
    usage,
    termsAcceptedAt: toOptionalMillis(data.termsAcceptedAt),
    privacyAcceptedAt: toOptionalMillis(data.privacyAcceptedAt),
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt),
  };

  return { preferences, account };
}

// --- User Profile, Account & Preferences ---
export async function loadAccountProfile(
  uid: string
): Promise<{ preferences: UserPreferences; account: AccountProfile } | null> {
  const cached = profileCache.get(uid);
  if (cached && cached.exp > Date.now()) {
    recordDbCacheHit();
    return cached.value;
  }

  const path = `users/${uid}`;
  const t0 = performance.now();
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    recordDbOp('read', performance.now() - t0, true);
    if (!snap.exists()) {
      profileCache.set(uid, { value: null, exp: Date.now() + CACHE_TTL_MS });
      return null;
    }
    const parsed = parseProfileSnapshot(uid, snap.data());
    profileCache.set(uid, { value: parsed, exp: Date.now() + CACHE_TTL_MS });
    return parsed;
  } catch (error) {
    recordDbOp('read', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function loadUserProfile(uid: string): Promise<UserPreferences | null> {
  const result = await loadAccountProfile(uid);
  return result ? result.preferences : null;
}

const inflightInitByUid = new Map<
  string,
  Promise<{ preferences: UserPreferences; account: AccountProfile }>
>();

export async function initializeUserWorkspace(
  uid: string,
  input: {
    fullName: string;
    email: string;
    acceptedTerms?: boolean;
    preferences?: Partial<UserPreferences>;
  }
): Promise<{ preferences: UserPreferences; account: AccountProfile }> {
  const existingPromise = inflightInitByUid.get(uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async (): Promise<{ preferences: UserPreferences; account: AccountProfile }> => {
    const path = `users/${uid}`;
    const docRef = doc(db, 'users', uid);
    const safeFullName = (input.fullName || '').trim().slice(0, 120);
    const safeDisplayName = safeFullName.split(/\s+/)[0]?.slice(0, 100) || safeFullName.slice(0, 100);
    const safeEmail = (input.email || '').trim().slice(0, 254);

    const prefs: UserPreferences = {
      ...DEFAULT_PREFERENCES,
      ...input.preferences,
      displayName: input.preferences?.displayName?.trim().slice(0, 100) || safeDisplayName,
      customInstructions: (input.preferences?.customInstructions || '').trim().slice(0, 1000),
    };

    const payload: Record<string, any> = {
      userId: uid,
      displayName: prefs.displayName,
      fullName: safeFullName || prefs.displayName,
      email: safeEmail,
      preferredVibe: prefs.preferredVibe,
      preferredVoice: prefs.preferredVoice,
      preferredThinkingLevel: prefs.preferredThinkingLevel,
      autoSearchEnabled: Boolean(prefs.autoSearchEnabled),
      customInstructions: prefs.customInstructions,
      plan: 'free',
      subscriptionStatus: 'none',
      stripeCustomerId: '',
      emailPreferences: DEFAULT_EMAIL_PREFERENCES,
      usage: {
        totalMessages: 0,
        totalTokens: 0,
        totalSearches: 0,
        lastActiveAt: serverTimestamp(),
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (input.acceptedTerms) {
      payload.termsAcceptedAt = serverTimestamp();
      payload.privacyAcceptedAt = serverTimestamp();
    }

    const t0 = performance.now();
    try {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        recordDbOp('read', performance.now() - t0, true);
        const parsed = parseProfileSnapshot(uid, existingSnap.data());
        profileCache.set(uid, { value: parsed, exp: Date.now() + CACHE_TTL_MS });
        return parsed;
      }

      await setDoc(docRef, payload);
      recordDbOp('write', performance.now() - t0, true);
      const now = Date.now();
      const account: AccountProfile = {
        uid,
        fullName: safeFullName || prefs.displayName,
        email: safeEmail,
        plan: 'free',
        subscriptionStatus: 'none',
        emailPreferences: { ...DEFAULT_EMAIL_PREFERENCES },
        usage: { totalMessages: 0, totalTokens: 0, totalSearches: 0, lastActiveAt: now },
        termsAcceptedAt: input.acceptedTerms ? now : undefined,
        privacyAcceptedAt: input.acceptedTerms ? now : undefined,
        createdAt: now,
        updatedAt: now,
      };
      const record = { preferences: prefs, account };
      profileCache.set(uid, { value: record, exp: now + CACHE_TTL_MS });
      return record;
    } catch (error) {
      recordDbOp('write', performance.now() - t0, false, (error as Error)?.message);
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  })();

  inflightInitByUid.set(uid, run);
  try {
    return await run;
  } finally {
    inflightInitByUid.delete(uid);
  }
}

export async function saveUserProfile(uid: string, prefs: UserPreferences): Promise<void> {
  const path = `users/${uid}`;
  const docRef = doc(db, 'users', uid);
  const safeDisplayName = (prefs.displayName || '').trim().slice(0, 100);
  const safeInstructions = (prefs.customInstructions || '').trim().slice(0, 1000);
  const t0 = performance.now();

  try {
    const cached = profileCache.get(uid);
    const existsKnown = cached ? cached.value !== null : undefined;
    const exists = existsKnown !== undefined ? existsKnown : (await getDoc(docRef)).exists();

    if (!exists) {
      await initializeUserWorkspace(uid, {
        fullName: safeDisplayName,
        email: '',
        preferences: { ...prefs, displayName: safeDisplayName, customInstructions: safeInstructions },
      });
      return;
    }

    await updateDoc(docRef, {
      displayName: safeDisplayName,
      preferredVibe: prefs.preferredVibe,
      preferredVoice: prefs.preferredVoice,
      preferredThinkingLevel: prefs.preferredThinkingLevel,
      autoSearchEnabled: Boolean(prefs.autoSearchEnabled),
      customInstructions: safeInstructions,
      updatedAt: serverTimestamp(),
    });
    recordDbOp('write', performance.now() - t0, true);
    if (cached?.value) {
      profileCache.set(uid, {
        value: {
          preferences: { ...prefs, displayName: safeDisplayName, customInstructions: safeInstructions },
          account: { ...cached.value.account, updatedAt: Date.now() },
        },
        exp: Date.now() + CACHE_TTL_MS,
      });
    }
  } catch (error) {
    recordDbOp('write', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateAccountDetails(
  uid: string,
  patch: {
    fullName?: string;
    displayName?: string;
    email?: string;
    emailPreferences?: EmailPreferences;
  }
): Promise<void> {
  const path = `users/${uid}`;
  const docRef = doc(db, 'users', uid);
  const payload: Record<string, any> = { updatedAt: serverTimestamp() };
  if (patch.fullName !== undefined) payload.fullName = patch.fullName.trim().slice(0, 120);
  if (patch.displayName !== undefined) payload.displayName = patch.displayName.trim().slice(0, 100);
  if (patch.email !== undefined) payload.email = patch.email.trim().slice(0, 254);
  if (patch.emailPreferences !== undefined) {
    payload.emailPreferences = {
      productUpdates: Boolean(patch.emailPreferences.productUpdates),
      tipsAndGuides: Boolean(patch.emailPreferences.tipsAndGuides),
      securityAlerts: Boolean(patch.emailPreferences.securityAlerts),
    };
  }

  const t0 = performance.now();
  try {
    const cached = profileCache.get(uid);
    const existsKnown = cached ? cached.value !== null : undefined;
    const exists = existsKnown !== undefined ? existsKnown : (await getDoc(docRef)).exists();
    if (!exists) {
      await initializeUserWorkspace(uid, {
        fullName: patch.fullName || patch.displayName || 'Friend',
        email: patch.email || '',
      });
    }

    await updateDoc(docRef, payload);
    recordDbOp('write', performance.now() - t0, true);
    const refreshedCache = profileCache.get(uid);
    if (refreshedCache?.value) {
      profileCache.set(uid, {
        value: {
          preferences: {
            ...refreshedCache.value.preferences,
            ...(patch.displayName !== undefined ? { displayName: payload.displayName } : {}),
          },
          account: {
            ...refreshedCache.value.account,
            ...(patch.fullName !== undefined ? { fullName: payload.fullName } : {}),
            ...(patch.email !== undefined ? { email: payload.email } : {}),
            ...(patch.emailPreferences !== undefined ? { emailPreferences: payload.emailPreferences } : {}),
            updatedAt: Date.now(),
          },
        },
        exp: Date.now() + CACHE_TTL_MS,
      });
    }
  } catch (error) {
    recordDbOp('write', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordAccountUsage(
  uid: string,
  nextUsage: { totalMessages: number; totalTokens: number; totalSearches: number }
): Promise<void> {
  const path = `users/${uid}`;
  const t0 = performance.now();
  try {
    await updateDoc(doc(db, 'users', uid), {
      usage: {
        totalMessages: Math.max(0, Math.round(nextUsage.totalMessages)),
        totalTokens: Math.max(0, Math.round(nextUsage.totalTokens)),
        totalSearches: Math.max(0, Math.round(nextUsage.totalSearches)),
        lastActiveAt: serverTimestamp(),
      },
      updatedAt: serverTimestamp(),
    });
    recordDbOp('write', performance.now() - t0, true);
    const cached = profileCache.get(uid);
    if (cached?.value) {
      profileCache.set(uid, {
        value: {
          ...cached.value,
          account: {
            ...cached.value.account,
            usage: {
              ...nextUsage,
              lastActiveAt: Date.now(),
            },
            updatedAt: Date.now(),
          },
        },
        exp: Date.now() + CACHE_TTL_MS,
      });
    }
  } catch (error) {
    recordDbOp('write', performance.now() - t0, false, (error as Error)?.message);
    console.warn('Could not persist cumulative usage stats:', error);
  }
}

// Deletes all Firestore data belonging to uid (messages -> sessions -> memories -> profile doc).
export async function deleteAllUserData(uid: string): Promise<void> {
  const t0 = performance.now();
  try {
    // 1. Delete all sessions and their message subcollections (paginated)
    while (true) {
      const sQ = query(collection(db, 'users', uid, 'sessions'), where('ownerId', '==', uid), limit(50));
      const sSnap = await getDocs(sQ);
      if (sSnap.empty) break;

      for (const sessionDoc of sSnap.docs) {
        while (true) {
          const mQ = query(
            collection(db, 'users', uid, 'sessions', sessionDoc.id, 'messages'),
            where('ownerId', '==', uid),
            limit(200)
          );
          const mSnap = await getDocs(mQ);
          if (mSnap.empty) break;
          const batch = writeBatch(db);
          mSnap.docs.forEach((m) => batch.delete(m.ref));
          await batch.commit();
        }
        await deleteDoc(sessionDoc.ref);
      }
    }

    // 2. Delete all memories (paginated)
    while (true) {
      const memQ = query(collection(db, 'users', uid, 'memories'), where('ownerId', '==', uid), limit(200));
      const memSnap = await getDocs(memQ);
      if (memSnap.empty) break;
      const batch = writeBatch(db);
      memSnap.docs.forEach((m) => batch.delete(m.ref));
      await batch.commit();
    }

    // 3. Delete root user profile document
    const userRef = doc(db, 'users', uid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      await deleteDoc(userRef);
    }

    clearMemoryServiceCache(uid);
    recordDbOp('write', performance.now() - t0, true);
  } catch (error) {
    recordDbOp('write', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }
}

// --- Persistent Memory Bank ---
export async function loadMemories(uid: string): Promise<MemoryItem[]> {
  const cached = memoriesCache.get(uid);
  if (cached && cached.exp > Date.now()) {
    recordDbCacheHit();
    return cached.value;
  }

  const path = `users/${uid}/memories`;
  const t0 = performance.now();
  try {
    const q = query(
      collection(db, 'users', uid, 'memories'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    recordDbOp('read', performance.now() - t0, true);
    const items = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        category: (data.category as MemoryCategory) || 'fact',
        content: String(data.content || ''),
        sourceSessionId: data.sourceSessionId ? String(data.sourceSessionId) : undefined,
        confidence: typeof data.confidence === 'number' ? data.confidence : 0.9,
        pinned: Boolean(data.pinned),
        createdAt: toMillis(data.createdAt),
        updatedAt: toMillis(data.updatedAt),
      };
    });
    memoriesCache.set(uid, { value: items, exp: Date.now() + CACHE_TTL_MS });
    return items;
  } catch (error) {
    recordDbOp('read', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createMemory(
  uid: string,
  input: {
    id?: string;
    category: MemoryCategory;
    content: string;
    sourceSessionId?: string;
    confidence?: number;
    pinned?: boolean;
  }
): Promise<MemoryItem> {
  const memId = sanitizeId(
    input.id || `mem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );
  const path = `users/${uid}/memories/${memId}`;
  const cleanContent = input.content.trim().slice(0, 500);
  const confidence = Math.min(1, Math.max(0, input.confidence ?? 0.9));

  const payload: Record<string, any> = {
    ownerId: uid,
    category: input.category,
    content: cleanContent,
    confidence,
    pinned: Boolean(input.pinned),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.sourceSessionId) {
    payload.sourceSessionId = sanitizeId(input.sourceSessionId);
  }

  const t0 = performance.now();
  try {
    await setDoc(doc(db, 'users', uid, 'memories', memId), payload);
    recordDbOp('write', performance.now() - t0, true);
    const now = Date.now();
    const created: MemoryItem = {
      id: memId,
      category: input.category,
      content: cleanContent,
      sourceSessionId: payload.sourceSessionId,
      confidence,
      pinned: Boolean(input.pinned),
      createdAt: now,
      updatedAt: now,
    };
    const cached = memoriesCache.get(uid);
    if (cached) {
      memoriesCache.set(uid, {
        value: [created, ...cached.value],
        exp: Date.now() + CACHE_TTL_MS,
      });
    }
    return created;
  } catch (error) {
    recordDbOp('write', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMemory(
  uid: string,
  memoryId: string,
  patch: { content?: string; category?: MemoryCategory; pinned?: boolean }
): Promise<void> {
  const safeId = sanitizeId(memoryId);
  const path = `users/${uid}/memories/${safeId}`;
  const t0 = performance.now();
  try {
    // Match exact affectedKeys allowed by firestore.rules
    if (patch.content !== undefined && patch.category !== undefined && patch.pinned !== undefined) {
      await updateDoc(doc(db, 'users', uid, 'memories', safeId), {
        content: patch.content.trim().slice(0, 500),
        category: patch.category,
        pinned: patch.pinned,
        updatedAt: serverTimestamp(),
      });
    } else if (patch.content !== undefined && patch.category !== undefined) {
      await updateDoc(doc(db, 'users', uid, 'memories', safeId), {
        content: patch.content.trim().slice(0, 500),
        category: patch.category,
        confidence: 1,
        updatedAt: serverTimestamp(),
      });
    } else if (patch.content !== undefined) {
      await updateDoc(doc(db, 'users', uid, 'memories', safeId), {
        content: patch.content.trim().slice(0, 500),
        confidence: 1,
        updatedAt: serverTimestamp(),
      });
    } else if (patch.pinned !== undefined) {
      await updateDoc(doc(db, 'users', uid, 'memories', safeId), {
        pinned: patch.pinned,
        updatedAt: serverTimestamp(),
      });
    } else {
      return;
    }

    recordDbOp('write', performance.now() - t0, true);
    const cached = memoriesCache.get(uid);
    if (cached) {
      memoriesCache.set(uid, {
        value: cached.value.map((m) =>
          m.id === safeId ? { ...m, ...patch, updatedAt: Date.now() } : m
        ),
        exp: Date.now() + CACHE_TTL_MS,
      });
    }
  } catch (error) {
    recordDbOp('write', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMemory(uid: string, memoryId: string): Promise<void> {
  const safeId = sanitizeId(memoryId);
  const path = `users/${uid}/memories/${safeId}`;
  const t0 = performance.now();
  try {
    await deleteDoc(doc(db, 'users', uid, 'memories', safeId));
    recordDbOp('write', performance.now() - t0, true);
    const cached = memoriesCache.get(uid);
    if (cached) {
      memoriesCache.set(uid, {
        value: cached.value.filter((m) => m.id !== safeId),
        exp: Date.now() + CACHE_TTL_MS,
      });
    }
  } catch (error) {
    recordDbOp('write', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Chat Sessions ---
export async function loadSessions(uid: string): Promise<ChatSession[]> {
  const path = `users/${uid}/sessions`;
  const t0 = performance.now();
  try {
    const q = query(
      collection(db, 'users', uid, 'sessions'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    recordDbOp('read', performance.now() - t0, true);
    return snap.docs.map((d) => {
      knownSessionIds.add(`${uid}:${d.id}`);
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title || 'New Spark'),
        mode: data.mode || 'electric',
        enableSearch: typeof data.enableSearch === 'boolean' ? data.enableSearch : false,
        summary: typeof data.summary === 'string' ? data.summary : '',
        messageCount: typeof data.messageCount === 'number' ? data.messageCount : 0,
        messages: [],
        messagesLoaded: false,
        createdAt: toMillis(data.createdAt),
        updatedAt: toMillis(data.updatedAt),
      };
    });
  } catch (error) {
    recordDbOp('read', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function ensureSessionDoc(uid: string, session: ChatSession): Promise<void> {
  const safeId = sanitizeId(session.id);
  const cacheKey = `${uid}:${safeId}`;
  if (knownSessionIds.has(cacheKey)) {
    recordDbCacheHit();
    return;
  }

  const path = `users/${uid}/sessions/${safeId}`;
  const ref = doc(db, 'users', uid, 'sessions', safeId);
  const t0 = performance.now();
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        title: (session.title || 'New Spark').trim().slice(0, 120) || 'New Spark',
        mode: session.mode || 'electric',
        enableSearch: Boolean(session.enableSearch),
        summary: (session.summary || '').slice(0, 1000),
        messageCount: session.messageCount ?? session.messages.length,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      recordDbOp('write', performance.now() - t0, true);
    } else {
      recordDbOp('read', performance.now() - t0, true);
    }
    knownSessionIds.add(cacheKey);
  } catch (error) {
    recordDbOp('write', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSessionDoc(
  uid: string,
  sessionId: string,
  patch: {
    title?: string;
    mode?: ChatSession['mode'];
    enableSearch?: boolean;
    summary?: string;
    messageCount?: number;
  }
): Promise<void> {
  const safeId = sanitizeId(sessionId);
  const path = `users/${uid}/sessions/${safeId}`;
  const ref = doc(db, 'users', uid, 'sessions', safeId);
  const t0 = performance.now();
  try {
    if (patch.title !== undefined && patch.summary !== undefined && patch.messageCount !== undefined) {
      await updateDoc(ref, {
        title: patch.title.trim().slice(0, 120) || 'New Spark',
        summary: patch.summary.slice(0, 1000),
        messageCount: Math.max(0, patch.messageCount),
        updatedAt: serverTimestamp(),
      });
    } else if (patch.summary !== undefined && patch.messageCount !== undefined) {
      await updateDoc(ref, {
        summary: patch.summary.slice(0, 1000),
        messageCount: Math.max(0, patch.messageCount),
        updatedAt: serverTimestamp(),
      });
    } else if (patch.title !== undefined && patch.messageCount !== undefined) {
      await updateDoc(ref, {
        title: patch.title.trim().slice(0, 120) || 'New Spark',
        messageCount: Math.max(0, patch.messageCount),
        updatedAt: serverTimestamp(),
      });
    } else if (patch.title !== undefined) {
      await updateDoc(ref, {
        title: patch.title.trim().slice(0, 120) || 'New Spark',
        updatedAt: serverTimestamp(),
      });
    } else if (patch.mode !== undefined) {
      await updateDoc(ref, {
        mode: patch.mode,
        updatedAt: serverTimestamp(),
      });
    } else if (patch.enableSearch !== undefined) {
      await updateDoc(ref, {
        enableSearch: Boolean(patch.enableSearch),
        updatedAt: serverTimestamp(),
      });
    } else if (patch.messageCount !== undefined) {
      await updateDoc(ref, {
        messageCount: Math.max(0, patch.messageCount),
        updatedAt: serverTimestamp(),
      });
    } else {
      return;
    }
    recordDbOp('write', performance.now() - t0, true);
  } catch (error) {
    recordDbOp('write', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSessionDoc(uid: string, sessionId: string): Promise<void> {
  const safeId = sanitizeId(sessionId);
  const path = `users/${uid}/sessions/${safeId}`;
  const sessionRef = doc(db, 'users', uid, 'sessions', safeId);
  const t0 = performance.now();
  try {
    const sessionSnap = await getDoc(sessionRef);
    if (!sessionSnap.exists()) {
      knownSessionIds.delete(`${uid}:${safeId}`);
      sessionMessagesCache.delete(`${uid}:${safeId}`);
      return;
    }
    const msgQ = query(
      collection(db, 'users', uid, 'sessions', safeId, 'messages'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const msgSnap = await getDocs(msgQ);

    // Atomic batched delete cuts round-trips from N+1 to 1
    const batch = writeBatch(db);
    for (const m of msgSnap.docs) {
      batch.delete(m.ref);
    }
    batch.delete(sessionRef);
    await batch.commit();

    recordDbOp('write', performance.now() - t0, true);
    knownSessionIds.delete(`${uid}:${safeId}`);
    sessionMessagesCache.delete(`${uid}:${safeId}`);
  } catch (error) {
    recordDbOp('write', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Session Messages ---
export async function loadSessionMessages(uid: string, sessionId: string): Promise<Message[]> {
  const safeSessionId = sanitizeId(sessionId);
  const cacheKey = `${uid}:${safeSessionId}`;
  const cached = sessionMessagesCache.get(cacheKey);
  if (cached && cached.exp > Date.now()) {
    recordDbCacheHit();
    return cached.value;
  }

  const path = `users/${uid}/sessions/${safeSessionId}/messages`;
  const t0 = performance.now();
  try {
    const q = query(
      collection(db, 'users', uid, 'sessions', safeSessionId, 'messages'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'asc'),
      limit(100)
    );
    const snap = await getDocs(q);
    recordDbOp('read', performance.now() - t0, true);
    const msgs = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        role: data.role === 'assistant' ? 'assistant' : 'user',
        content: String(data.content || ''),
        mode: data.mode,
        citations: Array.isArray(data.citations) ? data.citations : undefined,
        timestamp: toMillis(data.createdAt),
      } as Message;
    });
    sessionMessagesCache.set(cacheKey, { value: msgs, exp: Date.now() + CACHE_TTL_MS });
    return msgs;
  } catch (error) {
    recordDbOp('read', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createMessageDoc(
  uid: string,
  sessionId: string,
  message: Message
): Promise<void> {
  const safeSessionId = sanitizeId(sessionId);
  const safeMsgId = sanitizeId(message.id);
  const path = `users/${uid}/sessions/${safeSessionId}/messages/${safeMsgId}`;

  const payload: Record<string, any> = {
    ownerId: uid,
    role: message.role,
    content: (message.content || '').slice(0, 50000),
    createdAt: serverTimestamp(),
  };

  if (message.mode) {
    payload.mode = message.mode;
  }

  if (message.citations && message.citations.length > 0) {
    payload.citations = message.citations.slice(0, 20).map((c) => ({
      url: String(c.url || '').slice(0, 2048),
      title: String(c.title || c.url || '').slice(0, 200),
    }));
  }

  const t0 = performance.now();
  try {
    await setDoc(doc(db, 'users', uid, 'sessions', safeSessionId, 'messages', safeMsgId), payload);
    recordDbOp('write', performance.now() - t0, true);
    const cacheKey = `${uid}:${safeSessionId}`;
    const cached = sessionMessagesCache.get(cacheKey);
    if (cached) {
      sessionMessagesCache.set(cacheKey, {
        value: [...cached.value.filter((m) => m.id !== safeMsgId), { ...message, id: safeMsgId }],
        exp: Date.now() + CACHE_TTL_MS,
      });
    }
  } catch (error) {
    recordDbOp('write', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteMessageDoc(
  uid: string,
  sessionId: string,
  messageId: string
): Promise<void> {
  const safeSessionId = sanitizeId(sessionId);
  const safeMsgId = sanitizeId(messageId);
  const path = `users/${uid}/sessions/${safeSessionId}/messages/${safeMsgId}`;
  const t0 = performance.now();
  try {
    await deleteDoc(doc(db, 'users', uid, 'sessions', safeSessionId, 'messages', safeMsgId));
    recordDbOp('write', performance.now() - t0, true);
    const cacheKey = `${uid}:${safeSessionId}`;
    const cached = sessionMessagesCache.get(cacheKey);
    if (cached) {
      sessionMessagesCache.set(cacheKey, {
        value: cached.value.filter((m) => m.id !== safeMsgId),
        exp: Date.now() + CACHE_TTL_MS,
      });
    }
  } catch (error) {
    recordDbOp('write', performance.now() - t0, false, (error as Error)?.message);
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
