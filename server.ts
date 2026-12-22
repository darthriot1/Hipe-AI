import dotenv from 'dotenv';
dotenv.config();

import http from 'http';
import crypto from 'crypto';
import zlib from 'zlib';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Modality } from '@google/genai';
import type { LiveServerMessage } from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';
import {
  buildSystemInstruction,
  classifyTask,
  diagnostics,
  estimateCostUsd,
  estimateTokens,
  isDuplicateMemory,
  LruCache,
  optimizeConversationHistory,
  selectRelevantMemories,
  shouldRunMemoryExtraction,
} from './server/intelligence.ts';
import type {
  ChatMessageInput,
  MemoryInput,
  SessionSummaryInput,
  ThinkingLevel,
  UserPreferencesInput,
  VibeMode,
} from './server/intelligence.ts';
import {
  checkUserDailyQuota,
  clearUserUsageRecord,
  createRateLimiter,
  getFirebaseProjectIdSafe,
  getUserDailyUsage,
  PLAN_LIMITS,
  recordUserDailyUsage,
  requireAuth,
  verifyFirebaseIdToken,
} from './server/auth.ts';
import type { AuthedRequest } from './server/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Safe HTTP security & caching headers (no X-Frame-Options because app runs inside an iframe)
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=()');
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

// Zero-dependency gzip compression for JSON & static text responses (never buffers SSE streams)
app.use((req: Request, res: Response, next: NextFunction) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip') || req.path === '/api/chat') {
    next();
    return;
  }
  const origJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    try {
      const jsonStr = JSON.stringify(body);
      if (jsonStr.length >= 1024 && !res.headersSent) {
        const buf = zlib.gzipSync(Buffer.from(jsonStr, 'utf8'));
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding');
        return res.send(buf);
      }
    } catch {
      // fall back to uncompressed json
    }
    return origJson(body);
  }) as Response['json'];
  next();
});

// Increase payload limit for compressed image attachments (base64)
app.use(express.json({ limit: '16mb' }));

// Shared Gemini AI Client for text, search grounding, multimodal reasoning.
// Disable hidden SDK retries so our bounded retry + fallback layer controls exact attempts and latency.
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
    retryOptions: { attempts: 1 },
  },
});

// Dedicated audioAi client for Speech Generation (TTS) and static transcription requiring v1beta
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
    retryOptions: { attempts: 1 },
  },
});

// Dedicated liveAi client for Live API real-time voice transcription (v1beta required)
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const PRIMARY_CHAT_MODEL = (process.env.GEMINI_PRIMARY_MODEL || 'gemini-helium').trim();
const FALLBACK_CHAT_MODELS = (process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite')
  .split(',')
  .map((m) => m.trim())
  .filter((m) => m && m !== PRIMARY_CHAT_MODEL);
const MODEL_CHAIN = [PRIMARY_CHAT_MODEL, ...FALLBACK_CHAT_MODELS];
const FAST_CHAT_MODEL = FALLBACK_CHAT_MODELS.includes('gemini-3.5-flash-lite')
  ? 'gemini-3.5-flash-lite'
  : MODEL_CHAIN[MODEL_CHAIN.length - 1];

const MODEL_COOLDOWN_MS = 90_000;
const modelCooldownUntil = new Map<string, number>();

const RETRY_CONFIG = {
  primaryMaxAttempts: 2,
  fallbackMaxAttempts: 2,
  initialDelayMs: 550,
  maxDelayMs: 3500,
  primaryTimeoutMs: 12_000,
  fallbackTimeoutMs: 22_000,
};

// Bounded LRU cache for synthesized TTS clips (max 40 clips, 20MB, 30 min TTL)
const ttsCache = new LruCache<{ audioBase64: string; mimeType: string }>(
  40,
  20 * 1024 * 1024,
  30 * 60 * 1000
);

const ALLOWED_MODES = new Set<VibeMode>(['electric', 'focus', 'creative', 'zen', 'roast']);
const ALLOWED_THINKING = new Set<ThinkingLevel>(['minimal', 'low', 'medium', 'high']);
const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const ALLOWED_VOICES = new Set(['Kore', 'Puck', 'Fenrir', 'Zephyr']);

interface ChatRequestBody {
  messages: ChatMessageInput[];
  mode?: VibeMode;
  enableSearch?: boolean;
  thinkingLevel?: ThinkingLevel;
  memories?: MemoryInput[];
  sessionSummaries?: SessionSummaryInput[];
  currentSessionSummary?: string;
  userPreferences?: UserPreferencesInput;
}

function extractErrorMessage(error: unknown, fallback: string): string {
  if (!error) return fallback;
  if (typeof error === 'string') {
    const trimmed = error.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        return parsed?.error?.message || parsed?.message || fallback;
      } catch {
        return trimmed;
      }
    }
    return trimmed || fallback;
  }
  const errObj = error as any;
  if (typeof errObj?.error?.message === 'string' && errObj.error.message.trim()) {
    return errObj.error.message.trim();
  }
  if (typeof errObj?.message === 'string' && errObj.message.trim()) {
    const msg = errObj.message.trim();
    if (msg.startsWith('{')) {
      try {
        const parsed = JSON.parse(msg);
        return parsed?.error?.message || parsed?.message || msg;
      } catch {
        return msg;
      }
    }
    return msg;
  }
  return fallback;
}

function getErrorStatus(error: unknown, message: string): number | undefined {
  const errObj = error as any;
  const raw = errObj?.status ?? errObj?.statusCode ?? errObj?.code ?? errObj?.error?.code;
  if (typeof raw === 'number' && raw >= 400 && raw < 600) return raw;
  if (typeof raw === 'string') {
    const num = Number(raw);
    if (num >= 400 && num < 600) return num;
    const upper = raw.toUpperCase();
    if (upper === 'UNAVAILABLE') return 503;
    if (upper === 'RESOURCE_EXHAUSTED') return 429;
    if (upper === 'DEADLINE_EXCEEDED') return 504;
    if (upper === 'INTERNAL') return 500;
  }
  const match = message.match(/\b(408|429|500|502|503|504)\b/);
  if (match) return Number(match[1]);
  return undefined;
}

function isQuotaError(error: unknown, message: string): boolean {
  const status = getErrorStatus(error, message);
  if (status === 429) return true;
  return (
    message.includes('RESOURCE_EXHAUSTED') ||
    message.toLowerCase().includes('quota')
  );
}

function isHardBillingQuota429(error: unknown, message: string): boolean {
  if (!isQuotaError(error, message)) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('exceeded your current quota') ||
    lower.includes('billing') ||
    lower.includes('plan and billing')
  );
}

function isDailyQuota429(error: unknown, message: string): boolean {
  if (!isQuotaError(error, message)) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('requests per day') ||
    lower.includes('per day on free tier') ||
    lower.includes('exceeded your current quota') ||
    /retry in \d+\s*h/i.test(message)
  );
}

function isHighDemand503(error: unknown, message: string): boolean {
  const status = getErrorStatus(error, message);
  if (status === 503) return true;
  const lower = message.toLowerCase();
  return lower.includes('high demand') || lower.includes('overloaded') || lower.includes('unavailable');
}

function isRetryableError(error: unknown, message: string): boolean {
  if (isHardBillingQuota429(error, message)) return false;
  const status = getErrorStatus(error, message);
  if (status && [408, 429, 500, 502, 503, 504].includes(status)) return true;
  const lower = message.toLowerCase();
  return (
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('fetch failed') ||
    lower.includes('network')
  );
}

function formatErrorReason(error: unknown, message: string): string {
  const status = getErrorStatus(error, message);
  if (isHighDemand503(error, message)) return 'high demand (503)';
  if (isDailyQuota429(error, message)) return 'quota limit (429)';
  if (status === 429 || isQuotaError(error, message)) return 'rate limit (429)';
  if (
    status === 504 ||
    message.toLowerCase().includes('timeout') ||
    message.toLowerCase().includes('timed out')
  ) {
    return 'timeout';
  }
  if (status && status >= 500) return `server error (${status})`;
  return 'temporary interruption';
}

function computeBackoffMs(attemptIndex: number): number {
  const exp = Math.min(
    RETRY_CONFIG.maxDelayMs,
    RETRY_CONFIG.initialDelayMs * Math.pow(2, attemptIndex)
  );
  return Math.round(exp * (0.5 + Math.random() * 0.5));
}

async function sleepWithAbort(ms: number, shouldAbort?: () => boolean): Promise<boolean> {
  if (ms <= 0) return !shouldAbort?.();
  const step = 100;
  let elapsed = 0;
  while (elapsed < ms) {
    if (shouldAbort?.()) return false;
    const wait = Math.min(step, ms - elapsed);
    await new Promise((resolve) => setTimeout(resolve, wait));
    elapsed += wait;
  }
  return !shouldAbort?.();
}

function isModelCoolingDown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function markModelCooldown(model: string, durationMs = MODEL_COOLDOWN_MS) {
  modelCooldownUntil.set(model, Date.now() + durationMs);
}

function getOrderedModels(preferFast = false): string[] {
  const preferredOrder = preferFast
    ? [FAST_CHAT_MODEL, ...MODEL_CHAIN.filter((m) => m !== FAST_CHAT_MODEL)]
    : [...MODEL_CHAIN];
  const healthy = preferredOrder.filter((m) => !isModelCoolingDown(m));
  const cooling = preferredOrder.filter((m) => isModelCoolingDown(m));
  return [...healthy, ...cooling];
}

function getModelCooldownSnapshot() {
  const now = Date.now();
  return MODEL_CHAIN.map((model) => {
    const until = modelCooldownUntil.get(model) || 0;
    return {
      model,
      coolingDown: until > now,
      cooldownRemainingSec: until > now ? Math.ceil((until - now) / 1000) : 0,
    };
  });
}

function sanitizeImagePart(img: { data?: string; mimeType?: string }) {
  if (!img || typeof img.data !== 'string' || !img.data.length) return null;
  // Cap single image payload at ~6MB base64 string
  if (img.data.length > 6_000_000) return null;
  const mimeType = ALLOWED_IMAGE_MIMES.has(String(img.mimeType)) ? String(img.mimeType) : 'image/jpeg';
  return { type: 'image' as const, mime_type: mimeType, data: img.data };
}

interface RetryEvent {
  type: 'retrying' | 'fallback';
  model: string;
  fromModel?: string;
  attempt: number;
  maxAttempts: number;
  delayMs?: number;
  reason: string;
}

async function runWithRetryAndFallback<T>(
  operationName: string,
  models: string[],
  executor: (model: string, timeoutMs: number) => Promise<T>,
  options?: {
    shouldAbort?: () => boolean;
    onEvent?: (event: RetryEvent) => void;
    allowSearchHard429Stop?: boolean;
  }
): Promise<{ result: T; modelUsed: string; usedFallback: boolean; attemptsMade: number }> {
  const orderedModels = models.length > 0 ? models : MODEL_CHAIN;
  const primaryModel = orderedModels[0];
  let lastError: unknown = null;
  let attemptsMade = 0;
  let previousFailedModel: string | undefined;

  for (let mIdx = 0; mIdx < orderedModels.length; mIdx++) {
    const model = orderedModels[mIdx];
    const isPrimary = model === PRIMARY_CHAT_MODEL;
    const isCooling = isModelCoolingDown(model);
    const maxAttempts = isCooling
      ? 1
      : isPrimary
        ? RETRY_CONFIG.primaryMaxAttempts
        : RETRY_CONFIG.fallbackMaxAttempts;
    const timeoutMs = isPrimary ? RETRY_CONFIG.primaryTimeoutMs : RETRY_CONFIG.fallbackTimeoutMs;

    if (mIdx > 0 && previousFailedModel) {
      options?.onEvent?.({
        type: 'fallback',
        model,
        fromModel: previousFailedModel,
        attempt: 1,
        maxAttempts,
        reason: formatErrorReason(lastError, extractErrorMessage(lastError, '')),
      });
    }

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (options?.shouldAbort?.()) {
        throw new Error('Request cancelled by client.');
      }

      attemptsMade += 1;
      try {
        const result = await executor(model, timeoutMs);
        modelCooldownUntil.delete(model);
        return {
          result,
          modelUsed: model,
          usedFallback: model !== primaryModel && model !== PRIMARY_CHAT_MODEL,
          attemptsMade,
        };
      } catch (err) {
        lastError = err;
        const msg = extractErrorMessage(err, `Request failed on ${model}.`);
        const reason = formatErrorReason(err, msg);
        console.warn(`[${operationName}] ${model} attempt ${attempt}/${maxAttempts} failed (${reason}): ${msg}`);
        diagnostics.recordModelOutcome(model, false, false, 0, 0, 0);

        if (options?.shouldAbort?.()) {
          throw err;
        }

        const quota429 = isQuotaError(err, msg);
        const daily429 = isDailyQuota429(err, msg);
        const hasNextHealthyModel =
          mIdx < orderedModels.length - 1 && !isModelCoolingDown(orderedModels[mIdx + 1]);

        if (options?.allowSearchHard429Stop && quota429) {
          if (daily429 && msg.toLowerCase().includes(model.toLowerCase())) {
            markModelCooldown(model, 15 * 60_000);
          }
          // When Search tool triggers 429, stop immediately so runChatStream(false) handles fallback without delay
          throw err;
        }

        if (quota429) {
          markModelCooldown(model, daily429 ? 15 * 60_000 : MODEL_COOLDOWN_MS);
          if (hasNextHealthyModel) {
            break;
          }
          if (isHardBillingQuota429(err, msg)) {
            throw err;
          }
        }

        if (!isRetryableError(err, msg)) {
          if (hasNextHealthyModel && isHardBillingQuota429(err, msg)) {
            markModelCooldown(model, 15 * 60_000);
            break;
          }
          throw err;
        }

        if (isHighDemand503(err, msg)) {
          markModelCooldown(model);
          if (hasNextHealthyModel) {
            break;
          }
        }

        if (attempt < maxAttempts) {
          const delayMs = computeBackoffMs(attempt - 1);
          options?.onEvent?.({
            type: 'retrying',
            model,
            attempt,
            maxAttempts,
            delayMs,
            reason,
          });
          const canContinue = await sleepWithAbort(delayMs, options?.shouldAbort);
          if (!canContinue) {
            throw new Error('Request cancelled by client.');
          }
        } else if (isPrimary) {
          markModelCooldown(model, 45_000);
        }
      }
    }

    previousFailedModel = model;
  }

  throw lastError || new Error('All configured Gemini models are temporarily unavailable.');
}

// Per-route sliding-window rate limiters
const chatRateLimiter = createRateLimiter({ name: 'chat', windowMs: 60_000, maxRequests: 30 });
const extractRateLimiter = createRateLimiter({ name: 'memory extraction', windowMs: 60_000, maxRequests: 30 });
const ttsRateLimiter = createRateLimiter({ name: 'voice synthesis', windowMs: 60_000, maxRequests: 20 });
const transcribeRateLimiter = createRateLimiter({ name: 'transcription', windowMs: 60_000, maxRequests: 15 });
const diagnosticsRateLimiter = createRateLimiter({ name: 'diagnostics', windowMs: 60_000, maxRequests: 30 });
const accountRateLimiter = createRateLimiter({ name: 'account', windowMs: 60_000, maxRequests: 20 });

// API: Verified Account Metadata & Daily Usage (Subscription-Ready)
app.get('/api/account/me', requireAuth, accountRateLimiter, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const dailyUsage = getUserDailyUsage(user.uid);
  res.json({
    uid: user.uid,
    email: user.email,
    emailVerified: user.emailVerified,
    name: user.name,
    signInProvider: user.signInProvider,
    plan: 'free',
    subscriptionStatus: 'none',
    limits: PLAN_LIMITS.free,
    dailyUsage,
  });
});

// API: Clear server-side account usage state during self-service account deletion
app.post('/api/account/deleted', requireAuth, accountRateLimiter, (req: AuthedRequest, res: Response) => {
  clearUserUsageRecord(req.authUser!.uid);
  res.json({ ok: true });
});

// API: Multi-turn Chat with Intelligent Routing, Memory Relevance, Context Compression, Search Fallback & Streaming SSE
app.post('/api/chat', requireAuth, chatRateLimiter, async (req: AuthedRequest, res: Response) => {
  const reqStart = Date.now();
  let ttfbMs = 0;
  const authUid = req.authUser!.uid;

  try {
    const quota = checkUserDailyQuota(authUid);
    if (!quota.allowed) {
      res.status(429).json({
        error: quota.reason || 'Daily usage limit reached on the Free Plan.',
        code: 'daily_quota_exceeded',
        dailyUsage: quota.usage,
      });
      return;
    }

    const body = (req.body || {}) as ChatRequestBody;
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const mode: VibeMode = ALLOWED_MODES.has(body.mode as VibeMode) ? (body.mode as VibeMode) : 'electric';
    const enableSearch = Boolean(body.enableSearch);
    const userThinkingLevel: ThinkingLevel = ALLOWED_THINKING.has(body.thinkingLevel as ThinkingLevel)
      ? (body.thinkingLevel as ThinkingLevel)
      : 'low';
    const memories = Array.isArray(body.memories) ? body.memories.slice(0, 120) : [];
    const sessionSummaries = Array.isArray(body.sessionSummaries) ? body.sessionSummaries.slice(0, 8) : [];
    const currentSessionSummary =
      typeof body.currentSessionSummary === 'string' ? body.currentSessionSummary.slice(0, 1200) : undefined;
    const userPreferences = body.userPreferences;

    if (!rawMessages.length) {
      diagnostics.recordRequest('/api/chat', Date.now() - reqStart, true);
      res.status(400).json({ error: 'No messages provided.' });
      return;
    }

    // Optimize conversation history: prune older images & fit within token budget
    const historyPlan = optimizeConversationHistory(rawMessages, 20, 5500);
    if (historyPlan.imagesPruned > 0) {
      diagnostics.recordImagesPruned(historyPlan.imagesPruned);
    }

    const boundedMessages = historyPlan.messages;
    const currentMsg = boundedMessages[boundedMessages.length - 1];
    const prevMessages = boundedMessages.slice(0, -1);
    const latestUserText = typeof currentMsg?.content === 'string' ? currentMsg.content : '';
    const hasCurrentImages = Array.isArray(currentMsg?.images) && currentMsg.images.length > 0;

    // Task complexity classification & smart model/thinking/search routing
    const classification = classifyTask(
      latestUserText,
      hasCurrentImages,
      mode,
      userThinkingLevel,
      enableSearch
    );
    diagnostics.recordTask(classification.taskType);

    if (enableSearch && !classification.warrantsSearch) {
      diagnostics.recordSearch('skipped');
    }

    // Relevance-scored memory retrieval (never pollute simple queries with unrelated memories)
    const recentContextText = prevMessages
      .slice(-4)
      .map((m) => m.content || '')
      .join(' ');
    const memorySelection = selectRelevantMemories(
      memories,
      latestUserText,
      recentContextText,
      classification.taskType,
      10
    );
    diagnostics.recordMemorySelection(memorySelection.selected.length, memorySelection.total);

    const buildInputPayload = () => {
      const inputSteps: any[] = [];
      for (const msg of prevMessages) {
        if (msg.role === 'user') {
          const contentParts: any[] = [];
          for (const img of msg.images || []) {
            const safeImg = sanitizeImagePart(img);
            if (safeImg) contentParts.push(safeImg);
          }
          contentParts.push({ type: 'text', text: (msg.content || ' ').slice(0, 16000) });
          inputSteps.push({ type: 'user_input', content: contentParts });
        } else {
          inputSteps.push({
            type: 'model_output',
            content: [{ type: 'text', text: (msg.content || ' ').slice(0, 16000) }],
          });
        }
      }

      const currentParts: any[] = [];
      for (const img of currentMsg.images || []) {
        const safeImg = sanitizeImagePart(img);
        if (safeImg) currentParts.push(safeImg);
      }
      currentParts.push({ type: 'text', text: (latestUserText || ' ').slice(0, 24000) });

      if (inputSteps.length === 0) {
        return currentParts.length === 1 && currentParts[0].type === 'text'
          ? currentParts[0].text
          : currentParts;
      }
      inputSteps.push({ type: 'user_input', content: currentParts });
      return inputSteps;
    };

    const finalInput = buildInputPayload();

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let streamedAnyDelta = false;
    let fullText = '';
    const citationsMap = new Map<string, { url: string; title?: string }>();
    let usedSearch = false;
    let searchFallbackReason: string | undefined;
    let searchApplied = classification.warrantsSearch;
    let reportedInputTokens = 0;
    let reportedOutputTokens = 0;

    const extractCitationsFromStep = (step: any) => {
      if (!step) return;
      if (step.type === 'google_search_call' || step.type === 'google_search_result') {
        usedSearch = true;
      }
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url && !citationsMap.has(ann.url)) {
                citationsMap.set(ann.url, { url: ann.url, title: ann.title || ann.url });
              }
            }
          }
        }
      }
    };

    const runChatStream = async (useSearchTool: boolean) => {
      const systemInstruction = buildSystemInstruction({
        mode,
        taskType: classification.taskType,
        memories: memorySelection.selected,
        sessionSummaries,
        currentSessionSummary,
        userPreferences,
        warrantsSearch: useSearchTool,
        searchFallbackHappened: Boolean(searchFallbackReason),
      });

      const estimatedInputTokens =
        estimateTokens(systemInstruction) +
        boundedMessages.reduce(
          (sum, m) => sum + estimateTokens(m.content || '') + (m.images?.length || 0) * 250,
          0
        );

      const orderedModels = getOrderedModels(classification.preferFastModel);
      const tools: any[] = useSearchTool ? [{ type: 'google_search' }] : [];

      if (useSearchTool) {
        diagnostics.recordSearch('attempted');
      }

      const outcome = await runWithRetryAndFallback(
        'api/chat',
        orderedModels,
        async (model, timeoutMs) => {
          const effectiveThinking: ThinkingLevel =
            model === 'gemini-3.5-flash-lite'
              ? classification.recommendedThinking
              : classification.recommendedThinking;

          const stream = await ai.interactions.create(
            {
              model,
              input: finalInput,
              system_instruction: systemInstruction,
              generation_config: {
                thinking_level: effectiveThinking,
              },
              tools: tools.length > 0 ? tools : undefined,
              stream: true,
              store: false,
            },
            {
              retries: { strategy: 'none' },
              timeout_ms: timeoutMs,
            }
          );

          let attemptText = '';
          for await (const event of stream) {
            if (clientClosed || res.writableEnded) break;

            if (event.event_type === 'step.delta' && event.delta?.type === 'text' && event.delta.text) {
              if (!streamedAnyDelta) {
                ttfbMs = Date.now() - reqStart;
                diagnostics.recordTtfb(ttfbMs);
                if (model !== orderedModels[0]) {
                  res.write(
                    `data: ${JSON.stringify({ type: 'status', status: 'streaming', model })}\n\n`
                  );
                }
              }
              streamedAnyDelta = true;
              attemptText += event.delta.text;
              fullText = attemptText;
              res.write(`data: ${JSON.stringify({ type: 'delta', text: event.delta.text })}\n\n`);
            }

            if (event.event_type === 'step.start') {
              const step = (event as any).step;
              if (step?.type === 'google_search_call') {
                usedSearch = true;
                res.write(`data: ${JSON.stringify({ type: 'status', status: 'searching' })}\n\n`);
              }
            }

            if (event.event_type === 'step.stop') {
              extractCitationsFromStep((event as any).step);
            }

            if (event.event_type === 'interaction.completed') {
              const interactionObj = (event as any).interaction;
              for (const step of interactionObj?.steps ?? []) {
                extractCitationsFromStep(step);
              }
              const usage = interactionObj?.usage;
              if (usage) {
                reportedInputTokens =
                  Number(usage.total_input_tokens ?? usage.input_tokens ?? usage.prompt_tokens ?? 0) || 0;
                reportedOutputTokens =
                  Number(usage.total_output_tokens ?? usage.output_tokens ?? usage.candidates_tokens ?? 0) || 0;
              }
            }
          }

          if (!clientClosed && !res.writableEnded && !attemptText.trim()) {
            throw new Error(`503 Empty response stream from ${model}`);
          }
          return { attemptText, estimatedInputTokens };
        },
        {
          shouldAbort: () => clientClosed || res.writableEnded || streamedAnyDelta,
          allowSearchHard429Stop: useSearchTool,
          onEvent: (event) => {
            if (clientClosed || res.writableEnded || streamedAnyDelta) return;
            res.write(
              `data: ${JSON.stringify({
                type: 'status',
                status: event.type,
                model: event.model,
                fromModel: event.fromModel,
                attempt: event.attempt,
                maxAttempts: event.maxAttempts,
                delayMs: event.delayMs,
                reason: event.reason,
              })}\n\n`
            );
          },
        }
      );

      return { ...outcome, estimatedInputTokens };
    };

    let finalOutcome;
    try {
      finalOutcome = await runChatStream(classification.warrantsSearch);
    } catch (firstErr: any) {
      const firstMsg = extractErrorMessage(firstErr, 'Chat failed.');
      // Graceful Web Search degradation: if search quota/tool failed before any tokens streamed,
      // continue the conversation WITHOUT search and notify the user transparently.
      if (
        classification.warrantsSearch &&
        !streamedAnyDelta &&
        !clientClosed &&
        !res.writableEnded &&
        (isQuotaError(firstErr, firstMsg) || /google_search|grounding|search/i.test(firstMsg))
      ) {
        diagnostics.recordSearch('fallback');
        searchApplied = false;
        searchFallbackReason = isQuotaError(firstErr, firstMsg)
          ? 'Google Search quota exceeded (429) — answered without live web search'
          : 'Google Search unavailable — answered without live web search';
        res.write(
          `data: ${JSON.stringify({
            type: 'status',
            status: 'search_fallback',
            reason: searchFallbackReason,
          })}\n\n`
        );
        finalOutcome = await runChatStream(false);
      } else {
        throw firstErr;
      }
    }

    const totalLatencyMs = Date.now() - reqStart;
    const inputTokens = reportedInputTokens > 0 ? reportedInputTokens : finalOutcome.estimatedInputTokens;
    const outputTokens = reportedOutputTokens > 0 ? reportedOutputTokens : estimateTokens(fullText);
    const estimatedCostUsd = estimateCostUsd(finalOutcome.modelUsed, inputTokens, outputTokens);

    diagnostics.recordModelOutcome(
      finalOutcome.modelUsed,
      true,
      finalOutcome.modelUsed !== PRIMARY_CHAT_MODEL,
      inputTokens,
      outputTokens,
      estimatedCostUsd
    );
    diagnostics.recordRequest('/api/chat', totalLatencyMs, false);

    const dailyUsage = recordUserDailyUsage(authUid, {
      messages: 1,
      tokens: inputTokens + outputTokens,
      searches: searchApplied && usedSearch ? 1 : 0,
    });

    if (!clientClosed && !res.writableEnded) {
      const citations = Array.from(citationsMap.values()).slice(0, 20);
      res.write(
        `data: ${JSON.stringify({
          type: 'done',
          fullText,
          citations,
          usedSearch,
          modelUsed: finalOutcome.modelUsed,
          usedFallback: finalOutcome.modelUsed !== PRIMARY_CHAT_MODEL,
          meta: {
            taskType: classification.taskType,
            effectiveThinkingLevel: classification.recommendedThinking,
            latencyMs: totalLatencyMs,
            ttfbMs,
            inputTokens,
            outputTokens,
            totalTokens: inputTokens + outputTokens,
            estimatedCostUsd,
            memoriesInjected: memorySelection.selected.length,
            memoriesTotal: memorySelection.total,
            searchApplied: searchApplied && usedSearch,
            searchSkippedReason: classification.searchSkipReason,
            searchFallbackReason,
            dailyUsage,
          },
        })}\n\n`
      );
      res.end();
    }
  } catch (error: any) {
    const rawMsg = extractErrorMessage(error, 'Failed to generate response from Hipe.');
    const status = getErrorStatus(error, rawMsg) || 500;
    const isQuota429 = isQuotaError(error, rawMsg);
    const isUnavailable503 = isHighDemand503(error, rawMsg);
    console.error('Chat error:', rawMsg);
    diagnostics.recordRequest('/api/chat', Date.now() - reqStart, true);
    diagnostics.recordError('/api/chat', isQuota429 ? 429 : isUnavailable503 ? 503 : status, rawMsg);

    const errorMessage = isQuota429
      ? 'Google API quota exceeded (429). If using Real-Time Google Search, check your plan/billing in Settings > Secrets or turn Web Search off to continue chatting.'
      : isUnavailable503
        ? `Hipe's AI models (${MODEL_CHAIN.join(', ')}) are temporarily experiencing high demand (503). Your message has been preserved—please retry in a moment.`
        : rawMsg;

    if (res.writableEnded) return;
    if (res.headersSent) {
      res.write(
        `data: ${JSON.stringify({
          type: 'error',
          error: errorMessage,
          isQuota429,
          isRetryable: isRetryableError(error, rawMsg),
          status: isQuota429 ? 429 : isUnavailable503 ? 503 : status,
        })}\n\n`
      );
      res.end();
    } else {
      res.status(isQuota429 ? 429 : isUnavailable503 ? 503 : status).json({
        error: errorMessage,
        isQuota429,
        isRetryable: isRetryableError(error, rawMsg),
      });
    }
  }
});

// API: Automatic Memory & Preference Extraction + Rolling Session Summary (gated & deduplicated)
app.post('/api/memory/extract', requireAuth, extractRateLimiter, async (req: AuthedRequest, res: Response) => {
  const reqStart = Date.now();
  try {
    const {
      latestUserMessage,
      latestAssistantMessage = '',
      existingMemories = [],
      currentSummary = '',
      currentTitle = 'New Spark',
      messageCount = 0,
    } = req.body as {
      latestUserMessage: string;
      latestAssistantMessage?: string;
      existingMemories?: MemoryInput[];
      currentSummary?: string;
      currentTitle?: string;
      messageCount?: number;
    };

    if (!latestUserMessage || typeof latestUserMessage !== 'string') {
      diagnostics.recordRequest('/api/memory/extract', Date.now() - reqStart, true);
      res.status(400).json({ error: 'latestUserMessage is required.' });
      return;
    }

    // Server-side efficiency gate: skip trivial exchanges with zero memory signal
    const gate = shouldRunMemoryExtraction(latestUserMessage, currentTitle, messageCount);
    if (!gate.shouldRun) {
      diagnostics.recordExtraction(false);
      diagnostics.recordRequest('/api/memory/extract', Date.now() - reqStart, false);
      res.json({
        newMemories: [],
        sessionSummary: currentSummary,
        suggestedTitle: '',
        skipped: true,
        reason: gate.reason,
      });
      return;
    }
    diagnostics.recordExtraction(true);

    const existingList = existingMemories
      .slice(0, 50)
      .map((m) => `- [${m.category}] ${m.content}`)
      .join('\n');

    const prompt = `Analyze the latest conversation exchange and extract durable user memories/preferences plus an updated session summary.

Existing stored memories (DO NOT duplicate or rephrase these):
${existingList || '(none yet)'}

Previous session summary:
${String(currentSummary || '').slice(0, 600) || '(none yet)'}

Current session title: "${String(currentTitle || 'New Spark').slice(0, 100)}"

Latest User Message:
"""
${latestUserMessage.slice(0, 2200)}
"""

Latest Assistant Response:
"""
${String(latestAssistantMessage || '').slice(0, 1600)}
"""

Rules:
1. Only extract durable, high-value facts worth remembering across future sessions ("preference", "identity", "project", "goal", "fact").
2. Skip fleeting questions, greetings, math, or facts already covered above.
3. Keep each memory under 140 characters, third-person ("User prefers...", "User is building...").
4. Return [] for "newMemories" if nothing durable was revealed.
5. Keep "sessionSummary" concise (1-2 sentences, under 360 chars).
6. Provide a crisp 3-5 word "suggestedTitle" ONLY if Current session title is "New Spark".`;

    // Always prefer fastest healthy model for background extraction to keep costs near-zero
    const { result: interaction, modelUsed } = await runWithRetryAndFallback(
      'api/memory/extract',
      getOrderedModels(true),
      (model, timeoutMs) =>
        ai.interactions.create(
          {
            model,
            input: prompt,
            generation_config: { thinking_level: 'minimal' },
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  newMemories: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        category: {
                          type: 'string',
                          enum: ['preference', 'identity', 'project', 'goal', 'fact'],
                        },
                        content: { type: 'string' },
                        confidence: { type: 'number' },
                      },
                      required: ['category', 'content', 'confidence'],
                    },
                  },
                  sessionSummary: { type: 'string' },
                  suggestedTitle: { type: 'string' },
                },
                required: ['newMemories', 'sessionSummary', 'suggestedTitle'],
              },
            },
          },
          { retries: { strategy: 'none' }, timeout_ms: timeoutMs }
        )
    );

    const rawText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawText);

    const existingContents = existingMemories.map((m) => String(m.content || ''));
    const acceptedMemories: Array<{ category: string; content: string; confidence: number }> = [];
    for (const item of Array.isArray(parsed.newMemories) ? parsed.newMemories.slice(0, 5) : []) {
      const content = typeof item?.content === 'string' ? item.content.trim().slice(0, 200) : '';
      const confidence = typeof item?.confidence === 'number' ? item.confidence : 0.85;
      if (!content || confidence < 0.65) continue;
      if (isDuplicateMemory(content, [...existingContents, ...acceptedMemories.map((m) => m.content)])) {
        continue;
      }
      acceptedMemories.push({
        category: item.category || 'fact',
        content,
        confidence: Math.min(1, Math.max(0.5, confidence)),
      });
    }

    const inTok = estimateTokens(prompt);
    const outTok = estimateTokens(rawText);
    diagnostics.recordModelOutcome(modelUsed, true, modelUsed !== PRIMARY_CHAT_MODEL, inTok, outTok, estimateCostUsd(modelUsed, inTok, outTok));
    diagnostics.recordRequest('/api/memory/extract', Date.now() - reqStart, false);

    res.json({
      newMemories: acceptedMemories,
      sessionSummary: typeof parsed.sessionSummary === 'string' ? parsed.sessionSummary.slice(0, 950) : currentSummary,
      suggestedTitle: typeof parsed.suggestedTitle === 'string' ? parsed.suggestedTitle.slice(0, 100) : '',
      modelUsed,
    });
  } catch (error: any) {
    const rawMsg = extractErrorMessage(error, 'Failed to extract memories.');
    console.error('Memory extraction error:', rawMsg);
    const status = isQuotaError(error, rawMsg) ? 429 : isHighDemand503(error, rawMsg) ? 503 : 500;
    diagnostics.recordRequest('/api/memory/extract', Date.now() - reqStart, true);
    diagnostics.recordError('/api/memory/extract', status, rawMsg);
    res.status(status).json({ error: rawMsg });
  }
});

// API: Text-to-Speech (TTS) with LRU caching
app.post('/api/tts', requireAuth, ttsRateLimiter, async (req: AuthedRequest, res: Response) => {
  const reqStart = Date.now();
  try {
    const { text, voice = 'Kore' } = req.body || {};
    if (!text || typeof text !== 'string') {
      diagnostics.recordRequest('/api/tts', Date.now() - reqStart, true);
      res.status(400).json({ error: 'Text string is required.' });
      return;
    }

    const safeVoice = ALLOWED_VOICES.has(String(voice)) ? String(voice) : 'Kore';
    const cleanSpeechText = text
      .replace(/```[\s\S]*?```/g, ' [Code omitted for audio] ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_~#]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1500);

    if (!cleanSpeechText) {
      res.status(400).json({ error: 'No speakable text provided.' });
      return;
    }

    const cacheKey = crypto
      .createHash('sha256')
      .update(`${safeVoice}:${cleanSpeechText}`)
      .digest('hex');
    const cached = ttsCache.get(cacheKey);
    if (cached) {
      diagnostics.recordTtsCache(true);
      diagnostics.recordRequest('/api/tts', Date.now() - reqStart, false);
      res.setHeader('X-Cache', 'HIT');
      res.json(cached);
      return;
    }
    diagnostics.recordTtsCache(false);

    const { result: interaction, modelUsed } = await runWithRetryAndFallback(
      'api/tts',
      ['gemini-3.8-flash-lite-tts'],
      (model, timeoutMs) =>
        audioAi.interactions.create(
          {
            model,
            input: [
              {
                type: 'text',
                text: cleanSpeechText,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: 'Expressive, vibrant, charismatic, articulate',
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [{ language: 'en-US', voice: safeVoice }],
            },
            store: false,
          },
          { retries: { strategy: 'none' }, timeout_ms: timeoutMs }
        )
    );

    const audio = interaction.output_audio;
    if (!audio?.data) {
      diagnostics.recordRequest('/api/tts', Date.now() - reqStart, true);
      res.status(502).json({ error: 'No audio generated.' });
      return;
    }

    const payload = { audioBase64: audio.data, mimeType: 'audio/wav' };
    ttsCache.set(cacheKey, payload, audio.data.length);
    diagnostics.recordModelOutcome(modelUsed, true, false, estimateTokens(cleanSpeechText), 0, 0);
    diagnostics.recordRequest('/api/tts', Date.now() - reqStart, false);

    res.setHeader('X-Cache', 'MISS');
    res.json(payload);
  } catch (error: any) {
    const rawMsg = extractErrorMessage(error, 'Failed to synthesize speech.');
    console.error('TTS error:', rawMsg);
    const status = isQuotaError(error, rawMsg) ? 429 : isHighDemand503(error, rawMsg) ? 503 : 500;
    diagnostics.recordRequest('/api/tts', Date.now() - reqStart, true);
    diagnostics.recordError('/api/tts', status, rawMsg);
    res.status(status).json({ error: rawMsg });
  }
});

// API: Fallback static audio transcription
app.post('/api/transcribe', requireAuth, transcribeRateLimiter, async (req: AuthedRequest, res: Response) => {
  const reqStart = Date.now();
  try {
    const { audioBase64, mimeType = 'audio/webm' } = req.body || {};
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      diagnostics.recordRequest('/api/transcribe', Date.now() - reqStart, true);
      res.status(400).json({ error: 'audioBase64 is required.' });
      return;
    }

    const { result: interaction, modelUsed } = await runWithRetryAndFallback(
      'api/transcribe',
      ['gemini-3.5-transcribe'],
      (model, timeoutMs) =>
        audioAi.interactions.create(
          {
            model,
            input: [
              { type: 'audio', data: audioBase64, mime_type: mimeType },
              { type: 'text', text: 'Transcribe this audio accurately without commentary.' },
            ],
            store: false,
          },
          { retries: { strategy: 'none' }, timeout_ms: timeoutMs }
        )
    );

    const transcript = (interaction.output_text || '').trim();
    diagnostics.recordModelOutcome(modelUsed, true, false, 0, estimateTokens(transcript), 0);
    diagnostics.recordRequest('/api/transcribe', Date.now() - reqStart, false);
    res.json({ transcript });
  } catch (error: any) {
    const rawMsg = extractErrorMessage(error, 'Failed to transcribe audio.');
    console.error('Transcription error:', rawMsg);
    const status = isQuotaError(error, rawMsg) ? 429 : isHighDemand503(error, rawMsg) ? 503 : 500;
    diagnostics.recordRequest('/api/transcribe', Date.now() - reqStart, true);
    diagnostics.recordError('/api/transcribe', status, rawMsg);
    res.status(status).json({ error: rawMsg });
  }
});

// API: Safe Health & Model Failover Status (no secrets exposed)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    hasApiKey: Boolean(process.env.GEMINI_API_KEY),
    authConfigured: Boolean(getFirebaseProjectIdSafe()),
    primaryModel: PRIMARY_CHAT_MODEL,
    fastModel: FAST_CHAT_MODEL,
    fallbackModels: FALLBACK_CHAT_MODELS,
    models: getModelCooldownSnapshot(),
  });
});

// API: Self-Diagnostics & Efficiency Snapshot (zero sensitive credentials or user prompts)
app.get('/api/diagnostics', requireAuth, diagnosticsRateLimiter, (_req: AuthedRequest, res: Response) => {
  const snapshot = diagnostics.snapshot(getModelCooldownSnapshot(), ttsCache.stats());
  res.json({
    status: 'ok',
    hasApiKey: Boolean(process.env.GEMINI_API_KEY),
    primaryModel: PRIMARY_CHAT_MODEL,
    fastModel: FAST_CHAT_MODEL,
    fallbackModels: FALLBACK_CHAT_MODELS,
    ...snapshot,
  });
});

// Return JSON 404 for unknown /api routes instead of falling back to index.html
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API route not found.' });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : undefined,
        watch: disableHmr ? null : {},
        ws: { server: httpServer },
        allowedHosts: ['.run.app'],
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        maxAge: '1d',
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  const wss = new WebSocketServer({ noServer: true });
  httpServer.on('upgrade', (request, socket, head) => {
    const rawUrl = request.url || '';
    const parsedUrl = new URL(rawUrl, 'http://localhost');
    if (parsedUrl.pathname !== '/api/transcribe-live') return;

    const token = parsedUrl.searchParams.get('token') || '';
    if (!token) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    verifyFirebaseIdToken(token)
      .then(() => {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      })
      .catch(() => {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
      });
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let closed = false;
    diagnostics.adjustLiveSockets(1);

    const sessionPromise = liveAi.live.connect({
      model: 'gemini-3.5-transcribe-live',
      config: {
        responseModalities: [Modality.TEXT],
        inputAudioTranscription: {},
      },
      callbacks: {
        onopen: () => {
          if (!closed && clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'ready' }));
          }
        },
        onmessage: (message: LiveServerMessage) => {
          if (closed || clientWs.readyState !== WebSocket.OPEN) return;
          const content = message.serverContent;
          if (content?.interimInputTranscription?.text) {
            clientWs.send(
              JSON.stringify({
                type: 'interim',
                text: content.interimInputTranscription.text,
              })
            );
          }
          if (content?.inputTranscription?.text) {
            clientWs.send(
              JSON.stringify({
                type: 'final',
                text: content.inputTranscription.text,
              })
            );
          }
        },
        onerror: (err: any) => {
          const errMsg = extractErrorMessage(err, 'Live transcription session error.');
          console.error('Gemini Live transcription error:', errMsg);
          diagnostics.recordError('/api/transcribe-live', 500, errMsg, 'gemini-3.5-transcribe-live');
          if (!closed && clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'error', error: errMsg }));
          }
        },
        onclose: () => {
          if (!closed && clientWs.readyState === WebSocket.OPEN) {
            clientWs.close();
          }
        },
      },
    });

    sessionPromise.catch((err) => {
      const errMsg = extractErrorMessage(err, 'Could not start live transcription session.');
      console.error('Failed to connect Gemini Live transcription:', errMsg);
      diagnostics.recordError('/api/transcribe-live', 500, errMsg, 'gemini-3.5-transcribe-live');
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'error', error: errMsg }));
        clientWs.close();
      }
    });

    clientWs.on('message', async (raw) => {
      if (closed) return;
      try {
        const parsed = JSON.parse(raw.toString());
        if (parsed.audio && typeof parsed.audio === 'string' && parsed.audio.length < 250_000) {
          const session = await sessionPromise;
          if (!closed) {
            session.sendRealtimeInput({
              audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          }
        }
      } catch (err) {
        console.warn('Error forwarding audio frame:', err);
      }
    });

    clientWs.on('close', async () => {
      if (!closed) {
        closed = true;
        diagnostics.adjustLiveSockets(-1);
      }
      try {
        const session = await sessionPromise;
        session.close();
      } catch {
        // ignore close error if session failed to connect
      }
    });
  });

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Hipe AI server running on http://0.0.0.0:${port}`);
  });

  // Graceful Cloud Run shutdown
  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down Hipe AI server gracefully...`);
    wss.clients.forEach((ws) => {
      try {
        ws.close();
      } catch {
        // ignore
      }
    });
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
