// Live HTTP/WebSocket chaos proxy and multi-client traffic/load simulator (`doomed/server`).
// Wraps any `SyncServer` (in tests or live dev servers) to inject realistic network latency, tail spikes,
// post-commit dropped ACKs, 429/503 Retry-After storms, 401 expirations, WS disconnects, SSE failover,
// and per-client network partitions — with full request logging, percentiles, and convergence verification.
import { deepEquals, firstValues, type Field, type Shape } from "@doomed/protocol/fields";
import type { SyncEvent } from "@doomed/window/messages";
import type { PullResponse, PushResponse } from "@doomed/protocol/sync";
import { richTextFrom } from "@doomed/protocol/richtext";
import type { SyncSchema } from "@doomed/sync/schema";
import { createSyncServer, type SyncServer, type SyncServerStats } from "@doomed/sync/server/core";
import { SyncStore } from "@doomed/sync/store";
import { SyncTransport } from "@doomed/sync/transport";

// =============================================================================
// High-Dynamic-Range Latency Histogram with Coordinated Omission Correction
// =============================================================================

export interface HdrHistogramSummary {
  count: number;
  omittedCount: number;
  correctedCount: number;
  minMs: number;
  maxMs: number;
  meanMs: number;
  p50Ms: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
  p999Ms: number;
  correctedP50Ms: number;
  correctedP95Ms: number;
  correctedP99Ms: number;
  correctedP999Ms: number;
}

/**
 * Zero-dependency High-Dynamic-Range log-linear latency histogram (0.1 ms unit precision) supporting
 * Gil Tene's Coordinated Omission correction for open-loop sync load benchmarks.
 */
export class HdrLatencyHistogram {
  private readonly subBucketCount: number;
  private readonly subBucketHalf: number;
  private readonly unitScale = 10; // 0.1 ms units
  private readonly maxUnits: number;
  private readonly rawBuckets = new Map<number, number>();
  private readonly correctedBuckets = new Map<number, number>();
  private rawCount = 0;
  private omittedCount = 0;
  private rawSumMs = 0;
  private minMs = Number.POSITIVE_INFINITY;
  private maxMs = 0;

  constructor(options: { maxValueMs?: number; subBucketBits?: number } = {}) {
    const bits = Math.max(4, Math.min(11, options.subBucketBits ?? 7)); // 128 sub-buckets => <1% relative error
    this.subBucketCount = 1 << bits;
    this.subBucketHalf = this.subBucketCount >>> 1;
    this.maxUnits = Math.max(100, Math.round((options.maxValueMs ?? 60_000) * this.unitScale));
  }

  private bucketKey(units: number): number {
    const clamped = Math.max(0, Math.min(this.maxUnits, Math.round(units)));
    if (clamped < this.subBucketCount) return clamped;
    const shift = 31 - Math.clz32(clamped) - Math.log2(this.subBucketHalf);
    const rounded = (clamped >>> shift) << shift;
    return rounded;
  }

  private addTo(map: Map<number, number>, ms: number): void {
    const key = this.bucketKey(ms * this.unitScale);
    map.set(key, (map.get(key) ?? 0) + 1);
  }

  /** Records one measured latency sample, optionally backfilling omitted open-loop intervals. */
  record(valueMs: number, expectedIntervalMs?: number): void {
    const ms = Math.max(0, Number.isFinite(valueMs) ? valueMs : 0);
    this.rawCount++;
    this.rawSumMs += ms;
    if (ms < this.minMs) this.minMs = ms;
    if (ms > this.maxMs) this.maxMs = ms;
    this.addTo(this.rawBuckets, ms);
    this.addTo(this.correctedBuckets, ms);

    if (expectedIntervalMs && expectedIntervalMs > 0 && ms > expectedIntervalMs) {
      for (let missing = ms - expectedIntervalMs; missing > 0; missing -= expectedIntervalMs) {
        this.omittedCount++;
        this.addTo(this.correctedBuckets, missing);
      }
    }
  }

  private quantile(map: Map<number, number>, total: number, q: number): number {
    if (total === 0) return 0;
    const entries = [...map.entries()].sort((a, b) => a[0] - b[0]);
    const target = Math.max(1, Math.ceil((q / 100) * total));
    let acc = 0;
    for (const [units, count] of entries) {
      acc += count;
      if (acc >= target) return Math.round((units / this.unitScale) * 10) / 10;
    }
    return Math.round((entries[entries.length - 1]![0] / this.unitScale) * 10) / 10;
  }

  summary(): HdrHistogramSummary {
    const correctedTotal = this.rawCount + this.omittedCount;
    return {
      count: this.rawCount,
      omittedCount: this.omittedCount,
      correctedCount: correctedTotal,
      minMs: this.rawCount === 0 ? 0 : Math.round(this.minMs * 10) / 10,
      maxMs: Math.round(this.maxMs * 10) / 10,
      meanMs: this.rawCount === 0 ? 0 : Math.round((this.rawSumMs / this.rawCount) * 10) / 10,
      p50Ms: this.quantile(this.rawBuckets, this.rawCount, 50),
      p90Ms: this.quantile(this.rawBuckets, this.rawCount, 90),
      p95Ms: this.quantile(this.rawBuckets, this.rawCount, 95),
      p99Ms: this.quantile(this.rawBuckets, this.rawCount, 99),
      p999Ms: this.quantile(this.rawBuckets, this.rawCount, 99.9),
      correctedP50Ms: this.quantile(this.correctedBuckets, correctedTotal, 50),
      correctedP95Ms: this.quantile(this.correctedBuckets, correctedTotal, 95),
      correctedP99Ms: this.quantile(this.correctedBuckets, correctedTotal, 99),
      correctedP999Ms: this.quantile(this.correctedBuckets, correctedTotal, 99.9),
    };
  }
}

/** Deterministic Mulberry32 PRNG for reproducible chaos, latency, and workload generation. */
export interface SeededRng {
  readonly seed: number;
  /** Returns float in `[0, 1)`. */
  next(): number;
  /** Returns integer in `[min, max]` inclusive. */
  int(min: number, max: number): number;
  /** Returns true with probability `p`. */
  bool(p?: number): boolean;
  /** Picks one random element from a non-empty array. */
  pick<T>(items: readonly T[]): T;
}

export function createRng(seed = 1): SeededRng {
  let state = (seed >>> 0) || 1;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    seed,
    next,
    int(min, max) {
      if (max <= min) return min;
      return min + Math.floor(next() * (max - min + 1));
    },
    bool(p = 0.5) {
      return p > 0 && next() < p;
    },
    pick(items) {
      return items[Math.floor(next() * items.length)]!;
    },
  };
}

export type ChaosProfileName = "clean" | "3g" | "flaky-wifi" | "lossy-mobile" | "brownout" | "thundering-herd" | "sse-only";

export interface ChaosConfig {
  /** Deterministic PRNG seed (default `1`). */
  seed?: number;
  /** Simulated HTTP latency in ms (fixed number or `{ min, max }` uniform range). */
  latencyMs?: number | { min: number; max: number };
  /** Probability `[0..1]` of adding a tail latency spike. */
  spikeRate?: number;
  /** Extra ms added when a tail spike fires. */
  spikeLatencyMs?: number;
  /** Probability `[0..1]` of failing an HTTP request BEFORE the server processes it (`502`). */
  dropBeforeRate?: number;
  /**
   * Probability `[0..1]` of dropping the HTTP response AFTER the server already committed the request (`502`).
   * Exercises outbox push idempotency and CVR pull retry safety.
   */
  dropAfterCommitRate?: number;
  /** Probability `[0..1]` of injecting HTTP `503` + `Retry-After`. */
  overload503Rate?: number;
  /** Probability `[0..1]` of injecting HTTP `429` + `Retry-After`. */
  rateLimit429Rate?: number;
  /** `Retry-After` seconds sent on injected 429/503 responses (default `1`). */
  retryAfterSec?: number;
  /** Probability `[0..1]` of injecting HTTP `500`. */
  error500Rate?: number;
  /** Probability `[0..1]` of injecting HTTP `401` (tests token refresh). */
  auth401Rate?: number;
  /** Probability `[0..1]` of returning truncated/malformed JSON on HTTP 200. */
  corruptJsonRate?: number;
  /** Probability `[0..1]` of duplicating a `POST /sync/push` request to the server before responding. */
  duplicatePushRate?: number;
  /** Rejects WebSocket `/sync/live` upgrades (`426`) to force automatic SSE + HTTP presence fallback. */
  blockWebSocket?: boolean;
  /** Probability `[0..1]` of abruptly closing a live WebSocket (`1006`) on an incoming frame. */
  wsDropRate?: number;
  /** Probability `[0..1]` of silently dropping an incoming WebSocket frame. */
  wsDropMessageRate?: number;
  /** Maximum traffic log entries retained in memory (default `2_000`). */
  maxLogEntries?: number;
  /** Optional observer called on every intercepted HTTP request. */
  onEvent?: (event: ChaosTrafficEvent) => void;
}

export const CHAOS_PROFILES: Record<ChaosProfileName, ChaosConfig> = {
  clean: {},
  "3g": {
    latencyMs: { min: 80, max: 220 },
    spikeRate: 0.1,
    spikeLatencyMs: 600,
    dropBeforeRate: 0.03,
    dropAfterCommitRate: 0.02,
  },
  "flaky-wifi": {
    latencyMs: { min: 15, max: 90 },
    spikeRate: 0.15,
    spikeLatencyMs: 350,
    dropBeforeRate: 0.08,
    dropAfterCommitRate: 0.08,
    wsDropRate: 0.12,
  },
  "lossy-mobile": {
    latencyMs: { min: 40, max: 160 },
    spikeRate: 0.2,
    spikeLatencyMs: 450,
    dropBeforeRate: 0.12,
    dropAfterCommitRate: 0.1,
    overload503Rate: 0.05,
    retryAfterSec: 1,
    wsDropRate: 0.15,
  },
  brownout: {
    latencyMs: { min: 30, max: 140 },
    overload503Rate: 0.25,
    rateLimit429Rate: 0.15,
    error500Rate: 0.1,
    retryAfterSec: 1,
    duplicatePushRate: 0.15,
  },
  "thundering-herd": {
    latencyMs: { min: 20, max: 110 },
    spikeRate: 0.25,
    spikeLatencyMs: 350,
    overload503Rate: 0.3,
    retryAfterSec: 1,
    wsDropRate: 0.2,
  },
  "sse-only": {
    latencyMs: { min: 10, max: 40 },
    blockWebSocket: true,
    dropAfterCommitRate: 0.05,
  },
};

export interface ChaosTrafficEvent {
  id: number;
  at: number;
  method: string;
  path: string;
  clientGroupId?: string;
  clientId?: string;
  status: number;
  latencyMs: number;
  bytesIn: number;
  bytesOut: number;
  fault: string | null;
  droppedAfterCommit: boolean;
}

export interface ChaosProxyStats {
  requests: number;
  succeeded: number;
  failed: number;
  droppedBefore: number;
  droppedAfterCommit: number;
  duplicatedPushes: number;
  injected429: number;
  injected503: number;
  injected500: number;
  injected401: number;
  corruptedBodies: number;
  wsBlocked: number;
  wsDropped: number;
  partitioned: number;
  avgLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  p99LatencyMs: number;
}

export interface ChaosProxy {
  fetch(request: Request, server?: any): Promise<Response>;
  websocket: {
    open(ws: any): void;
    message(ws: any, message: string | Uint8Array): void;
    close(ws: any): void;
  };
  setConfig(next: ChaosProfileName | ChaosConfig): void;
  getConfig(): ChaosConfig;
  /** Cuts HTTP & WebSocket traffic for a specific `clientGroupId` or `clientId`. */
  partition(id: string): void;
  /** Restores HTTP & WebSocket traffic for a specific `clientGroupId` or `clientId`. */
  heal(id: string): void;
  /** Heals all partitioned clients and disables blackhole-response mode. */
  healAll(): void;
  /** Forces all HTTP responses to drop AFTER server commit (tests idempotency & CVR retries). */
  setBlackholeResponses(enabled: boolean): void;
  readonly log: readonly ChaosTrafficEvent[];
  stats(): ChaosProxyStats;
  resetStats(): void;
  /** Starts a live Bun HTTP + WebSocket proxy server (useful for testing real desktop/web apps under chaos). */
  listen(options?: { port?: number; hostname?: string }): { url: string; port: number; stop(): void };
}

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Doomed-Protocol, X-Doomed-Schema",
  "Access-Control-Expose-Headers": "Retry-After, X-Chaos-Fault",
};

const sleep = (ms: number) => (ms <= 0 ? Promise.resolve() : new Promise<void>((r) => setTimeout(r, ms)));

function resolveConfig(input?: ChaosProfileName | ChaosConfig): ChaosConfig {
  if (!input) return {};
  if (typeof input === "string") {
    const preset = CHAOS_PROFILES[input];
    if (!preset) {
      throw new Error(`Unknown chaos profile "${input}". Available: ${Object.keys(CHAOS_PROFILES).join(", ")}`);
    }
    return { ...preset };
  }
  return { ...input };
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

/**
 * Wraps any `SyncServer` (or `{ fetch, websocket }`) with a live HTTP + WebSocket chaos proxy.
 * Drop-in compatible with `Bun.serve({ fetch: proxy.fetch, websocket: proxy.websocket })` or `proxy.listen()`.
 */
export function createChaosProxy(
  target: Pick<SyncServer<any>, "fetch" | "websocket">,
  initial?: ChaosProfileName | ChaosConfig,
): ChaosProxy {
  let config = resolveConfig(initial);
  let rng = createRng(config.seed ?? 1);
  let blackholeResponses = false;
  const partitionedIds = new Set<string>();
  const activeSockets = new Map<any, { clientGroupId?: string; clientId?: string }>();

  let nextEventId = 1;
  const log: ChaosTrafficEvent[] = [];
  const latencies: number[] = [];
  let counters = {
    requests: 0,
    succeeded: 0,
    failed: 0,
    droppedBefore: 0,
    droppedAfterCommit: 0,
    duplicatedPushes: 0,
    injected429: 0,
    injected503: 0,
    injected500: 0,
    injected401: 0,
    corruptedBodies: 0,
    wsBlocked: 0,
    wsDropped: 0,
    partitioned: 0,
  };

  const record = (ev: Omit<ChaosTrafficEvent, "id" | "at">) => {
    const full: ChaosTrafficEvent = { id: nextEventId++, at: Date.now(), ...ev };
    const max = config.maxLogEntries ?? 2_000;
    if (max > 0) {
      log.push(full);
      if (log.length > max) log.splice(0, log.length - max);
    }
    latencies.push(ev.latencyMs);
    if (latencies.length > 10_000) latencies.splice(0, latencies.length - 10_000);
    counters.requests++;
    if (ev.status >= 200 && ev.status < 400 && !ev.fault) counters.succeeded++;
    else counters.failed++;
    config.onEvent?.(full);
  };

  const sampleLatencyMs = (): number => {
    let ms = 0;
    if (typeof config.latencyMs === "number") ms = config.latencyMs;
    else if (config.latencyMs) ms = rng.int(config.latencyMs.min, config.latencyMs.max);
    if (config.spikeRate && config.spikeLatencyMs && rng.bool(config.spikeRate)) {
      ms += rng.int(Math.floor(config.spikeLatencyMs * 0.5), config.spikeLatencyMs);
    }
    return Math.max(0, ms);
  };

  const faultResponse = (status: number, fault: string, message: string, extraHeaders?: Record<string, string>) =>
    new Response(JSON.stringify({ error: message, fault }), {
      status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Chaos-Fault": fault, ...CORS, ...extraHeaders },
    });

  const isPartitioned = (clientGroupId?: string, clientId?: string): boolean =>
    Boolean((clientGroupId && partitionedIds.has(clientGroupId)) || (clientId && partitionedIds.has(clientId)));

  const websocket = {
    open(ws: any) {
      activeSockets.set(ws, {});
      target.websocket.open(ws);
    },
    message(ws: any, raw: string | Uint8Array) {
      const info = activeSockets.get(ws) ?? {};
      activeSockets.set(ws, info);
      try {
        const parsed = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
        if (parsed?.type === "join") {
          if (typeof parsed.clientGroupId === "string") info.clientGroupId = parsed.clientGroupId;
          if (typeof parsed.clientId === "string") info.clientId = parsed.clientId;
        }
      } catch {}

      if (isPartitioned(info.clientGroupId, info.clientId)) {
        counters.partitioned++;
        try {
          ws.close(1006, "Chaos partition");
        } catch {}
        return;
      }
      if (config.wsDropRate && rng.bool(config.wsDropRate)) {
        counters.wsDropped++;
        try {
          ws.close(1006, "Chaos WebSocket drop");
        } catch {}
        return;
      }
      if (config.wsDropMessageRate && rng.bool(config.wsDropMessageRate)) {
        return;
      }
      target.websocket.message(ws, raw);
    },
    close(ws: any) {
      activeSockets.delete(ws);
      target.websocket.close(ws);
    },
  };

  async function fetchHandler(request: Request, server?: any): Promise<Response> {
    if (request.method === "OPTIONS") return target.fetch(request, server);
    const started = performance.now();
    const url = new URL(request.url);
    const path = url.pathname;

    // WebSocket upgrade path
    if (path.endsWith("/live") && server?.upgrade) {
      if (config.blockWebSocket) {
        counters.wsBlocked++;
        const res = faultResponse(426, "ws_blocked", "WebSocket blocked by chaos proxy");
        record({
          method: request.method,
          path,
          status: 426,
          latencyMs: Math.round(performance.now() - started),
          bytesIn: 0,
          bytesOut: 64,
          fault: "ws_blocked",
          droppedAfterCommit: false,
        });
        return res;
      }
      return target.fetch(request, server);
    }

    let bodyText: string | undefined;
    let clientGroupId: string | undefined;
    let clientId: string | undefined = url.searchParams.get("clientId") ?? undefined;
    if (request.method !== "GET" && request.method !== "HEAD") {
      bodyText = await request.text();
      try {
        const parsed = JSON.parse(bodyText);
        if (typeof parsed?.clientGroupId === "string") clientGroupId = parsed.clientGroupId;
        if (typeof parsed?.clientId === "string") clientId = parsed.clientId;
      } catch {}
    }
    const bytesIn = bodyText ? bodyText.length : 0;

    // Simulated network latency before hitting origin
    const delayMs = sampleLatencyMs();
    if (delayMs > 0) await sleep(delayMs);

    const retryHeader = { "Retry-After": String(config.retryAfterSec ?? 1) };

    // Partition check
    if (isPartitioned(clientGroupId, clientId)) {
      counters.partitioned++;
      const res = faultResponse(503, "partitioned", "Client partitioned by chaos proxy", retryHeader);
      record({
        method: request.method,
        path,
        clientGroupId,
        clientId,
        status: 503,
        latencyMs: Math.round(performance.now() - started),
        bytesIn,
        bytesOut: 64,
        fault: "partitioned",
        droppedAfterCommit: false,
      });
      return res;
    }

    // Pre-commit fault injection
    const preFault = (): { status: number; fault: string; message: string; headers?: Record<string, string> } | null => {
      if (config.dropBeforeRate && rng.bool(config.dropBeforeRate)) {
        counters.droppedBefore++;
        return { status: 502, fault: "dropped_before", message: "Connection reset before origin" };
      }
      if (config.auth401Rate && rng.bool(config.auth401Rate)) {
        counters.injected401++;
        return { status: 401, fault: "injected_401", message: "Unauthorized (chaos)" };
      }
      if (config.rateLimit429Rate && rng.bool(config.rateLimit429Rate)) {
        counters.injected429++;
        return { status: 429, fault: "injected_429", message: "Rate limit exceeded (chaos)", headers: retryHeader };
      }
      if (config.overload503Rate && rng.bool(config.overload503Rate)) {
        counters.injected503++;
        return { status: 503, fault: "injected_503", message: "Service overloaded (chaos)", headers: retryHeader };
      }
      if (config.error500Rate && rng.bool(config.error500Rate)) {
        counters.injected500++;
        return { status: 500, fault: "injected_500", message: "Internal error (chaos)" };
      }
      return null;
    };

    const fault = preFault();
    if (fault) {
      const res = faultResponse(fault.status, fault.fault, fault.message, fault.headers);
      record({
        method: request.method,
        path,
        clientGroupId,
        clientId,
        status: fault.status,
        latencyMs: Math.round(performance.now() - started),
        bytesIn,
        bytesOut: 64,
        fault: fault.fault,
        droppedAfterCommit: false,
      });
      return res;
    }

    const makeForwardReq = () =>
      new Request(request.url, {
        method: request.method,
        headers: request.headers,
        ...(bodyText !== undefined && { body: bodyText }),
      });

    // Execute real origin request
    const originRes = await target.fetch(makeForwardReq(), server);

    // Optional duplicate push delivery (verifies strict server idempotency!)
    if (request.method === "POST" && path.endsWith("/push") && config.duplicatePushRate && rng.bool(config.duplicatePushRate)) {
      counters.duplicatedPushes++;
      await target.fetch(makeForwardReq(), server);
    }

    // Never buffer infinite SSE streams
    const contentType = originRes.headers.get("content-type") ?? "";
    if (contentType.includes("text/event-stream")) {
      record({
        method: request.method,
        path,
        clientGroupId,
        clientId,
        status: originRes.status,
        latencyMs: Math.round(performance.now() - started),
        bytesIn,
        bytesOut: 0,
        fault: null,
        droppedAfterCommit: false,
      });
      return originRes;
    }

    const outText = await originRes.text();

    // Post-commit response drop (server already committed, client gets 502 and must retry safely!)
    if (originRes.ok && (blackholeResponses || (config.dropAfterCommitRate && rng.bool(config.dropAfterCommitRate)))) {
      counters.droppedAfterCommit++;
      const res = faultResponse(502, "dropped_after_commit", "Response dropped after server commit");
      record({
        method: request.method,
        path,
        clientGroupId,
        clientId,
        status: 502,
        latencyMs: Math.round(performance.now() - started),
        bytesIn,
        bytesOut: 0,
        fault: "dropped_after_commit",
        droppedAfterCommit: true,
      });
      return res;
    }

    // Optional truncated/corrupt JSON injection
    if (originRes.ok && config.corruptJsonRate && rng.bool(config.corruptJsonRate)) {
      counters.corruptedBodies++;
      const broken = outText.slice(0, Math.max(1, Math.floor(outText.length / 3)));
      record({
        method: request.method,
        path,
        clientGroupId,
        clientId,
        status: 200,
        latencyMs: Math.round(performance.now() - started),
        bytesIn,
        bytesOut: broken.length,
        fault: "corrupt_json",
        droppedAfterCommit: false,
      });
      return new Response(broken, { status: 200, headers: originRes.headers });
    }

    record({
      method: request.method,
      path,
      clientGroupId,
      clientId,
      status: originRes.status,
      latencyMs: Math.round(performance.now() - started),
      bytesIn,
      bytesOut: outText.length,
      fault: null,
      droppedAfterCommit: false,
    });
    return new Response(outText, { status: originRes.status, headers: originRes.headers });
  }

  return {
    fetch: fetchHandler,
    websocket,
    setConfig(next) {
      config = resolveConfig(next);
      if (config.seed !== undefined) rng = createRng(config.seed);
    },
    getConfig() {
      return { ...config };
    },
    partition(id) {
      partitionedIds.add(id);
      for (const [ws, info] of activeSockets) {
        if (info.clientGroupId === id || info.clientId === id) {
          try {
            ws.close(1006, "Chaos partition");
          } catch {}
        }
      }
    },
    heal(id) {
      partitionedIds.delete(id);
    },
    healAll() {
      partitionedIds.clear();
      blackholeResponses = false;
    },
    setBlackholeResponses(enabled) {
      blackholeResponses = enabled;
    },
    get log() {
      return log;
    },
    stats(): ChaosProxyStats {
      const sorted = [...latencies].sort((a, b) => a - b);
      const sum = sorted.reduce((acc, v) => acc + v, 0);
      return {
        ...counters,
        avgLatencyMs: sorted.length > 0 ? Math.round((sum / sorted.length) * 10) / 10 : 0,
        p50LatencyMs: percentile(sorted, 50),
        p95LatencyMs: percentile(sorted, 95),
        p99LatencyMs: percentile(sorted, 99),
      };
    },
    resetStats() {
      log.length = 0;
      latencies.length = 0;
      counters = {
        requests: 0,
        succeeded: 0,
        failed: 0,
        droppedBefore: 0,
        droppedAfterCommit: 0,
        duplicatedPushes: 0,
        injected429: 0,
        injected503: 0,
        injected500: 0,
        injected401: 0,
        corruptedBodies: 0,
        wsBlocked: 0,
        wsDropped: 0,
        partitioned: 0,
      };
    },
    listen(options = {}) {
      const srv = Bun.serve({
        port: options.port ?? 0,
        hostname: options.hostname ?? "127.0.0.1",
        fetch: fetchHandler,
        websocket,
      });
      return {
        url: `http://${srv.hostname}:${srv.port}`,
        port: srv.port!,
        stop() {
          srv.stop(true);
        },
      };
    },
  };
}

// =============================================================================
// Live Multi-Client HTTP/WebSocket Traffic & Load Simulator
// =============================================================================

export interface HttpTrafficOptions<S extends SyncSchema<any, any, any>> {
  schema: S;
  /** Target sync server (defaults to a fresh in-memory `createSyncServer(schema)`). */
  server?: SyncServer<S>;
  /** Chaos profile or custom fault config applied to all HTTP/WS traffic during the run. */
  chaos?: ChaosProfileName | ChaosConfig;
  /** Number of concurrent live `SyncTransport` clients (default `5`). */
  clients?: number;
  /** Exact number of mutations each client enqueues (default `8`). */
  mutationsPerClient?: number;
  /** Delay between enqueued mutations per client in ms (default `20`). */
  mutationIntervalMs?: number;
  /** Emit live moving cursor frames during the test (default `schema.presence.cursors`). */
  cursors?: boolean;
  /** Cursor send interval per client in ms (default `33`). */
  cursorIntervalMs?: number;
  /** Fraction `[0..1]` of clients to abruptly disconnect & reconnect simultaneously mid-run (thundering herd). */
  reconnectStormFraction?: number;
  /** Deterministic seed for workload & chaos (default `1`). */
  seed?: number;
  /** Max time in ms to wait for all clients to drain outboxes & converge after chaos heals (default `8_000`). */
  settleTimeoutMs?: number;
  /** Optional custom mutator workload generator (auto-synthesizes valid mutator inputs if omitted). */
  generateMutation?: (ctx: {
    clientIndex: number;
    clientId: string;
    step: number;
    store: SyncStore<S>;
    rng: SeededRng;
  }) => { name: string; input: Record<string, any> } | null;
}

export interface HttpTrafficReport {
  ok: boolean;
  converged: boolean;
  divergence?: string;
  seed: number;
  clients: number;
  durationMs: number;
  settleMs: number;
  mutationsEnqueued: number;
  mutationsRejected: number;
  cursorFramesSent: number;
  opsPerSec: number;
  proxyStats: ChaosProxyStats;
  serverStats: SyncServerStats;
}

function synthesizeFieldValue(field: Field<any>, key: string, existingIds: string[], rng: SeededRng, tag: string): any {
  switch (field.kind) {
    case "text":
      if (key === "id" || key.endsWith("Id")) {
        if (existingIds.length > 0 && rng.bool(0.6)) return rng.pick(existingIds);
        return `id_${tag}`;
      }
      return `txt_${tag}`;
    case "richtext":
      return richTextFrom(`doc_${tag}`);
    case "number":
      return rng.int(1, 100);
    case "flag":
      return rng.bool(0.5);
    case "choice":
      return rng.pick(field.options!);
    case "optional":
      return rng.bool(0.3) ? null : synthesizeFieldValue(field.of, key, existingIds, rng, tag);
    case "list":
      return [];
    case "map":
      return {};
    case "record": {
      const out: Record<string, any> = {};
      for (const [k, f] of Object.entries<Field<any>>(field.of)) out[k] = synthesizeFieldValue(f, k, existingIds, rng, tag);
      return out;
    }
  }
}

function defaultGenerateMutation<S extends SyncSchema<any, any, any>>(
  schema: S,
  store: SyncStore<S>,
  rng: SeededRng,
  tag: string,
): { name: string; input: Record<string, any> } | null {
  const names = Object.keys(schema.mutators);
  if (names.length === 0) return null;
  const existingIds: string[] = [];
  const views = store.collectionsView() as Record<string, { all(): readonly { id: string }[] }>;
  for (const col of Object.values(views)) {
    for (const row of col.all()) existingIds.push(row.id);
  }
  const name = rng.pick(names);
  const shape: Shape = schema.mutators[name]!.input ?? {};
  const input: Record<string, any> = {};
  for (const [k, f] of Object.entries(shape)) {
    input[k] = synthesizeFieldValue(f, k, existingIds, rng, tag);
  }
  return { name, input };
}

function canonicalCollectionMap(data: Record<string, Record<string, any>[]>): Record<string, Record<string, any>[]> {
  const out: Record<string, Record<string, any>[]> = {};
  for (const col of Object.keys(data).sort()) {
    const rows = data[col] ?? [];
    if (rows.length === 0) continue;
    out[col] = [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  return out;
}

/**
 * Runs `N` real `SyncTransport` + `SyncStore` clients over live HTTP & WebSocket (or SSE) traffic against a
 * chaos-proxied `SyncServer`, then heals faults and verifies end-to-end convergence.
 */
export async function simulateHttpTraffic<S extends SyncSchema<any, any, any>>(
  options: HttpTrafficOptions<S>,
): Promise<HttpTrafficReport> {
  const seed = options.seed ?? 1;
  const rng = createRng(seed);
  const clientCount = Math.max(1, options.clients ?? 5);
  const mutationsPerClient = Math.max(0, options.mutationsPerClient ?? 8);
  const mutationIntervalMs = Math.max(0, options.mutationIntervalMs ?? 20);
  const emitCursors = options.cursors ?? options.schema.presence.cursors;
  const cursorIntervalMs = Math.max(16, options.cursorIntervalMs ?? 33);
  const settleTimeoutMs = Math.max(500, options.settleTimeoutMs ?? 8_000);

  const ownsServer = !options.server;
  const server = options.server ?? createSyncServer(options.schema);
  const chaosBase = resolveConfig(options.chaos);
  const proxy = createChaosProxy(server, { ...chaosBase, seed: chaosBase.seed ?? seed });
  const listener = proxy.listen();
  const syncUrl = `${listener.url}/sync`;

  interface LiveClient {
    index: number;
    store: SyncStore<S>;
    transport: SyncTransport;
    cursorSeq: number;
    pullVersionSeen: number;
  }

  const clients: LiveClient[] = [];
  let mutationsEnqueued = 0;
  let mutationsRejected = 0;
  let cursorFramesSent = 0;

  const pushStore = (c: LiveClient) => {
    const pending = c.store.pendingMutations();
    if (pending.length === 0) return;
    c.store.markInFlight(pending.map((m) => m.id));
    c.transport.handle({
      type: "push",
      mutations: pending.map(({ id, name, input, timestamp }) => ({ id, name, input, timestamp })),
      cookie: c.store.cookie,
      scopes: c.store.scopes,
    });
  };

  const attachClient = (index: number): LiveClient => {
    const store = new SyncStore(options.schema, {
      clientGroupId: `cg_sim_${seed}_${index}`,
      clientId: `cl_sim_${seed}_${index}`,
    });
    const client: LiveClient = { index, store, transport: undefined as any, cursorSeq: 0, pullVersionSeen: 0 };
    const onEvent = (ev: SyncEvent) => {
      if (ev.type === "pushed") {
        const res = store.applyPushResponse(ev.response as PushResponse, Date.now());
        mutationsRejected += res.rejected.length;
        if (res.pullCommit) {
          client.pullVersionSeen++;
          if (res.pullCommit.nextReconcile) {
            client.transport.handle({ type: "pull", cookie: store.cookie, scopes: store.scopes, reconcile: res.pullCommit.nextReconcile });
          }
        }
        if (store.pendingMutations().length > 0) pushStore(client);
      } else if (ev.type === "pulled") {
        const commit = store.applyPullResponse(ev.response as PullResponse, Date.now());
        client.pullVersionSeen++;
        if (commit.nextReconcile) {
          client.transport.handle({ type: "pull", cookie: store.cookie, scopes: store.scopes, reconcile: commit.nextReconcile });
        }
        if (store.pendingMutations().length > 0) pushStore(client);
      } else if (ev.type === "status") {
        store.setTransportState({
          online: ev.online,
          syncing: ev.syncing,
          authRequired: ev.authRequired,
          error: ev.error,
        });
      }
    };
    client.transport = new SyncTransport(onEvent);
    client.transport.handle({
      type: "configure",
      url: syncUrl,
      schemaHash: options.schema.schemaHash,
      clientGroupId: store.clientGroupId,
      clientId: store.clientId,
      cookie: store.cookie,
      scopes: store.scopes,
      hasPresence: options.schema.presence.cursors || Object.keys(options.schema.presence.state).length > 0,
      presence: { cursor: null, state: firstValues(options.schema.presence.state) },
    });
    return client;
  };

  const startedAt = performance.now();
  let cursorTimer: ReturnType<typeof setInterval> | undefined;

  try {
    for (let i = 0; i < clientCount; i++) clients.push(attachClient(i));

    if (emitCursors) {
      cursorTimer = setInterval(() => {
        for (const c of clients) {
          c.cursorSeq++;
          cursorFramesSent++;
          c.transport.handle({
            type: "presence",
            seq: c.cursorSeq,
            cursor: { x: rng.int(0, 1200), y: rng.int(0, 800) },
          });
        }
      }, cursorIntervalMs);
    }

    // Drive concurrent mutations + optional mid-run reconnect storm across all clients.
    const stormStep = options.reconnectStormFraction && options.reconnectStormFraction > 0 ? Math.max(1, Math.floor(mutationsPerClient / 2)) : -1;
    let stormTriggered = false;

    await Promise.all(
      clients.map(async (c) => {
        for (let step = 0; step < mutationsPerClient; step++) {
          if (stormStep === step && !stormTriggered && c.index === 0) {
            stormTriggered = true;
            const stormCount = Math.max(1, Math.floor(clients.length * (options.reconnectStormFraction ?? 0)));
            for (let k = 0; k < stormCount; k++) proxy.partition(clients[k]!.store.clientGroupId);
            await sleep(80);
            for (let k = 0; k < stormCount; k++) {
              proxy.heal(clients[k]!.store.clientGroupId);
              clients[k]!.transport.handle({ type: "retry" });
            }
          }

          const tag = `${c.index}_${step}_${rng.int(100, 999)}`;
          const gen = options.generateMutation
            ? options.generateMutation({ clientIndex: c.index, clientId: c.store.clientId, step, store: c.store, rng })
            : defaultGenerateMutation(options.schema, c.store, rng, tag);
          if (gen) {
            try {
              c.store.enqueue(gen.name, gen.input, Date.now());
              mutationsEnqueued++;
              pushStore(c);
            } catch {
              // Skip invalid generated mutator preconditions cleanly.
            }
          }
          if (mutationIntervalMs > 0) await sleep(mutationIntervalMs);
        }
      }),
    );

    if (cursorTimer) {
      clearInterval(cursorTimer);
      cursorTimer = undefined;
    }

    const activeEnd = performance.now();
    const chaosStatsSnapshot = proxy.stats();

    // Heal all chaos faults and wait for every live client to flush outboxes and converge to server state.
    proxy.healAll();
    proxy.setConfig("clean");

    const settleStart = performance.now();
    const deadline = settleStart + settleTimeoutMs;
    const kickClients = () => {
      for (const c of clients) {
        pushStore(c);
        c.transport.handle({ type: "retry" });
      }
    };
    kickClients();

    let converged = false;
    let divergence: string | undefined;
    let lastKick = settleStart;

    while (performance.now() < deadline) {
      const serverCanon = canonicalCollectionMap(server.data);
      let allMatch = true;
      divergence = undefined;
      for (const c of clients) {
        if (!c.store.bootstrapped || c.store.pendingMutations().length > 0) {
          allMatch = false;
          divergence = `Client ${c.index} not drained (bootstrapped=${c.store.bootstrapped}, pending=${c.store.pendingMutations().length})`;
          break;
        }
        const clientCanon = canonicalCollectionMap(c.store.snapshot().confirmed);
        if (!deepEquals(clientCanon, serverCanon)) {
          allMatch = false;
          divergence = `Client ${c.index} state diverges from server`;
          break;
        }
      }
      if (allMatch) {
        converged = true;
        break;
      }
      if (performance.now() - lastKick >= 150) {
        lastKick = performance.now();
        kickClients();
      }
      await sleep(25);
    }

    const settleMs = Math.round(performance.now() - settleStart);
    const durationMs = Math.max(1, Math.round(activeEnd - startedAt));

    return {
      ok: converged,
      converged,
      ...(divergence && { divergence }),
      seed,
      clients: clientCount,
      durationMs,
      settleMs,
      mutationsEnqueued,
      mutationsRejected,
      cursorFramesSent,
      opsPerSec: Math.round((mutationsEnqueued / (durationMs / 1000)) * 10) / 10,
      proxyStats: chaosStatsSnapshot,
      serverStats: server.stats(),
    };
  } finally {
    if (cursorTimer) clearInterval(cursorTimer);
    for (const c of clients) c.transport.close();
    listener.stop();
    if (ownsServer) server.stop();
  }
}

// =============================================================================
// Open-Loop Reconnect-Storm ("Koi Pond") Benchmark with Coordinated Omission
// =============================================================================

export interface OpenLoopHerdOptions<S extends SyncSchema<any, any, any>> {
  schema: S;
  /** Target sync server (defaults to a fresh in-memory `createSyncServer(schema)`). */
  server?: SyncServer<S>;
  /** Chaos profile or custom fault config (default `"clean"`). */
  chaos?: ChaosProfileName | ChaosConfig;
  /** Total concurrent real `SyncTransport` clients (default `12`). */
  clients?: number;
  /** Number of noisy-neighbor clients flooding rapid pushes/pulls to test tenant fairness (default `0`). */
  noisyClients?: number;
  /** Open-loop target arrival rate in mutations/sec across the herd (default `80`). */
  targetRps?: number;
  /** Total active open-loop run duration in ms (default `400`). */
  durationMs?: number;
  /** Number of synchronized post-outage reconnect waves to fire during the run (default `2`). */
  waves?: number;
  /** Duration each reconnect wave stays partitioned while queueing offline edits (default `60`). */
  wavePartitionMs?: number;
  /** Deterministic PRNG seed (default `1`). */
  seed?: number;
  /** Max settle wait after healing faults (default `8_000`). */
  settleTimeoutMs?: number;
  generateMutation?: HttpTrafficOptions<S>["generateMutation"];
}

export interface OpenLoopHerdReport {
  ok: boolean;
  converged: boolean;
  divergence?: string;
  seed: number;
  clients: number;
  noisyClients: number;
  targetRps: number;
  achievedRps: number;
  durationMs: number;
  settleMs: number;
  wavesCompleted: number;
  mutationsEnqueued: number;
  mutationsRejected: number;
  shed503Count: number;
  rateLimited429Count: number;
  latency: HdrHistogramSummary;
  quietLatency: HdrHistogramSummary;
  noisyLatency: HdrHistogramSummary;
  proxyStats: ChaosProxyStats;
  serverStats: SyncServerStats;
}

/**
 * Slack Koi-Pond / k6-style open-loop reconnect-storm benchmark.
 * Decouples mutation arrivals from server ACK latency, records Coordinated-Omission-corrected `HdrLatencyHistogram`
 * percentiles across quiet vs. noisy tenants, triggers synchronized reconnect waves, and verifies bit-for-bit convergence.
 */
export async function runOpenLoopHerdBenchmark<S extends SyncSchema<any, any, any>>(
  options: OpenLoopHerdOptions<S>,
): Promise<OpenLoopHerdReport> {
  const seed = options.seed ?? 1;
  const rng = createRng(seed);
  const clientCount = Math.max(2, options.clients ?? 12);
  const noisyCount = Math.max(0, Math.min(clientCount - 1, options.noisyClients ?? 0));
  const targetRps = Math.max(10, options.targetRps ?? 80);
  const durationMs = Math.max(100, options.durationMs ?? 400);
  const waves = Math.max(0, options.waves ?? 2);
  const wavePartitionMs = Math.max(20, options.wavePartitionMs ?? 60);
  const settleTimeoutMs = Math.max(500, options.settleTimeoutMs ?? 8_000);
  const expectedIntervalMs = 1000 / targetRps;

  const ownsServer = !options.server;
  const server = options.server ?? createSyncServer(options.schema);

  const allHist = new HdrLatencyHistogram();
  const quietHist = new HdrLatencyHistogram();
  const noisyHist = new HdrLatencyHistogram();
  let shed503Count = 0;
  let rateLimited429Count = 0;

  const noisyGroupIds = new Set<string>();
  for (let i = 0; i < noisyCount; i++) noisyGroupIds.add(`cg_herd_${seed}_${i}`);

  const baseChaos = resolveConfig(options.chaos);
  const proxy = createChaosProxy(server, {
    ...baseChaos,
    seed: baseChaos.seed ?? seed,
    onEvent(ev) {
      baseChaos.onEvent?.(ev);
      if (ev.status === 503) shed503Count++;
      if (ev.status === 429) rateLimited429Count++;
      if (ev.path.endsWith("/push") || ev.path.endsWith("/pull")) {
        allHist.record(ev.latencyMs, expectedIntervalMs);
        if (ev.clientGroupId && noisyGroupIds.has(ev.clientGroupId)) noisyHist.record(ev.latencyMs, expectedIntervalMs);
        else quietHist.record(ev.latencyMs, expectedIntervalMs);
      }
    },
  });

  const listener = proxy.listen();
  const syncUrl = `${listener.url}/sync`;

  interface HerdClient {
    index: number;
    noisy: boolean;
    store: SyncStore<S>;
    transport: SyncTransport;
  }

  const clients: HerdClient[] = [];
  let mutationsEnqueued = 0;
  let mutationsRejected = 0;
  let wavesCompleted = 0;

  const pushStore = (c: HerdClient) => {
    const pending = c.store.pendingMutations();
    if (pending.length === 0) return;
    c.store.markInFlight(pending.map((m) => m.id));
    c.transport.handle({
      type: "push",
      mutations: pending.map(({ id, name, input, timestamp }) => ({ id, name, input, timestamp })),
      cookie: c.store.cookie,
      scopes: c.store.scopes,
    });
  };

  try {
    for (let i = 0; i < clientCount; i++) {
      const store = new SyncStore(options.schema, {
        clientGroupId: `cg_herd_${seed}_${i}`,
        clientId: `cl_herd_${seed}_${i}`,
      });
      const client: HerdClient = { index: i, noisy: i < noisyCount, store, transport: undefined as any };
      client.transport = new SyncTransport((ev) => {
        if (ev.type === "pushed") {
          const res = store.applyPushResponse(ev.response as PushResponse, Date.now());
          mutationsRejected += res.rejected.length;
          if (res.pullCommit?.nextReconcile) {
            client.transport.handle({ type: "pull", cookie: store.cookie, scopes: store.scopes, reconcile: res.pullCommit.nextReconcile });
          }
          if (store.pendingMutations().length > 0) pushStore(client);
        } else if (ev.type === "pulled") {
          const commit = store.applyPullResponse(ev.response as PullResponse, Date.now());
          if (commit.nextReconcile) {
            client.transport.handle({ type: "pull", cookie: store.cookie, scopes: store.scopes, reconcile: commit.nextReconcile });
          }
          if (store.pendingMutations().length > 0) pushStore(client);
        } else if (ev.type === "status") {
          store.setTransportState({ online: ev.online, syncing: ev.syncing, authRequired: ev.authRequired, error: ev.error });
        }
      });
      client.transport.handle({
        type: "configure",
        url: syncUrl,
        schemaHash: options.schema.schemaHash,
        clientGroupId: store.clientGroupId,
        clientId: store.clientId,
        cookie: store.cookie,
        scopes: store.scopes,
        hasPresence: options.schema.presence.cursors || Object.keys(options.schema.presence.state).length > 0,
      });
      clients.push(client);
    }

    // Open-loop fixed-schedule arrivals + synchronized Koi-Pond reconnect waves.
    const startedAt = performance.now();
    const totalArrivals = Math.max(clientCount, Math.round((durationMs / 1000) * targetRps));
    const waveTimes: number[] = [];
    for (let w = 1; w <= waves; w++) {
      waveTimes.push(startedAt + Math.floor((durationMs * w) / (waves + 1)));
    }
    let nextWaveIdx = 0;
    const wavePromises: Promise<void>[] = [];

    for (let k = 0; k < totalArrivals; k++) {
      const targetAt = startedAt + k * expectedIntervalMs;
      const waitMs = targetAt - performance.now();
      if (waitMs > 1) await sleep(waitMs);

      // Fire synchronized herd partition + simultaneous reconnect wave on schedule.
      if (nextWaveIdx < waveTimes.length && performance.now() >= waveTimes[nextWaveIdx]!) {
        nextWaveIdx++;
        const waveTargets = clients.filter((_, idx) => idx % 2 === (nextWaveIdx - 1) % 2 || clients.length <= 4);
        wavePromises.push(
          (async () => {
            for (const wc of waveTargets) proxy.partition(wc.store.clientGroupId);
            await sleep(wavePartitionMs);
            // Reconnect entire formation on the exact same tick (thundering herd!).
            for (const wc of waveTargets) {
              proxy.heal(wc.store.clientGroupId);
              pushStore(wc);
              wc.transport.handle({ type: "retry" });
            }
            wavesCompleted++;
          })(),
        );
      }

      // Weighted client pick: noisy clients emit 4x the arrivals of quiet clients.
      const c =
        noisyCount > 0 && rng.bool(0.65)
          ? clients[rng.int(0, noisyCount - 1)]!
          : clients[rng.int(noisyCount, clientCount - 1)]!;

      const tag = `h_${c.index}_${k}`;
      const gen = options.generateMutation
        ? options.generateMutation({ clientIndex: c.index, clientId: c.store.clientId, step: k, store: c.store, rng })
        : defaultGenerateMutation(options.schema, c.store, rng, tag);
      if (gen) {
        try {
          c.store.enqueue(gen.name, gen.input, Date.now());
          mutationsEnqueued++;
          pushStore(c);
        } catch {}
      }
    }

    await Promise.all(wavePromises);
    const activeDurationMs = Math.max(1, Math.round(performance.now() - startedAt));
    const chaosStatsSnapshot = proxy.stats();

    // Heal faults and verify exact convergence across the entire herd.
    proxy.healAll();
    proxy.setConfig("clean");

    const settleStart = performance.now();
    const deadline = settleStart + settleTimeoutMs;
    const kickAll = () => {
      for (const c of clients) {
        pushStore(c);
        c.transport.handle({ type: "retry" });
      }
    };
    kickAll();

    let converged = false;
    let divergence: string | undefined;
    let lastKick = settleStart;

    while (performance.now() < deadline) {
      const serverCanon = canonicalCollectionMap(server.data);
      let allMatch = true;
      divergence = undefined;
      for (const c of clients) {
        if (!c.store.bootstrapped || c.store.pendingMutations().length > 0) {
          allMatch = false;
          divergence = `Client ${c.index} not drained (bootstrapped=${c.store.bootstrapped}, pending=${c.store.pendingMutations().length})`;
          break;
        }
        const clientCanon = canonicalCollectionMap(c.store.snapshot().confirmed);
        if (!deepEquals(clientCanon, serverCanon)) {
          allMatch = false;
          divergence = `Client ${c.index} diverged from server after herd`;
          break;
        }
      }
      if (allMatch) {
        converged = true;
        break;
      }
      if (performance.now() - lastKick >= 150) {
        lastKick = performance.now();
        kickAll();
      }
      await sleep(25);
    }

    const settleMs = Math.round(performance.now() - settleStart);
    return {
      ok: converged,
      converged,
      ...(divergence && { divergence }),
      seed,
      clients: clientCount,
      noisyClients: noisyCount,
      targetRps,
      achievedRps: Math.round((mutationsEnqueued / (activeDurationMs / 1000)) * 10) / 10,
      durationMs: activeDurationMs,
      settleMs,
      wavesCompleted,
      mutationsEnqueued,
      mutationsRejected,
      shed503Count,
      rateLimited429Count,
      latency: allHist.summary(),
      quietLatency: quietHist.summary(),
      noisyLatency: noisyHist.summary(),
      proxyStats: chaosStatsSnapshot,
      serverStats: server.stats(),
    };
  } finally {
    for (const c of clients) c.transport.close();
    listener.stop();
    if (ownsServer) server.stop();
  }
}
