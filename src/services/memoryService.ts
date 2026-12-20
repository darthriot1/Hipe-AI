import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase.ts';
import {
  ChatSession,
  MemoryCategory,
  MemoryItem,
  Message,
  UserPreferences,
} from '../types.ts';

const sanitizeId = (raw: string): string => {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
  return cleaned || `id_${Date.now()}`;
};

const toMillis = (val: unknown): number => {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
};

export const DEFAULT_PREFERENCES: UserPreferences = {
  displayName: '',
  preferredVibe: 'electric',
  preferredVoice: 'Kore',
  preferredThinkingLevel: 'low',
  autoSearchEnabled: true,
  customInstructions: '',
};

// --- User Profile & Preferences ---
export async function loadUserProfile(uid: string): Promise<UserPreferences | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      displayName: typeof data.displayName === 'string' ? data.displayName : '',
      preferredVibe: data.preferredVibe || 'electric',
      preferredVoice: data.preferredVoice || 'Kore',
      preferredThinkingLevel: data.preferredThinkingLevel || 'low',
      autoSearchEnabled: typeof data.autoSearchEnabled === 'boolean' ? data.autoSearchEnabled : true,
      customInstructions: typeof data.customInstructions === 'string' ? data.customInstructions : '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserProfile(uid: string, prefs: UserPreferences): Promise<void> {
  const path = `users/${uid}`;
  const docRef = doc(db, 'users', uid);
  const safeDisplayName = (prefs.displayName || '').trim().slice(0, 100);
  const safeInstructions = (prefs.customInstructions || '').trim().slice(0, 1000);

  try {
    const existing = await getDoc(docRef);
    if (!existing.exists()) {
      await setDoc(docRef, {
        userId: uid,
        displayName: safeDisplayName,
        preferredVibe: prefs.preferredVibe,
        preferredVoice: prefs.preferredVoice,
        preferredThinkingLevel: prefs.preferredThinkingLevel,
        autoSearchEnabled: Boolean(prefs.autoSearchEnabled),
        customInstructions: safeInstructions,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, {
        displayName: safeDisplayName,
        preferredVibe: prefs.preferredVibe,
        preferredVoice: prefs.preferredVoice,
        preferredThinkingLevel: prefs.preferredThinkingLevel,
        autoSearchEnabled: Boolean(prefs.autoSearchEnabled),
        customInstructions: safeInstructions,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Persistent Memory Bank ---
export async function loadMemories(uid: string): Promise<MemoryItem[]> {
  const path = `users/${uid}/memories`;
  try {
    const q = query(
      collection(db, 'users', uid, 'memories'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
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
  } catch (error) {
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

  try {
    await setDoc(doc(db, 'users', uid, 'memories', memId), payload);
    const now = Date.now();
    return {
      id: memId,
      category: input.category,
      content: cleanContent,
      sourceSessionId: payload.sourceSessionId,
      confidence,
      pinned: Boolean(input.pinned),
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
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
  try {
    if (patch.content !== undefined && patch.category !== undefined && patch.pinned !== undefined) {
      await updateDoc(doc(db, 'users', uid, 'memories', safeId), {
        content: patch.content.trim().slice(0, 500),
        category: patch.category,
        pinned: patch.pinned,
        updatedAt: serverTimestamp(),
      });
    } else if (patch.pinned !== undefined) {
      await updateDoc(doc(db, 'users', uid, 'memories', safeId), {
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
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMemory(uid: string, memoryId: string): Promise<void> {
  const safeId = sanitizeId(memoryId);
  const path = `users/${uid}/memories/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'memories', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Chat Sessions ---
export async function loadSessions(uid: string): Promise<ChatSession[]> {
  const path = `users/${uid}/sessions`;
  try {
    const q = query(
      collection(db, 'users', uid, 'sessions'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title || 'New Spark'),
        mode: data.mode || 'electric',
        enableSearch: typeof data.enableSearch === 'boolean' ? data.enableSearch : true,
        summary: typeof data.summary === 'string' ? data.summary : '',
        messageCount: typeof data.messageCount === 'number' ? data.messageCount : 0,
        messages: [],
        messagesLoaded: false,
        createdAt: toMillis(data.createdAt),
        updatedAt: toMillis(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function ensureSessionDoc(uid: string, session: ChatSession): Promise<void> {
  const safeId = sanitizeId(session.id);
  const path = `users/${uid}/sessions/${safeId}`;
  const ref = doc(db, 'users', uid, 'sessions', safeId);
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
    }
  } catch (error) {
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
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSessionDoc(uid: string, sessionId: string): Promise<void> {
  const safeId = sanitizeId(sessionId);
  const path = `users/${uid}/sessions/${safeId}`;
  try {
    // Delete messages in session first (bounded batch)
    const msgQ = query(
      collection(db, 'users', uid, 'sessions', safeId, 'messages'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const msgSnap = await getDocs(msgQ);
    await Promise.all(msgSnap.docs.map((m) => deleteDoc(m.ref)));
    await deleteDoc(doc(db, 'users', uid, 'sessions', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Session Messages ---
export async function loadSessionMessages(uid: string, sessionId: string): Promise<Message[]> {
  const safeSessionId = sanitizeId(sessionId);
  const path = `users/${uid}/sessions/${safeSessionId}/messages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'sessions', safeSessionId, 'messages'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'asc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        role: data.role === 'assistant' ? 'assistant' : 'user',
        content: String(data.content || ''),
        mode: data.mode,
        citations: Array.isArray(data.citations) ? data.citations : undefined,
        timestamp: toMillis(data.createdAt),
      };
    });
  } catch (error) {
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

  try {
    await setDoc(doc(db, 'users', uid, 'sessions', safeSessionId, 'messages', safeMsgId), payload);
  } catch (error) {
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
  try {
    await deleteDoc(doc(db, 'users', uid, 'sessions', safeSessionId, 'messages', safeMsgId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
