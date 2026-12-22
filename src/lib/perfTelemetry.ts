/**
 * Opt-in local performance telemetry for Phase 2 profiling.
 * Disabled by default (zero runtime overhead unless `vyro_perf_debug === "1"` in localStorage).
 * All measurements stay strictly local — never uploaded externally.
 */

export interface PerfSummary {
  count: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
}

const MAX_SAMPLES = 240;
const samples: Record<string, number[]> = {};

export function isPerfTelemetryEnabled(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem("vyro_perf_debug") === "1";
  } catch {
    return false;
  }
}

export function recordPerfSample(metric: string, valueMs: number): void {
  if (!Number.isFinite(valueMs) || valueMs < 0) return;
  const list = samples[metric] ?? (samples[metric] = []);
  list.push(valueMs);
  if (list.length > MAX_SAMPLES) {
    list.shift();
  }
}

export function summarizePerfMetric(metric: string): PerfSummary | null {
  const raw = samples[metric];
  if (!raw || raw.length === 0) return null;
  const sorted = [...raw].sort((a, b) => a - b);
  const pick = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  return {
    count: sorted.length,
    medianMs: Math.round(pick(0.5) * 100) / 100,
    p95Ms: Math.round(pick(0.95) * 100) / 100,
    maxMs: Math.round(sorted[sorted.length - 1] * 100) / 100,
  };
}

export function clearPerfSamples(): void {
  for (const key of Object.keys(samples)) {
    delete samples[key];
  }
}

export function getAllPerfSummaries(): Record<string, PerfSummary> {
  const out: Record<string, PerfSummary> = {};
  for (const key of Object.keys(samples)) {
    const s = summarizePerfMetric(key);
    if (s) out[key] = s;
  }
  return out;
}
