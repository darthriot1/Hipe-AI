import React, { useEffect, useState, useCallback } from 'react';
import {
  Activity,
  Cpu,
  Database,
  RefreshCw,
  ShieldCheck,
  Zap,
  AlertTriangle,
  ArrowLeft,
  DollarSign,
  Gauge,
} from 'lucide-react';
import { getDbMetrics, DbMetricsSnapshot } from '../utils/diagnosticsClient.ts';
import { authFetch } from '../utils/authFetch.ts';

interface ModelStat {
  model: string;
  calls: number;
  successes: number;
  failures: number;
  fallbacksTo: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  coolingDown: boolean;
  cooldownRemainingSec: number;
}

interface DiagnosticsPayload {
  status: string;
  hasApiKey: boolean;
  primaryModel: string;
  fastModel: string;
  fallbackModels: string[];
  uptimeSec: number;
  totalRequests: number;
  totalErrors: number;
  errorRatePct: number;
  avgTtfbMs: number;
  p95TtfbMs: number;
  activeLiveSockets: number;
  tokens: {
    input: number;
    output: number;
    total: number;
    estimatedCostUsd: number;
  };
  efficiency: {
    ttsCacheHits: number;
    ttsCacheMisses: number;
    ttsCacheEntries: number;
    ttsCacheBytes: number;
    extractionsRun: number;
    extractionsSkipped: number;
    searchesAttempted: number;
    searchesSkipped: number;
    searchFallbacks: number;
    imagesPrunedFromHistory: number;
    memoriesInjectedTotal: number;
    memoriesTotalSeen: number;
  };
  taskCounts: Record<string, number>;
  routes: Record<string, { requests: number; errors: number; avgMs: number; p50Ms: number; p95Ms: number }>;
  models: ModelStat[];
  recentErrors: Array<{
    timestamp: string;
    route: string;
    status: number;
    message: string;
    model?: string;
  }>;
}

interface DiagnosticsViewProps {
  onBackToChat: () => void;
  memoryCount: number;
  sessionCount: number;
}

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export const DiagnosticsView: React.FC<DiagnosticsViewProps> = ({
  onBackToChat,
  memoryCount,
  sessionCount,
}) => {
  const [data, setData] = useState<DiagnosticsPayload | null>(null);
  const [dbStats, setDbStats] = useState<DbMetricsSnapshot>(() => getDbMetrics());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/diagnostics');
      if (!res.ok) throw new Error(`Diagnostics endpoint returned ${res.status}`);
      const json = (await res.json()) as DiagnosticsPayload;
      setData(json);
      setDbStats(getDbMetrics());
    } catch (err: any) {
      setError(err?.message || 'Could not load diagnostics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDiagnostics();
  }, [loadDiagnostics]);

  const totalTts = (data?.efficiency.ttsCacheHits || 0) + (data?.efficiency.ttsCacheMisses || 0);
  const ttsHitRate = totalTts > 0 ? Math.round(((data?.efficiency.ttsCacheHits || 0) / totalTts) * 100) : 0;

  const totalExt = (data?.efficiency.extractionsRun || 0) + (data?.efficiency.extractionsSkipped || 0);
  const extSavingsPct =
    totalExt > 0 ? Math.round(((data?.efficiency.extractionsSkipped || 0) / totalExt) * 100) : 0;

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-5xl w-full mx-auto space-y-6 animate-in fade-in duration-200">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-800 pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-neutral-100 flex items-center gap-2.5">
            <Activity className="w-6 h-6 text-cyan-400" />
            <span>Hipe Diagnostics</span>
          </h1>
          <p className="text-xs md:text-sm text-neutral-400">
            Live backend health, model routing latency, token efficiency, and database metrics. Credentials and user prompts are never exposed.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={loadDiagnostics}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-200 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={onBackToChat}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Chat</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-800/80 text-rose-300 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {data && (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-neutral-900/50 border border-neutral-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] text-neutral-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Backend Status</span>
              </div>
              <div className="text-lg font-bold text-neutral-100">
                {data.status === 'ok' ? 'Healthy' : 'Degraded'}
              </div>
              <div className="text-[11px] text-neutral-500 font-mono tabular-nums">
                Uptime {formatUptime(data.uptimeSec)} · API Key {data.hasApiKey ? 'Ready' : 'Missing'}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-neutral-900/50 border border-neutral-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] text-neutral-400">
                <Gauge className="w-3.5 h-3.5 text-cyan-400" />
                <span>First-Token Latency</span>
              </div>
              <div className="text-lg font-bold text-neutral-100 font-mono tabular-nums">
                {data.avgTtfbMs > 0 ? `${data.avgTtfbMs}ms` : '—'}
              </div>
              <div className="text-[11px] text-neutral-500 font-mono tabular-nums">
                p95 {data.p95TtfbMs > 0 ? `${data.p95TtfbMs}ms` : '—'} · Err {data.errorRatePct}%
              </div>
            </div>

            <div className="p-4 rounded-xl bg-neutral-900/50 border border-neutral-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] text-neutral-400">
                <DollarSign className="w-3.5 h-3.5 text-violet-400" />
                <span>Tokens &amp; Est. Cost</span>
              </div>
              <div className="text-lg font-bold text-neutral-100 font-mono tabular-nums">
                {data.tokens.total.toLocaleString()}
              </div>
              <div className="text-[11px] text-neutral-500 font-mono tabular-nums">
                In {data.tokens.input.toLocaleString()} · Out {data.tokens.output.toLocaleString()} · ~${data.tokens.estimatedCostUsd.toFixed(4)}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-neutral-900/50 border border-neutral-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] text-neutral-400">
                <Database className="w-3.5 h-3.5 text-amber-400" />
                <span>Firestore Performance</span>
              </div>
              <div className="text-lg font-bold text-neutral-100 font-mono tabular-nums">
                {dbStats.avgLatencyMs > 0 ? `${dbStats.avgLatencyMs}ms` : 'Local'}
              </div>
              <div className="text-[11px] text-neutral-500 font-mono tabular-nums">
                {dbStats.cacheHits} cache hits · {sessionCount} threads · {memoryCount} memories
              </div>
            </div>
          </div>

          {/* Model Health & Routing */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="p-5 rounded-xl bg-neutral-900/40 border border-neutral-800 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-neutral-100 flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-violet-400" />
                  Model Availability &amp; Usage
                </h2>
                <span className="text-[11px] text-neutral-500 font-mono">
                  Fast: {data.fastModel}
                </span>
              </div>
              <div className="divide-y divide-neutral-800/70">
                {data.models.map((m) => (
                  <div key={m.model} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-mono text-neutral-200 truncate">{m.model}</div>
                      <div className="text-[11px] text-neutral-500 font-mono tabular-nums">
                        {m.successes} ok · {m.failures} err · {(m.inputTokens + m.outputTokens).toLocaleString()} tok
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`text-[11px] font-medium ${
                          m.coolingDown ? 'text-amber-400' : 'text-emerald-400'
                        }`}
                      >
                        {m.coolingDown ? `Cooldown ${m.cooldownRemainingSec}s` : 'Available'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="p-5 rounded-xl bg-neutral-900/40 border border-neutral-800 space-y-3">
              <h2 className="text-sm font-semibold text-neutral-100 flex items-center gap-2">
                <Zap className="w-4 h-4 text-cyan-400" />
                Efficiency &amp; Cost Savings
              </h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-neutral-950/60 border border-neutral-800/70">
                  <div className="text-neutral-500">Memory Extractions Skipped</div>
                  <div className="text-base font-bold text-neutral-100 font-mono tabular-nums mt-0.5">
                    {data.efficiency.extractionsSkipped} ({extSavingsPct}%)
                  </div>
                  <div className="text-[10px] text-neutral-500 font-mono">
                    {data.efficiency.extractionsRun} executed
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-neutral-950/60 border border-neutral-800/70">
                  <div className="text-neutral-500">TTS Cache Hit Rate</div>
                  <div className="text-base font-bold text-neutral-100 font-mono tabular-nums mt-0.5">
                    {ttsHitRate}%
                  </div>
                  <div className="text-[10px] text-neutral-500 font-mono">
                    {data.efficiency.ttsCacheHits} hits · {data.efficiency.ttsCacheEntries} cached
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-neutral-950/60 border border-neutral-800/70">
                  <div className="text-neutral-500">Web Search Efficiency</div>
                  <div className="text-base font-bold text-neutral-100 font-mono tabular-nums mt-0.5">
                    {data.efficiency.searchesSkipped} skipped
                  </div>
                  <div className="text-[10px] text-neutral-500 font-mono">
                    {data.efficiency.searchesAttempted} run · {data.efficiency.searchFallbacks} fallbacks
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-neutral-950/60 border border-neutral-800/70">
                  <div className="text-neutral-500">Context Pruning</div>
                  <div className="text-base font-bold text-neutral-100 font-mono tabular-nums mt-0.5">
                    {data.efficiency.memoriesInjectedTotal}/{data.efficiency.memoriesTotalSeen || 0}
                  </div>
                  <div className="text-[10px] text-neutral-500 font-mono">
                    memories injected · {data.efficiency.imagesPrunedFromHistory} old imgs pruned
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Route Latency & Task Routing */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="p-5 rounded-xl bg-neutral-900/40 border border-neutral-800 space-y-3">
              <h2 className="text-sm font-semibold text-neutral-100">API Route Performance</h2>
              {Object.keys(data.routes).length === 0 ? (
                <p className="text-xs text-neutral-500">No requests recorded since server start.</p>
              ) : (
                <div className="divide-y divide-neutral-800/70 text-xs font-mono">
                  {Object.entries(data.routes).map(([route, s]) => (
                    <div key={route} className="py-2 flex items-center justify-between gap-2">
                      <span className="text-neutral-200 truncate">{route}</span>
                      <span className="text-neutral-400 tabular-nums shrink-0">
                        {s.requests} req · avg {s.avgMs}ms · p95 {s.p95Ms}ms
                        {s.errors > 0 ? <span className="text-rose-400"> · {s.errors} err</span> : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="p-5 rounded-xl bg-neutral-900/40 border border-neutral-800 space-y-3">
              <h2 className="text-sm font-semibold text-neutral-100">Task Routing Mix</h2>
              <div className="grid grid-cols-5 gap-2 text-center">
                {(['simple', 'coding', 'creative', 'research', 'complex'] as const).map((t) => (
                  <div key={t} className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800/70">
                    <div className="text-base font-bold text-neutral-100 font-mono tabular-nums">
                      {data.taskCounts[t] || 0}
                    </div>
                    <div className="text-[10px] text-neutral-500 capitalize mt-0.5">{t}</div>
                  </div>
                ))}
              </div>
              <div className="text-[11px] text-neutral-500 pt-1">
                Active live voice sockets: <span className="font-mono text-neutral-300">{data.activeLiveSockets}</span> · Firestore ops: <span className="font-mono text-neutral-300">{dbStats.reads}R / {dbStats.writes}W</span>
              </div>
            </section>
          </div>

          {/* Recent Sanitized Errors */}
          <section className="p-5 rounded-xl bg-neutral-900/40 border border-neutral-800 space-y-3">
            <h2 className="text-sm font-semibold text-neutral-100">Recent Error Events</h2>
            {data.recentErrors.length === 0 ? (
              <p className="text-xs text-emerald-400/90">No backend errors recorded in this session.</p>
            ) : (
              <div className="divide-y divide-neutral-800/70 text-xs">
                {data.recentErrors.map((err, idx) => (
                  <div key={idx} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <div className="min-w-0">
                      <span className="font-mono text-rose-400 mr-2">{err.status}</span>
                      <span className="font-mono text-neutral-300 mr-2">{err.route}</span>
                      <span className="text-neutral-400">{err.message}</span>
                    </div>
                    <span className="text-[10px] font-mono text-neutral-500 shrink-0">
                      {new Date(err.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
