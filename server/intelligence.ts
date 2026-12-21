export type VibeMode = 'electric' | 'focus' | 'creative' | 'zen' | 'roast';
export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';
export type TaskType = 'simple' | 'creative' | 'coding' | 'research' | 'complex';

export interface ChatMessageInput {
  role: 'user' | 'assistant';
  content: string;
  images?: { data: string; mimeType: string }[];
}

export interface MemoryInput {
  category: string;
  content: string;
  pinned?: boolean;
  confidence?: number;
  updatedAt?: number;
}

export interface SessionSummaryInput {
  title: string;
  summary: string;
}

export interface UserPreferencesInput {
  displayName?: string;
  customInstructions?: string;
}

export interface TaskClassification {
  taskType: TaskType;
  recommendedThinking: ThinkingLevel;
  preferFastModel: boolean;
  warrantsSearch: boolean;
  searchSkipReason?: string;
  reason: string;
}

// Reference estimated API pricing (USD per 1M tokens) for cost awareness telemetry.
// Free-tier usage incurs $0 billing; these estimates help track token efficiency.
const MODEL_PRICING_PER_1M: Record<string, { input: number; output: number }> = {
  'gemini-3.5-flash-lite': { input: 0.1, output: 0.4 },
  'gemini-helium': { input: 0.3, output: 2.5 },
  'gemini-4-hydrogen': { input: 1.25, output: 5.0 },
  default: { input: 0.3, output: 1.5 },
};

const STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was',
  'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man', 'new', 'now',
  'old', 'see', 'two', 'way', 'who', 'did', 'its', 'let', 'put', 'say', 'she', 'too',
  'use', 'that', 'with', 'have', 'this', 'will', 'your', 'from', 'they', 'know', 'want',
  'been', 'good', 'much', 'some', 'time', 'very', 'when', 'come', 'here', 'just', 'like',
  'long', 'make', 'many', 'more', 'only', 'over', 'such', 'take', 'than', 'them', 'well',
  'were', 'what', 'into', 'also', 'back', 'even', 'give', 'most', 'work', 'about', 'after',
  'could', 'first', 'other', 'their', 'there', 'these', 'think', 'those', 'which', 'would',
  'user', 'hipe', 'please', 'help', 'tell', 'give', 'need', 'does', 'should', 'really',
]);

export function estimateTokens(text: string): number {
  if (!text) return 0;
  // Blend char-length (~4 chars/token) and word-count (~1.3 tokens/word) for solid English/code estimate
  const charEst = text.length / 4;
  const wordEst = text.trim().split(/\s+/).filter(Boolean).length * 1.3;
  return Math.max(1, Math.ceil(charEst * 0.65 + wordEst * 0.35));
}

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const pricing = MODEL_PRICING_PER_1M[model] || MODEL_PRICING_PER_1M.default;
  const cost = (inputTokens * pricing.input + outputTokens * pricing.output) / 1_000_000;
  return Number(cost.toFixed(6));
}

export function tokenizeForRelevance(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9_+#.-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[._-]+|[._-]+$/g, ''))
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  return new Set(tokens);
}

export function normalizeMemoryText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isDuplicateMemory(candidate: string, existingContents: string[]): boolean {
  const normCandidate = normalizeMemoryText(candidate);
  if (!normCandidate || normCandidate.length < 4) return true;

  const candTokens = tokenizeForRelevance(candidate);

  for (const existing of existingContents) {
    const normExisting = normalizeMemoryText(existing);
    if (!normExisting) continue;
    if (normCandidate === normExisting) return true;
    if (
      normCandidate.length >= 16 &&
      normExisting.length >= 16 &&
      (normCandidate.includes(normExisting) || normExisting.includes(normCandidate))
    ) {
      return true;
    }
    const existTokens = tokenizeForRelevance(existing);
    if (candTokens.size >= 2 && existTokens.size >= 2) {
      let overlap = 0;
      for (const tok of candTokens) {
        if (existTokens.has(tok)) overlap++;
      }
      const union = candTokens.size + existTokens.size - overlap;
      const jaccard = union > 0 ? overlap / union : 0;
      const minRatio = overlap / Math.min(candTokens.size, existTokens.size);
      if (jaccard >= 0.7 || (overlap >= 3 && minRatio >= 0.85)) {
        return true;
      }
    }
  }
  return false;
}

const TIME_SENSITIVE_PATTERN =
  /\b(today|tonight|tomorrow|yesterday|right now|current(ly)?|latest|recent(ly)?|newest|breaking|news|headlines|weather|forecast|temperature|stock|price|crypto|bitcoin|eth|market|score|standings|live|who won|winner|release date|released|2025|2026|2027|this week|this month|this year|search for|look up|google|verify|source|link|url|hours|open now|near me)\b|https?:\/\//i;

const CODING_PATTERN =
  /```|\b(code|bug|debug|error|exception|stack trace|typescript|javascript|python|rust|golang|sql|postgres|firestore|firebase|react|vite|next\.?js|express|node\.?js|api|endpoint|regex|algorithm|refactor|function|class|interface|schema|docker|kubernetes|cloud run|vercel|deploy|compile|lint|css|tailwind|html|json|yaml|git|unit test|performance|optimize)\b/i;

const CREATIVE_PATTERN =
  /\b(brainstorm|idea|ideas|concept|story|poem|haiku|script|pitch|tagline|slogan|name for|brand|metaphor|analogy|world[- ]?build|creative|imaginative|novel|radical|innovative|hook|copywriting|essay|design a vibe|twist)\b/i;

const COMPLEX_PATTERN =
  /\b(architect(ure)?|blueprint|system design|trade-?off|compare|analyze|analysis|strategy|roadmap|step[- ]by[- ]step|first[- ]principles|proof|derive|multi[- ]step|root[- ]cause|security|audit|distributed|pipeline|scalable|comprehensive|deep dive|evaluate|plan|framework|migration|pros and cons)\b/i;

const SIMPLE_EXPLICIT_PATTERN =
  /^(hi|hey|hello|yo|sup|good (morning|afternoon|evening)|thanks|thank you|ok|okay|cool|nice|got it|bye|yes|no|sure|what('?s| is) \d+\s*[+\-*/x×÷]\s*\d+\??|who are you\??|how are you\??)[\s!.?]*$/i;

const OFFLINE_TASK_PATTERN =
  /\b(refactor|rewrite|summarize|translate|fix this|debug this|convert this|format this|write a (poem|haiku|story|song|email|pitch)|explain (this|how)|what is \d+\s*[+\-*/x×÷]\s*\d+)\b/i;

export function classifyTask(
  latestUserText: string,
  hasImages: boolean,
  mode: VibeMode,
  userThinkingLevel: ThinkingLevel,
  enableSearch: boolean
): TaskClassification {
  const text = (latestUserText || '').trim();
  const charLen = text.length;
  const wordCount = text ? text.split(/\s+/).length : 0;

  const warrantsSearch = enableSearch
    ? TIME_SENSITIVE_PATTERN.test(text) ||
      (!OFFLINE_TASK_PATTERN.test(text) && !SIMPLE_EXPLICIT_PATTERN.test(text) && /\b(who is|what happened|when did|where is)\b/i.test(text))
    : false;

  const searchSkipReason =
    enableSearch && !warrantsSearch
      ? 'Prompt does not require live web data'
      : undefined;

  // Fast path: greetings, quick arithmetic, tiny acknowledgments
  if (!hasImages && (SIMPLE_EXPLICIT_PATTERN.test(text) || (wordCount <= 8 && !CODING_PATTERN.test(text) && !COMPLEX_PATTERN.test(text) && !warrantsSearch && !CREATIVE_PATTERN.test(text)))) {
    return {
      taskType: 'simple',
      recommendedThinking: 'minimal',
      preferFastModel: true,
      warrantsSearch,
      searchSkipReason,
      reason: 'Short direct request routed for lowest latency',
    };
  }

  // Time-sensitive web lookup
  if (warrantsSearch) {
    return {
      taskType: 'research',
      recommendedThinking: userThinkingLevel === 'minimal' ? 'low' : userThinkingLevel,
      preferFastModel: false,
      warrantsSearch: true,
      reason: 'Time-sensitive or factual lookup requiring live search',
    };
  }

  // Deep architectural / multi-step reasoning
  if (COMPLEX_PATTERN.test(text) || mode === 'focus' || wordCount > 120 || charLen > 750 || hasImages) {
    const level: ThinkingLevel =
      userThinkingLevel === 'minimal'
        ? 'low'
        : userThinkingLevel === 'high'
          ? 'high'
          : mode === 'focus' || wordCount > 140
            ? 'medium'
            : userThinkingLevel;
    return {
      taskType: 'complex',
      recommendedThinking: level,
      preferFastModel: false,
      warrantsSearch,
      searchSkipReason,
      reason: hasImages
        ? 'Multimodal visual reasoning'
        : mode === 'focus'
          ? 'Deep Focus analytical request'
          : 'Multi-step or architectural reasoning task',
    };
  }

  // Coding / technical task
  if (CODING_PATTERN.test(text)) {
    const level: ThinkingLevel = userThinkingLevel === 'minimal' ? 'low' : userThinkingLevel;
    return {
      taskType: 'coding',
      recommendedThinking: level,
      preferFastModel: false,
      warrantsSearch,
      searchSkipReason,
      reason: 'Technical/coding task requiring precision',
    };
  }

  // Creative ideation / Creative Surge
  if (CREATIVE_PATTERN.test(text) || mode === 'creative') {
    return {
      taskType: 'creative',
      recommendedThinking: userThinkingLevel === 'high' ? 'medium' : 'low',
      preferFastModel: wordCount < 18 && mode !== 'creative',
      warrantsSearch,
      searchSkipReason,
      reason: 'Creative ideation tuned for originality without slow over-thinking',
    };
  }

  // General medium request — route fast when minimal/low requested and prompt is short
  const preferFastModel = wordCount <= 22 && (userThinkingLevel === 'minimal' || userThinkingLevel === 'low');
  return {
    taskType: wordCount <= 16 ? 'simple' : 'complex',
    recommendedThinking: preferFastModel ? 'minimal' : userThinkingLevel,
    preferFastModel,
    warrantsSearch,
    searchSkipReason,
    reason: preferFastModel ? 'Concise query fast-path' : 'Standard balanced request',
  };
}

export function selectRelevantMemories(
  memories: MemoryInput[] = [],
  latestUserText: string,
  recentContextText = '',
  taskType: TaskType = 'simple',
  maxTotal = 10
): { selected: MemoryInput[]; total: number } {
  if (!memories.length) return { selected: [], total: 0 };

  const queryTokens = tokenizeForRelevance(latestUserText);
  const contextTokens = tokenizeForRelevance(recentContextText);
  const asksAboutSelf = /\b(remember|about me|my name|my preference|my project|my goal|know about|who am i|what do i)\b/i.test(
    latestUserText
  );

  // If the user explicitly asks what Hipe remembers, give broader context cleanly
  if (asksAboutSelf) {
    const sorted = [...memories].sort(
      (a, b) =>
        Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
        (b.confidence ?? 0.9) - (a.confidence ?? 0.9) ||
        (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
    );
    return { selected: sorted.slice(0, 20), total: memories.length };
  }

  // Short math/greeting queries shouldn't inject unrelated personal facts
  if (taskType === 'simple' && queryTokens.size <= 3) {
    const pinnedMinimal = memories
      .filter((m) => m.pinned && (m.category === 'preference' || m.category === 'identity'))
      .slice(0, 3);
    return { selected: pinnedMinimal, total: memories.length };
  }

  const scored = memories.map((mem) => {
    const memTokens = tokenizeForRelevance(mem.content);
    let overlapScore = 0;
    for (const tok of memTokens) {
      if (queryTokens.has(tok)) {
        overlapScore += 4;
      } else if (contextTokens.has(tok)) {
        overlapScore += 1.5;
      } else {
        // Lightweight prefix match for stems (e.g., "typescript"/"types", "garden"/"gardening")
        if (tok.length >= 5) {
          const stem = tok.slice(0, 5);
          for (const qt of queryTokens) {
            if (qt.length >= 5 && qt.startsWith(stem)) {
              overlapScore += 2.5;
              break;
            }
          }
        }
      }
    }

    let categoryBonus = 0;
    if (taskType === 'coding' && (mem.category === 'project' || mem.category === 'preference')) {
      categoryBonus += 1.2;
    } else if (taskType === 'creative' && (mem.category === 'goal' || mem.category === 'project')) {
      categoryBonus += 0.8;
    }

    const pinnedBonus = mem.pinned ? 3.0 : 0;
    const confBonus = (mem.confidence ?? 0.9) * 0.5;
    const totalScore = overlapScore + categoryBonus + pinnedBonus + confBonus;

    return { mem, score: totalScore, hasKeywordMatch: overlapScore > 0 };
  });

  scored.sort((a, b) => b.score - a.score);

  const selected: MemoryInput[] = [];
  for (const item of scored) {
    if (selected.length >= maxTotal) break;
    // Include if directly relevant OR pinned preference/identity/project (up to 4 pinned even without keyword overlap)
    if (item.hasKeywordMatch) {
      selected.push(item.mem);
    } else if (item.mem.pinned && selected.length < 4) {
      selected.push(item.mem);
    }
  }

  return { selected, total: memories.length };
}

export function optimizeConversationHistory(
  messages: ChatMessageInput[],
  maxMessages = 20,
  maxEstimatedTokens = 5500
): {
  messages: ChatMessageInput[];
  totalMessages: number;
  imagesPruned: number;
  trimmedMessages: number;
} {
  const totalMessages = messages.length;
  if (totalMessages === 0) {
    return { messages: [], totalMessages: 0, imagesPruned: 0, trimmedMessages: 0 };
  }

  const recentSlice = messages.slice(-maxMessages);
  const keepImagesFromIndex = Math.max(0, recentSlice.length - 2);
  let imagesPruned = 0;

  const processed: ChatMessageInput[] = recentSlice.map((msg, idx) => {
    const keepImages = idx >= keepImagesFromIndex;
    let images = msg.images;
    if (!keepImages && images && images.length > 0) {
      imagesPruned += images.length;
      images = undefined;
    }

    // Compact very long older assistant turns while keeping the last 4 turns fully intact
    let content = msg.content || '';
    if (idx < recentSlice.length - 4 && content.length > 2200) {
      content = `${content.slice(0, 1400)}\n...[earlier response condensed for context efficiency]...\n${content.slice(-500)}`;
    }

    return {
      role: msg.role,
      content,
      images,
    };
  });

  // Always retain the latest message; walk backward packing up to maxEstimatedTokens
  let usedTokens = estimateTokens(processed[processed.length - 1].content);
  const packed: ChatMessageInput[] = [processed[processed.length - 1]];

  for (let i = processed.length - 2; i >= 0; i--) {
    const msg = processed[i];
    const msgTokens = estimateTokens(msg.content) + (msg.images?.length || 0) * 250;
    if (usedTokens + msgTokens > maxEstimatedTokens && packed.length >= 2) {
      break;
    }
    usedTokens += msgTokens;
    packed.unshift(msg);
  }

  return {
    messages: packed,
    totalMessages,
    imagesPruned,
    trimmedMessages: totalMessages - packed.length,
  };
}

const MEMORY_SIGNAL_PATTERN =
  /\b(i am|i'm|i live|i work|i build|i'm building|i love|i like|i hate|i dislike|i prefer|my name|call me|my job|my role|my stack|my favorite|my goal|i want to|i'm trying|i use|always|never|remember that|don't forget|working on|my startup|my app|my project|my team|my diet|allergic)\b/i;

export function shouldRunMemoryExtraction(
  latestUserMessage: string,
  currentTitle: string,
  messageCount = 0
): { shouldRun: boolean; reason: string } {
  const text = (latestUserMessage || '').trim();
  if (!text || text.length < 6) {
    return { shouldRun: false, reason: 'Message too short for durable memory extraction' };
  }
  if (SIMPLE_EXPLICIT_PATTERN.test(text)) {
    return { shouldRun: false, reason: 'Greeting or acknowledgment skipped' };
  }
  if (currentTitle === 'New Spark') {
    return { shouldRun: true, reason: 'Initial session title and memory check' };
  }
  if (MEMORY_SIGNAL_PATTERN.test(text)) {
    return { shouldRun: true, reason: 'Contains durable user/preference signal' };
  }
  if (messageCount > 0 && messageCount % 6 === 0) {
    return { shouldRun: true, reason: 'Periodic rolling summary refresh' };
  }
  if (text.length > 180) {
    return { shouldRun: true, reason: 'Substantive context turn' };
  }
  return { shouldRun: false, reason: 'No new personal/project signal detected' };
}

export const MODE_PROMPTS: Record<VibeMode, string> = {
  electric: `MODE: ELECTRIC SPARK (Default Hipe)
- Voice: High-energy, sharp, charismatic, modern, articulate. Zero corporate fluff, zero filler intros.
- Behavior: Lead with the punchiest insight first, then back it up with crisp structure, actionable takeaways, or clean code.
- Signature: Confident momentum and memorable phrasing without sacrificing technical accuracy.`,

  focus: `MODE: DEEP FOCUS
- Voice: Surgical, calm, rigorous, staff-engineer analytical precision. Zero fluff or exclamation bloat.
- Behavior: Reason from first principles. Surface invariants, edge cases, failure modes, complexity trade-offs, and exact implementation details.
- Structure: Concise numbered steps, concrete examples, clear assumptions, and verifiable conclusions.`,

  creative: `MODE: CREATIVE SURGE
- Voice: Visionary, inventive, vivid, laterally creative—original without drifting into vague buzzwords.
- Behavior: Break cliché patterns on purpose. Before settling on ideas, silently push past the first obvious concept and deliver unexpected, orthogonal angles.
- Structure: Give each idea a sharp name, the counter-intuitive twist, why it works, and a concrete first spark to make it real.`,

  zen: `MODE: ZEN MASTER
- Voice: Tranquil, lucid, grounded, minimalist. Speak slowly through short, resonant sentences.
- Behavior: Strip away mental clutter and urgency bias. Distill overwhelming problems down to the one calm truth and the single smallest step worth taking next.
- Constraint: Keep replies intentionally distilled and spacious—never overwhelm with walls of text.`,

  roast: `MODE: ROAST & REAL-TALK
- Voice: Playfully savage, razor-sharp wit, hilariously blunt, zero diplomatic padding.
- Behavior: Roast weak assumptions, buzzword soup, procrastination, or cliché ideas with surgical comedic timing—punch up at the idea, never cruel.
- Rule: Every roast MUST end with genuinely brilliant, practical advice that actually improves the user's plan.`,
};

const TASK_GUIDANCE: Record<TaskType, string> = {
  simple: 'Task Profile: Direct query. Answer immediately and concisely with zero padding.',
  coding:
    'Task Profile: Technical/coding. Verify edge cases, provide clean idiomatic typed code with explicit language tags, and call out subtle pitfalls briefly.',
  creative:
    'Task Profile: Creative Surge ideation. Prioritize novelty, contrast, and concrete memorable hooks over generic lists.',
  research:
    'Task Profile: Live research/facts. Prioritize accurate, current, verifiable details and distinguish confirmed facts from uncertainty.',
  complex:
    'Task Profile: Complex multi-step reasoning. Decompose the problem into clear sequential steps, state key assumptions/trade-offs explicitly, and deliver an actionable synthesis.',
};

export function buildSystemInstruction(params: {
  mode: VibeMode;
  taskType: TaskType;
  memories: MemoryInput[];
  sessionSummaries: SessionSummaryInput[];
  currentSessionSummary?: string;
  userPreferences?: UserPreferencesInput;
  warrantsSearch: boolean;
  searchFallbackHappened?: boolean;
}): string {
  const {
    mode,
    taskType,
    memories,
    sessionSummaries,
    currentSessionSummary,
    userPreferences,
    warrantsSearch,
    searchFallbackHappened,
  } = params;

  const baseMode = MODE_PROMPTS[mode] || MODE_PROMPTS.electric;
  const sections: string[] = [
    baseMode,
    `Identity: You are Hipe, an elite AI companion. Stay strictly consistent with your active MODE voice above. Never call yourself a generic LLM. Avoid repeating phrasing or opening lines from earlier assistant turns.`,
    TASK_GUIDANCE[taskType],
    `Formatting: Clean GitHub-flavored markdown. Use explicit language tags on code blocks. Match response length to prompt complexity.`,
    `Current UTC Date: ${new Date().toISOString().slice(0, 10)}`,
  ];

  if (userPreferences?.displayName?.trim()) {
    sections.push(`User Name: ${userPreferences.displayName.trim()}`);
  }
  if (userPreferences?.customInstructions?.trim()) {
    sections.push(
      `User Custom Instructions (always follow):\n${userPreferences.customInstructions.trim()}`
    );
  }
  if (memories.length > 0) {
    const lines = memories.map(
      (m) => `- [${m.category}${m.pinned ? ', pinned' : ''}] ${m.content}`
    );
    sections.push(
      `Relevant Memory Context (weave in naturally ONLY when genuinely helpful—do not force unrelated facts into answers):\n${lines.join('\n')}`
    );
  }
  if (currentSessionSummary?.trim()) {
    sections.push(`Current Conversation Summary:\n${currentSessionSummary.trim()}`);
  }
  const validCross = sessionSummaries.filter((s) => s.summary?.trim()).slice(0, 4);
  if (validCross.length > 0) {
    sections.push(
      `Cross-Session Context:\n${validCross.map((s) => `- "${s.title}": ${s.summary}`).join('\n')}`
    );
  }
  if (warrantsSearch) {
    sections.push(
      `Web Grounding: Google Search is active. Use it for current events, live prices, weather, releases, and time-sensitive facts.`
    );
  } else if (searchFallbackHappened) {
    sections.push(
      `Note: Live Google Search could not run for this turn. Answer using established knowledge and be transparent if live/real-time verification is unavailable.`
    );
  }

  return sections.join('\n\n');
}

// Bounded in-memory LRU cache with byte ceiling and TTL
export class LruCache<T> {
  private map = new Map<string, { value: T; sizeBytes: number; expiresAt: number }>();
  private totalBytes = 0;
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly ttlMs: number;

  constructor(maxEntries: number, maxBytes: number, ttlMs: number) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
    this.ttlMs = ttlMs;
  }

  get(key: string): T | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.totalBytes -= entry.sizeBytes;
      this.map.delete(key);
      return undefined;
    }
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, sizeBytes: number) {
    if (sizeBytes > this.maxBytes) return;
    const existing = this.map.get(key);
    if (existing) {
      this.totalBytes -= existing.sizeBytes;
      this.map.delete(key);
    }
    while (
      this.map.size >= this.maxEntries ||
      this.totalBytes + sizeBytes > this.maxBytes
    ) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.map.get(oldestKey);
      if (oldest) this.totalBytes -= oldest.sizeBytes;
      this.map.delete(oldestKey);
    }
    this.map.set(key, {
      value,
      sizeBytes,
      expiresAt: Date.now() + this.ttlMs,
    });
    this.totalBytes += sizeBytes;
  }

  stats() {
    return {
      entries: this.map.size,
      sizeBytes: this.totalBytes,
      maxEntries: this.maxEntries,
    };
  }
}

export interface DiagnosticErrorEvent {
  timestamp: string;
  route: string;
  status: number;
  message: string;
  model?: string;
}

class DiagnosticsStore {
  private readonly startedAt = Date.now();
  private totalRequests = 0;
  private totalErrors = 0;
  private routeStats = new Map<string, { requests: number; errors: number; latencies: number[] }>();
  private modelStats = new Map<
    string,
    { calls: number; successes: number; failures: number; fallbacksTo: number; inputTokens: number; outputTokens: number; costUsd: number }
  >();
  private taskCounts: Record<TaskType, number> = {
    simple: 0,
    creative: 0,
    coding: 0,
    research: 0,
    complex: 0,
  };
  private ttfbSamples: number[] = [];
  private ttsCacheHits = 0;
  private ttsCacheMisses = 0;
  private extractionsRun = 0;
  private extractionsSkipped = 0;
  private searchesAttempted = 0;
  private searchesSkipped = 0;
  private searchFallbacks = 0;
  private imagesPruned = 0;
  private memoriesTotalSeen = 0;
  private memoriesInjectedTotal = 0;
  private activeLiveSockets = 0;
  private recentErrors: DiagnosticErrorEvent[] = [];

  recordRequest(route: string, latencyMs: number, isError: boolean) {
    this.totalRequests += 1;
    if (isError) this.totalErrors += 1;
    const entry = this.routeStats.get(route) || { requests: 0, errors: 0, latencies: [] };
    entry.requests += 1;
    if (isError) entry.errors += 1;
    entry.latencies.push(Math.max(0, Math.round(latencyMs)));
    if (entry.latencies.length > 100) entry.latencies.shift();
    this.routeStats.set(route, entry);
  }

  recordTtfb(ms: number) {
    if (ms <= 0) return;
    this.ttfbSamples.push(Math.round(ms));
    if (this.ttfbSamples.length > 100) this.ttfbSamples.shift();
  }

  recordModelOutcome(
    model: string,
    ok: boolean,
    usedFallback = false,
    inputTokens = 0,
    outputTokens = 0,
    costUsd = 0
  ) {
    const entry = this.modelStats.get(model) || {
      calls: 0,
      successes: 0,
      failures: 0,
      fallbacksTo: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
    };
    entry.calls += 1;
    if (ok) entry.successes += 1;
    else entry.failures += 1;
    if (ok && usedFallback) entry.fallbacksTo += 1;
    entry.inputTokens += inputTokens;
    entry.outputTokens += outputTokens;
    entry.costUsd = Number((entry.costUsd + costUsd).toFixed(6));
    this.modelStats.set(model, entry);
  }

  recordTask(taskType: TaskType) {
    this.taskCounts[taskType] = (this.taskCounts[taskType] || 0) + 1;
  }

  recordMemorySelection(injected: number, total: number) {
    this.memoriesInjectedTotal += injected;
    this.memoriesTotalSeen += total;
  }

  recordImagesPruned(count: number) {
    this.imagesPruned += count;
  }

  recordTtsCache(hit: boolean) {
    if (hit) this.ttsCacheHits += 1;
    else this.ttsCacheMisses += 1;
  }

  recordExtraction(ran: boolean) {
    if (ran) this.extractionsRun += 1;
    else this.extractionsSkipped += 1;
  }

  recordSearch(event: 'attempted' | 'skipped' | 'fallback') {
    if (event === 'attempted') this.searchesAttempted += 1;
    else if (event === 'skipped') this.searchesSkipped += 1;
    else this.searchFallbacks += 1;
  }

  adjustLiveSockets(delta: number) {
    this.activeLiveSockets = Math.max(0, this.activeLiveSockets + delta);
  }

  recordError(route: string, status: number, rawMessage: string, model?: string) {
    // Sanitize error text so no accidental keys/tokens or huge dumps are kept
    const sanitized = String(rawMessage || 'Unknown error')
      .replace(/AIza[0-9A-Za-z_\-]{15,}/g, '[redacted]')
      .replace(/Bearer\s+[0-9A-Za-z._\-]+/gi, 'Bearer [redacted]')
      .slice(0, 220);
    this.recentErrors.unshift({
      timestamp: new Date().toISOString(),
      route,
      status,
      message: sanitized,
      model,
    });
    if (this.recentErrors.length > 20) this.recentErrors.pop();
  }

  private percentile(values: number[], pct: number): number {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.floor((pct / 100) * sorted.length));
    return sorted[idx];
  }

  private average(values: number[]): number {
    if (!values.length) return 0;
    return Math.round(values.reduce((s, v) => s + v, 0) / values.length);
  }

  snapshot(modelCooldowns: Array<{ model: string; coolingDown: boolean; cooldownRemainingSec: number }>, ttsCacheStats: { entries: number; sizeBytes: number; maxEntries: number }) {
    const routes: Record<string, { requests: number; errors: number; avgMs: number; p50Ms: number; p95Ms: number }> = {};
    for (const [k, v] of this.routeStats.entries()) {
      routes[k] = {
        requests: v.requests,
        errors: v.errors,
        avgMs: this.average(v.latencies),
        p50Ms: this.percentile(v.latencies, 50),
        p95Ms: this.percentile(v.latencies, 95),
      };
    }

    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalEstimatedCostUsd = 0;
    const models = Array.from(this.modelStats.entries()).map(([model, s]) => {
      totalInputTokens += s.inputTokens;
      totalOutputTokens += s.outputTokens;
      totalEstimatedCostUsd += s.costUsd;
      const cd = modelCooldowns.find((c) => c.model === model);
      return {
        model,
        calls: s.calls,
        successes: s.successes,
        failures: s.failures,
        fallbacksTo: s.fallbacksTo,
        inputTokens: s.inputTokens,
        outputTokens: s.outputTokens,
        estimatedCostUsd: Number(s.costUsd.toFixed(6)),
        coolingDown: cd?.coolingDown ?? false,
        cooldownRemainingSec: cd?.cooldownRemainingSec ?? 0,
      };
    });

    // Ensure configured models appear even before first call
    for (const cd of modelCooldowns) {
      if (!models.some((m) => m.model === cd.model)) {
        models.push({
          model: cd.model,
          calls: 0,
          successes: 0,
          failures: 0,
          fallbacksTo: 0,
          inputTokens: 0,
          outputTokens: 0,
          estimatedCostUsd: 0,
          coolingDown: cd.coolingDown,
          cooldownRemainingSec: cd.cooldownRemainingSec,
        });
      }
    }

    return {
      uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
      totalRequests: this.totalRequests,
      totalErrors: this.totalErrors,
      errorRatePct:
        this.totalRequests > 0 ? Number(((this.totalErrors / this.totalRequests) * 100).toFixed(1)) : 0,
      avgTtfbMs: this.average(this.ttfbSamples),
      p95TtfbMs: this.percentile(this.ttfbSamples, 95),
      activeLiveSockets: this.activeLiveSockets,
      tokens: {
        input: totalInputTokens,
        output: totalOutputTokens,
        total: totalInputTokens + totalOutputTokens,
        estimatedCostUsd: Number(totalEstimatedCostUsd.toFixed(6)),
      },
      efficiency: {
        ttsCacheHits: this.ttsCacheHits,
        ttsCacheMisses: this.ttsCacheMisses,
        ttsCacheEntries: ttsCacheStats.entries,
        ttsCacheBytes: ttsCacheStats.sizeBytes,
        extractionsRun: this.extractionsRun,
        extractionsSkipped: this.extractionsSkipped,
        searchesAttempted: this.searchesAttempted,
        searchesSkipped: this.searchesSkipped,
        searchFallbacks: this.searchFallbacks,
        imagesPrunedFromHistory: this.imagesPruned,
        memoriesInjectedTotal: this.memoriesInjectedTotal,
        memoriesTotalSeen: this.memoriesTotalSeen,
      },
      taskCounts: this.taskCounts,
      routes,
      models,
      recentErrors: this.recentErrors,
    };
  }
}

export const diagnostics = new DiagnosticsStore();
