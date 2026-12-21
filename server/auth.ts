import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { Request, Response, NextFunction } from 'express';

// NOTE: Keep this module compatible with Node 22 native TypeScript strip-types:
// - No constructor parameter properties (constructor(private x))
// - No TypeScript enums or namespaces

export interface VerifiedAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  signInProvider: string;
}

export interface AuthedRequest extends Request {
  authUser?: VerifiedAuthUser;
}

interface JwkKey {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n: string;
  e: string;
}

interface CachedKeys {
  keys: Map<string, crypto.KeyObject>;
  expiresAt: number;
}

const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const SAFE_UID_PATTERN = /^[a-zA-Z0-9_\-]{1,128}$/;

let cachedProjectId: string | null = null;
let cachedJwks: CachedKeys | null = null;
let inflightJwksFetch: Promise<Map<string, crypto.KeyObject>> | null = null;

function resolveFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  const envId = (process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || '').trim();
  if (envId) {
    cachedProjectId = envId;
    return cachedProjectId;
  }
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const configPath = path.resolve(dir, '..', 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (parsed.projectId && typeof parsed.projectId === 'string') {
      cachedProjectId = parsed.projectId.trim();
      return cachedProjectId;
    }
  } catch {
    // ignore missing config
  }
  throw new Error('Firebase projectId is not configured for server token verification.');
}

function base64UrlToBuffer(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  const val = Number(match[1]);
  return Number.isFinite(val) && val > 60 ? Math.min(val, 21600) : 3600;
}

async function fetchPublicKeys(forceRefresh = false): Promise<Map<string, crypto.KeyObject>> {
  const now = Date.now();
  if (!forceRefresh && cachedJwks && cachedJwks.expiresAt > now) {
    return cachedJwks.keys;
  }
  if (inflightJwksFetch) {
    return inflightJwksFetch;
  }

  inflightJwksFetch = (async () => {
    try {
      const response = await fetch(JWKS_URL, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error(`Failed to fetch Firebase public keys (HTTP ${response.status}).`);
      }
      const data = (await response.json()) as { keys?: JwkKey[] };
      const map = new Map<string, crypto.KeyObject>();
      for (const jwk of data.keys || []) {
        if (!jwk || !jwk.kid || jwk.kty !== 'RSA' || !jwk.n || !jwk.e) continue;
        const keyObject = crypto.createPublicKey({
          key: { kty: 'RSA', n: jwk.n, e: jwk.e },
          format: 'jwk',
        });
        map.set(jwk.kid, keyObject);
      }
      if (map.size === 0) {
        throw new Error('Firebase public JWKS response contained no usable RSA keys.');
      }
      const maxAgeSec = parseMaxAgeSeconds(response.headers.get('cache-control'));
      cachedJwks = {
        keys: map,
        expiresAt: Date.now() + maxAgeSec * 1000,
      };
      return map;
    } finally {
      inflightJwksFetch = null;
    }
  })();

  return inflightJwksFetch;
}

export async function verifyFirebaseIdToken(token: string): Promise<VerifiedAuthUser> {
  if (!token || typeof token !== 'string') {
    throw new Error('Missing authentication token.');
  }
  const trimmed = token.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed authentication token.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;

  try {
    header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf8'));
    payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf8'));
  } catch {
    throw new Error('Invalid authentication token encoding.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported authentication token algorithm.');
  }

  let keys = await fetchPublicKeys(false);
  let publicKey = keys.get(header.kid);
  if (!publicKey) {
    keys = await fetchPublicKeys(true);
    publicKey = keys.get(header.kid);
  }
  if (!publicKey) {
    throw new Error('Unknown authentication token signing key.');
  }

  const signedContent = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = base64UrlToBuffer(sigB64);
  const validSig = crypto.verify('RSA-SHA256', signedContent, publicKey, signature);
  if (!validSig) {
    throw new Error('Authentication token signature verification failed.');
  }

  const projectId = resolveFirebaseProjectId();
  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;

  if (payload.iss !== expectedIssuer) {
    throw new Error('Authentication token issuer mismatch.');
  }
  if (payload.aud !== projectId) {
    throw new Error('Authentication token audience mismatch.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Authentication token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Authentication token issue time is invalid.');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    throw new Error('Authentication token auth_time is invalid.');
  }
  const uid = typeof payload.sub === 'string' ? payload.sub : '';
  if (!SAFE_UID_PATTERN.test(uid)) {
    throw new Error('Authentication token subject is invalid.');
  }

  const firebaseClaim =
    payload.firebase && typeof payload.firebase === 'object'
      ? (payload.firebase as { sign_in_provider?: string })
      : undefined;

  return {
    uid,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === 'string' ? payload.name.slice(0, 100) : '',
    signInProvider:
      typeof firebaseClaim?.sign_in_provider === 'string'
        ? firebaseClaim.sign_in_provider
        : 'unknown',
  };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 && token.length < 8192 ? token : null;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: 'Authentication required. Please sign in to continue.',
      code: 'auth_required',
    });
    return;
  }

  verifyFirebaseIdToken(token)
    .then((authUser) => {
      req.authUser = authUser;
      next();
    })
    .catch((err) => {
      const msg = err instanceof Error ? err.message : 'Invalid session token.';
      res.status(401).json({
        error: msg,
        code: 'auth_invalid',
      });
    });
}

// --- Sliding-Window In-Memory Rate Limiter ---
interface RateBucket {
  timestamps: number[];
  lastSeen: number;
}

export interface RateLimiterOptions {
  name: string;
  windowMs: number;
  maxRequests: number;
  keyFn?: (req: AuthedRequest) => string;
}

export function createRateLimiter(options: RateLimiterOptions) {
  const buckets = new Map<string, RateBucket>();
  const windowMs = options.windowMs;
  const maxRequests = options.maxRequests;
  const keyFn =
    options.keyFn ||
    ((req: AuthedRequest) => {
      if (req.authUser?.uid) return `uid:${req.authUser.uid}`;
      const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
      return `ip:${ip}`;
    });

  let opsSincePrune = 0;

  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const cutoff = now - windowMs;
    const key = keyFn(req);

    // Occasional bounded cleanup to prevent unbounded memory growth
    opsSincePrune += 1;
    if (opsSincePrune >= 200 || buckets.size > 5000) {
      opsSincePrune = 0;
      for (const [k, b] of buckets.entries()) {
        if (b.lastSeen < cutoff) buckets.delete(k);
      }
    }

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { timestamps: [], lastSeen: now };
      buckets.set(key, bucket);
    }

    bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
    bucket.lastSeen = now;

    if (bucket.timestamps.length >= maxRequests) {
      const oldest = bucket.timestamps[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('RateLimit-Limit', String(maxRequests));
      res.setHeader('RateLimit-Remaining', '0');
      res.status(429).json({
        error: `Too many requests for ${options.name}. Please wait ${retryAfterSec}s and try again.`,
        code: 'rate_limited',
        retryAfterSec,
      });
      return;
    }

    bucket.timestamps.push(now);
    res.setHeader('RateLimit-Limit', String(maxRequests));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, maxRequests - bucket.timestamps.length)));
    next();
  };
}

// --- Per-Account Daily Usage Limits (Subscription-Ready, Free Plan Active) ---
export const PLAN_LIMITS = {
  free: {
    planId: 'free' as const,
    label: 'Free Plan',
    dailyMessages: 100,
    dailyTokens: 200_000,
    dailySearches: 25,
    maxMemories: 250,
  },
  premium: {
    planId: 'premium' as const,
    label: 'Premium Plan (Coming Soon)',
    dailyMessages: 2000,
    dailyTokens: 4_000_000,
    dailySearches: 500,
    maxMemories: 2000,
  },
};

interface DailyUsageRecord {
  dateKey: string;
  messages: number;
  tokens: number;
  searches: number;
}

const dailyUsageByUid = new Map<string, DailyUsageRecord>();

function currentUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getUserDailyUsage(uid: string): DailyUsageRecord {
  const today = currentUtcDateKey();
  const existing = dailyUsageByUid.get(uid);
  if (!existing || existing.dateKey !== today) {
    const fresh: DailyUsageRecord = { dateKey: today, messages: 0, tokens: 0, searches: 0 };
    dailyUsageByUid.set(uid, fresh);
    return fresh;
  }
  return existing;
}

export function recordUserDailyUsage(
  uid: string,
  delta: { messages?: number; tokens?: number; searches?: number }
): DailyUsageRecord {
  const rec = getUserDailyUsage(uid);
  rec.messages += Math.max(0, Math.round(delta.messages || 0));
  rec.tokens += Math.max(0, Math.round(delta.tokens || 0));
  rec.searches += Math.max(0, Math.round(delta.searches || 0));
  return rec;
}

export function clearUserUsageRecord(uid: string): void {
  dailyUsageByUid.delete(uid);
}

export function checkUserDailyQuota(uid: string): { allowed: boolean; reason?: string; usage: DailyUsageRecord } {
  const usage = getUserDailyUsage(uid);
  const limits = PLAN_LIMITS.free;
  if (usage.messages >= limits.dailyMessages) {
    return {
      allowed: false,
      reason: `Daily message limit reached (${limits.dailyMessages}/day on the Free Plan). Your allowance resets at midnight UTC.`,
      usage,
    };
  }
  if (usage.tokens >= limits.dailyTokens) {
    return {
      allowed: false,
      reason: `Daily token budget reached (${limits.dailyTokens.toLocaleString()} tokens on the Free Plan). Your allowance resets at midnight UTC.`,
      usage,
    };
  }
  return { allowed: true, usage };
}

export function getFirebaseProjectIdSafe(): string {
  try {
    return resolveFirebaseProjectId();
  } catch {
    return '';
  }
}
