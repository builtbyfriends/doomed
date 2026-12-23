// Lightweight per-frame telemetry and once-per-site development performance warnings.
// Stripped from warning output in production builds (`__DOOMED_STRIP_CHECKS__`) and silenceable via `DOOMED_PERF_WARN=0`.

declare const __DOOMED_STRIP_CHECKS__: boolean | undefined;

export type PerfWarningKind =
  | "slow-render"
  | "slow-layout"
  | "large-shape-count"
  | "idle-redraw"
  | "runaway-frame-timer";

export interface PerfWarning {
  kind: PerfWarningKind;
  site: string;
  detail: string;
  count: number;
}

export interface FrameSample {
  renderMs: number;
  layoutMs: number;
  drawMs: number;
  totalMs: number;
  shapes: number;
  elements: number;
  layoutRebuilt: boolean;
  skipped: boolean;
}

export interface PerfReport {
  frames: number;
  skippedFrames: number;
  layoutRebuilds: number;
  lastShapes: number;
  lastElements: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  avgRenderMs: number;
  avgLayoutMs: number;
  avgDrawMs: number;
  rssBytes: number;
  heapUsedBytes: number;
  warnings: PerfWarning[];
}

export interface PerfThresholds {
  slowRenderMs?: number;
  slowLayoutMs?: number;
  largeShapeCount?: number;
  idleRedrawStreak?: number;
  runawayFrameTicks?: number;
  emitStderr?: boolean;
}

const MAX_SAMPLES = 120;

const isProduction = (): boolean => typeof __DOOMED_STRIP_CHECKS__ !== "undefined" && Boolean(__DOOMED_STRIP_CHECKS__);

const stderrEnabled = (opt?: boolean): boolean => {
  if (opt !== undefined) return opt;
  if (isProduction()) return false;
  return process.env.DOOMED_PERF_WARN !== "0" && process.env.NODE_ENV !== "test";
};

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

export class PerfTracker {
  private readonly samples: FrameSample[] = [];
  private readonly warningMap = new Map<string, PerfWarning>();
  private readonly frameTimerQuietStreak = new Map<string, number>();
  private totalFrames = 0;
  private skippedFrames = 0;
  private layoutRebuilds = 0;
  private lastShapes = 0;
  private lastElements = 0;
  private consecutiveSkipped = 0;

  constructor(private readonly thresholds: PerfThresholds = {}) {}

  recordFrame(sample: FrameSample): void {
    this.totalFrames++;
    if (sample.skipped) {
      this.skippedFrames++;
      this.consecutiveSkipped++;
    } else {
      this.consecutiveSkipped = 0;
    }
    if (sample.layoutRebuilt) this.layoutRebuilds++;
    this.lastShapes = sample.shapes;
    this.lastElements = sample.elements;

    if (this.samples.length >= MAX_SAMPLES) this.samples.shift();
    this.samples.push(sample);

    const slowRenderMs = this.thresholds.slowRenderMs ?? 4;
    const slowLayoutMs = this.thresholds.slowLayoutMs ?? 8;
    const largeShapes = this.thresholds.largeShapeCount ?? 5_000;
    const idleStreak = this.thresholds.idleRedrawStreak ?? 15;

    if (sample.renderMs > slowRenderMs) {
      this.warn(
        "slow-render",
        "view",
        `view() render took ${sample.renderMs.toFixed(1)} ms (threshold ${slowRenderMs} ms); memoize heavy rows or split feature state`,
      );
    }
    if (sample.layoutRebuilt && sample.layoutMs > slowLayoutMs) {
      this.warn(
        "slow-layout",
        "layout",
        `layout pass took ${sample.layoutMs.toFixed(1)} ms for ${sample.elements} elements (threshold ${slowLayoutMs} ms)`,
      );
    }
    if (sample.shapes > largeShapes) {
      this.warn(
        "large-shape-count",
        "shapes",
        `frame emitted ${sample.shapes} shapes (threshold ${largeShapes}); use packed Canvas batches (rects/circles/lines) or filter visible rows`,
      );
    }
    if (this.consecutiveSkipped === idleStreak) {
      this.warn(
        "idle-redraw",
        "surface",
        `${this.consecutiveSkipped} consecutive no-op draws while idle; check timers or changed() triggers`,
      );
    }
  }

  /** Tracks consecutive quiet ticks of a `"frame"` timer so runaway 120 Hz timers surface quickly. */
  noteFrameTimer(name: string, changed: boolean): void {
    if (changed) {
      this.frameTimerQuietStreak.set(name, 0);
      return;
    }
    const streak = (this.frameTimerQuietStreak.get(name) ?? 0) + 1;
    this.frameTimerQuietStreak.set(name, streak);
    const limit = this.thresholds.runawayFrameTicks ?? 180;
    if (streak === limit) {
      this.warn(
        "runaway-frame-timer",
        name,
        `frame timer "${name}" ran ${streak} times without changing state; return null from every() when idle`,
      );
    }
  }

  clearFrameTimer(name: string): void {
    this.frameTimerQuietStreak.delete(name);
  }

  private warn(kind: PerfWarningKind, site: string, detail: string): void {
    const key = `${kind}:${site}`;
    const existing = this.warningMap.get(key);
    if (existing) {
      existing.count++;
      existing.detail = detail;
      return;
    }
    const entry: PerfWarning = { kind, site, detail, count: 1 };
    this.warningMap.set(key, entry);
    if (stderrEnabled(this.thresholds.emitStderr)) {
      console.error(`[doomed perf] ${kind} (${site}): ${detail}`);
    }
  }

  get warnings(): PerfWarning[] {
    return [...this.warningMap.values()];
  }

  report(): PerfReport {
    const active = this.samples.filter((s) => !s.skipped);
    const pool = active.length > 0 ? active : this.samples;
    const totals = pool.map((s) => s.totalMs).sort((a, b) => a - b);
    const avg = (pick: (s: FrameSample) => number) =>
      pool.length === 0 ? 0 : pool.reduce((sum, s) => sum + pick(s), 0) / pool.length;
    const mem = process.memoryUsage();
    const round2 = (n: number) => Math.round(n * 100) / 100;
    return {
      frames: this.totalFrames,
      skippedFrames: this.skippedFrames,
      layoutRebuilds: this.layoutRebuilds,
      lastShapes: this.lastShapes,
      lastElements: this.lastElements,
      p50Ms: round2(percentile(totals, 50)),
      p95Ms: round2(percentile(totals, 95)),
      p99Ms: round2(percentile(totals, 99)),
      maxMs: round2(totals.at(-1) ?? 0),
      avgRenderMs: round2(avg((s) => s.renderMs)),
      avgLayoutMs: round2(avg((s) => s.layoutMs)),
      avgDrawMs: round2(avg((s) => s.drawMs)),
      rssBytes: mem.rss,
      heapUsedBytes: mem.heapUsed,
      warnings: this.warnings,
    };
  }

  reset(): void {
    this.samples.length = 0;
    this.warningMap.clear();
    this.frameTimerQuietStreak.clear();
    this.totalFrames = 0;
    this.skippedFrames = 0;
    this.layoutRebuilds = 0;
    this.lastShapes = 0;
    this.lastElements = 0;
    this.consecutiveSkipped = 0;
  }
}

export function formatPerf(report: PerfReport): string {
  const mb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  const lines = [
    `frames: ${report.frames} (${report.skippedFrames} no-op skipped, ${report.layoutRebuilds} layout rebuilds)`,
    `frame time: p50=${report.p50Ms}ms  p95=${report.p95Ms}ms  p99=${report.p99Ms}ms  max=${report.maxMs}ms`,
    `phases (avg): render=${report.avgRenderMs}ms  layout=${report.avgLayoutMs}ms  draw=${report.avgDrawMs}ms`,
    `scene: ${report.lastElements} elements, ${report.lastShapes} shapes | memory: rss=${mb(report.rssBytes)}, heap=${mb(report.heapUsedBytes)}`,
  ];
  if (report.warnings.length > 0) {
    lines.push("warnings:");
    for (const w of report.warnings) {
      lines.push(`  [${w.kind}] ${w.site}: ${w.detail}${w.count > 1 ? ` (×${w.count})` : ""}`);
    }
  }
  return lines.join("\n");
}
