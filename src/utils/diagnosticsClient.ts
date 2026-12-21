export interface DbMetricsSnapshot {
  reads: number;
  writes: number;
  cacheHits: number;
  errors: number;
  avgLatencyMs: number;
  lastError?: string;
}

const state = {
  reads: 0,
  writes: 0,
  cacheHits: 0,
  errors: 0,
  latencies: [] as number[],
  lastError: undefined as string | undefined,
};

export function recordDbOp(type: 'read' | 'write', latencyMs: number, ok: boolean, errMsg?: string) {
  if (type === 'read') state.reads += 1;
  else state.writes += 1;
  state.latencies.push(Math.max(0, Math.round(latencyMs)));
  if (state.latencies.length > 80) state.latencies.shift();
  if (!ok) {
    state.errors += 1;
    state.lastError = errMsg ? errMsg.slice(0, 140) : 'Database operation failed';
  }
}

export function recordDbCacheHit() {
  state.cacheHits += 1;
}

export function getDbMetrics(): DbMetricsSnapshot {
  const avg =
    state.latencies.length > 0
      ? Math.round(state.latencies.reduce((a, b) => a + b, 0) / state.latencies.length)
      : 0;
  return {
    reads: state.reads,
    writes: state.writes,
    cacheHits: state.cacheHits,
    errors: state.errors,
    avgLatencyMs: avg,
    lastError: state.lastError,
  };
}
