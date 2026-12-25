// Deterministic motion kinematics, perceptual chaos/smoothness analysis, and X-Ray / Taste Gallery shape composition.
// Operates strictly on Doomed's virtual clock, Animator snapshots, and pure Shape[] trees (zero OS dependencies).
import type { DoomedConfig } from "@doomed/protocol/config";
import { estimatedMetrics, type TextMetrics } from "@doomed/window/text";
import { isBox, type Area, type BatchShape, type Box, type Clip, type Line, type Shape, type TextLine } from "@doomed/window";
import { withoutBackdrops } from "@doomed/window/clip";
import type { AnimatorSegmentState } from "./animator";
import { Engine, FRAME_MS } from "../engine";
import { CIRCLE_STRIDE, LINE_STRIDE, RECT_STRIDE } from "../feature";
import { clamp } from "../motion";
import { Surface } from "../surface";
import { lookOf, type Design, type Look, type MotionPersonality } from "@doomed/protocol/tokens";

export type MoverKind = "move" | "enter" | "exit" | "resize";

export interface SamplePoint {
  t: number;
  x: number;
  y: number;
  width: number;
  height: number;
  alpha: number;
  vx?: number;
  vy?: number;
}

export interface MoverReport {
  id: string;
  kind: MoverKind;
  preset: string;
  start: { x: number; y: number };
  end: { x: number; y: number };
  travelPx: number;
  pathLengthPx: number;
  directionDeg: number;
  peakSpeedPxPerSec: number;
  overshootRatio: number;
  settleMs: number;
  /** Log Dimensionless Jerk (LDLJ, Balasubramanian et al. 2015). Closer to 0 (less negative) = smoother. */
  smoothness: number;
  areaRatio: number;
  samples: SamplePoint[];
}

export interface CrossingPoint {
  a: string;
  b: string;
  x: number;
  y: number;
}

export interface SceneMotionSummary {
  verdict: "static" | "calm" | "overload" | "chaos";
  durationMs: number;
  directionalEntropy: number;
  commonFateClusters: number;
  peakViewportMovingRatio: number;
  pathCrossings: number;
  crossingPoints: CrossingPoint[];
  keyframeTimestampsMs: number[];
}

export interface MotionReport {
  movers: MoverReport[];
  scene: SceneMotionSummary;
  reducedMotion: {
    spatialDisplacementPx: number;
    maxMoverTravelPx: number;
    compliant: boolean;
  };
  interruption?: {
    atMs: number;
    maxVelocityJumpPxPerSec: number;
    maxPositionJumpPx: number;
    hasKink: boolean;
    kinkIds: string[];
  };
}

export interface CapturedMotionFrame {
  t: number;
  shapes: Shape[];
}

export interface MotionCaptureResult {
  report: MotionReport;
  frames: CapturedMotionFrame[];
  viewport: { width: number; height: number };
  look: Look;
  settled: boolean;
  idleMutated: boolean;
  interruptedAtMs?: number;
  textTracks: Map<string, { startX: number; startY: number; lastX: number; lastY: number; maxDrift: number; maxStep: number }>;
}

export interface MotionCaptureOptions {
  dtMs?: number;
  maxMs?: number;
  idleFrames?: number;
  onStep?: (elapsedMs: number) => void;
  interrupt?: { atMs: number; trigger: () => void };
  checkReducedMotion?: boolean;
  /** Optional factory to re-simulate the exact transition with `reducedMotion: true` for compliance reporting. */
  simulateReduced?: () => { spatialDisplacementPx: number; maxMoverTravelPx: number };
}

interface RawTrack {
  id: string;
  kind: MoverKind;
  preset: string;
  source: "animator" | "canvas";
  samples: SamplePoint[];
}

function segmentIntersection(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): { x: number; y: number } | undefined {
  const rX = bx - ax;
  const rY = by - ay;
  const sX = dx - cx;
  const sY = dy - cy;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-6) return undefined;
  const qpx = cx - ax;
  const qpy = cy - ay;
  const t = (qpx * sY - qpy * sX) / denom;
  const u = (qpx * rY - qpy * rX) / denom;
  // Interior crossing (ignore shared endpoints)
  if (t > 0.05 && t < 0.95 && u > 0.05 && u < 0.95) {
    return { x: ax + t * rX, y: ay + t * rY };
  }
  return undefined;
}

/** A backdrop can move all the time, and isn't part of a transition. */
const contentOf = (surface: Surface): Shape[] => withoutBackdrops(surface.shapes());

/** Extracts trackable centroids from Canvas packed batches so imperative frame-timer animations are first-class movers. */
function extractCanvasTracks(surface: Surface, shapes: readonly Shape[]): { id: string; rect: Area }[] {
  const canvases = surface.targets().filter((t) => t.element.type === "Canvas");
  const out: { id: string; rect: Area }[] = [];
  let unnamedIdx = 0;

  for (const s of shapes) {
    if (!("batch" in s)) continue;
    const bs = s as BatchShape;
    if (!bs.data || bs.count <= 0) continue;
    const owner = canvases.find((c) => Math.abs(c.x - bs.x) <= 2 && Math.abs(c.y - bs.y) <= 2);
    const label = String(owner?.element.props?.label ?? `canvas-${unnamedIdx++}`);
    const floats = new Float32Array(bs.data.buffer, bs.data.byteOffset, bs.data.byteLength >> 2);
    const limit = Math.min(bs.count, 24);
    if (bs.batch === "rects") {
      for (let i = 0; i < limit; i++) {
        const off = i * RECT_STRIDE;
        out.push({
          id: `canvas:${label}#${i}`,
          rect: { x: bs.x + floats[off]!, y: bs.y + floats[off + 1]!, width: floats[off + 2]!, height: floats[off + 3]! },
        });
      }
    } else if (bs.batch === "circles") {
      for (let i = 0; i < limit; i++) {
        const off = i * CIRCLE_STRIDE;
        const r = floats[off + 2]!;
        out.push({
          id: `canvas:${label}#${i}`,
          rect: { x: bs.x + floats[off]! - r, y: bs.y + floats[off + 1]! - r, width: r * 2, height: r * 2 },
        });
      }
    } else if (bs.batch === "lines") {
      for (let i = 0; i < limit; i++) {
        const off = i * LINE_STRIDE;
        const x1 = bs.x + floats[off]!;
        const y1 = bs.y + floats[off + 1]!;
        const x2 = bs.x + floats[off + 2]!;
        const y2 = bs.y + floats[off + 3]!;
        out.push({
          id: `canvas:${label}#${i}`,
          rect: { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) },
        });
      }
    }
  }
  return out;
}

/** Computes Log Dimensionless Jerk (LDLJ) smoothness from centroid samples. Closer to 0 = smoother. */
export function computeSmoothnessLdlj(samples: readonly SamplePoint[]): number {
  if (samples.length < 4) return 0;
  // Trim trailing stationary samples after settle so stationary tails don't inflate duration T
  const last = samples.at(-1)!;
  let activeEnd = samples.length - 1;
  while (activeEnd > 3) {
    const p = samples[activeEnd - 1]!;
    if (Math.hypot(p.x - last.x, p.y - last.y) > 0.35) break;
    activeEnd--;
  }
  const active = samples.slice(0, activeEnd + 1);
  if (active.length < 4) return 0;
  const T = (active.at(-1)!.t - active[0]!.t) / 1_000;
  if (T <= 1e-4) return 0;

  const vx: number[] = [];
  const vy: number[] = [];
  const dts: number[] = [];
  let vPeak = 0;
  for (let i = 1; i < active.length; i++) {
    const dt = Math.max(1e-4, (active[i]!.t - active[i - 1]!.t) / 1_000);
    const xVel = (active[i]!.x - active[i - 1]!.x) / dt;
    const yVel = (active[i]!.y - active[i - 1]!.y) / dt;
    vx.push(xVel);
    vy.push(yVel);
    dts.push(dt);
    vPeak = Math.max(vPeak, Math.hypot(xVel, yVel));
  }
  if (vPeak < 1e-3) return 0;

  const ax: number[] = [];
  const ay: number[] = [];
  const adts: number[] = [];
  for (let i = 1; i < vx.length; i++) {
    const dt = Math.max(1e-4, 0.5 * (dts[i]! + dts[i - 1]!));
    ax.push((vx[i]! - vx[i - 1]!) / dt);
    ay.push((vy[i]! - vy[i - 1]!) / dt);
    adts.push(dt);
  }
  let intJerkSq = 0;
  for (let i = 1; i < ax.length; i++) {
    const dt = Math.max(1e-4, 0.5 * (adts[i]! + adts[i - 1]!));
    const jx = (ax[i]! - ax[i - 1]!) / dt;
    const jy = (ay[i]! - ay[i - 1]!) / dt;
    intJerkSq += (jx * jx + jy * jy) * dt;
  }
  const dimless = (T * T * T * intJerkSq) / (vPeak * vPeak);
  return Math.round(-Math.log(1 + Math.max(0, dimless)) * 1000) / 1000;
}

/** Computes directional Shannon entropy (bits) and Gestalt common-fate angular clusters across spatial movers. */
export function computeDirectionalMetrics(movers: readonly MoverReport[]): {
  directionalEntropy: number;
  commonFateClusters: number;
} {
  const spatial = movers.filter((m) => m.kind === "move" && m.travelPx >= 4);
  if (spatial.length === 0) return { directionalEntropy: 0, commonFateClusters: 0 };

  // 12 directional bins (30 deg each) for Shannon entropy H = -sum p * log2(p)
  const bins = new Map<number, number>();
  for (const m of spatial) {
    const norm = ((m.directionDeg % 360) + 360) % 360;
    const bin = Math.floor(((norm + 15) % 360) / 30);
    bins.set(bin, (bins.get(bin) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of bins.values()) {
    const p = count / spatial.length;
    if (p > 0) entropy -= p * Math.log2(p);
  }

  // Greedy angular clustering (28 deg tolerance) for Gestalt Common Fate groups
  const clusterAngles: number[] = [];
  for (const m of spatial) {
    const deg = ((m.directionDeg % 360) + 360) % 360;
    let matched = false;
    for (const c of clusterAngles) {
      const diff = Math.abs(((deg - c + 540) % 360) - 180);
      if (diff <= 28) {
        matched = true;
        break;
      }
    }
    if (!matched) clusterAngles.push(deg);
  }

  return {
    directionalEntropy: Math.round(entropy * 1000) / 1000,
    commonFateClusters: clusterAngles.length,
  };
}

/** Captures a full virtual-clock motion trace, perceptual metrics, interruption checks, and keyframe shapes. */
export function captureMotionTrace(
  surface: Surface,
  trigger: () => void,
  options: MotionCaptureOptions = {},
): MotionCaptureResult {
  const dtMs = options.dtMs ?? FRAME_MS;
  const maxMs = options.maxMs ?? 2_000;
  const idleFrames = options.idleFrames ?? 3;
  const vpW = surface.size.width;
  const vpH = Number.isFinite(surface.size.height) ? surface.size.height : 600;
  const vpArea = Math.max(1, vpW * vpH);

  surface.draw();
  const initialShapes = contentOf(surface);
  const initialTexts = new Map<string, { x: number; y: number }>();
  const textCounts = new Map<string, number>();
  for (const s of initialShapes) {
    if (!("text" in s)) continue;
    const n = textCounts.get(s.text) ?? 0;
    textCounts.set(s.text, n + 1);
    initialTexts.set(`${s.text}#${n}`, { x: s.x, y: s.y });
  }
  const initialCanvas = new Map<string, Area>();
  for (const c of extractCanvasTracks(surface, initialShapes)) {
    initialCanvas.set(c.id, c.rect);
  }

  const tracks = new Map<string, RawTrack>();
  const textTracks = new Map<string, { startX: number; startY: number; lastX: number; lastY: number; maxDrift: number; maxStep: number }>();
  const frames: CapturedMotionFrame[] = [{ t: 0, shapes: initialShapes }];

  // Record pre-trigger canvas positions at t = 0 so Canvas movers know their true start
  for (const [id, rect] of initialCanvas) {
    tracks.set(id, {
      id,
      kind: "move",
      preset: "imperative",
      source: "canvas",
      samples: [{ t: 0, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, width: rect.width, height: rect.height, alpha: 1 }],
    });
  }

  let peakViewportMovingRatio = 0;

  const sample = (tMs: number, frameIndex: number, recordFrame = true) => {
    const shapes = contentOf(surface);
    if (recordFrame) frames.push({ t: tMs, shapes });

    // 1. Track TextLine jitter/jumps (existing invariant coverage)
    const seenTexts = new Map<string, number>();
    for (const s of shapes) {
      if (!("text" in s)) continue;
      const n = seenTexts.get(s.text) ?? 0;
      seenTexts.set(s.text, n + 1);
      const key = `${s.text}#${n}`;
      const existing = textTracks.get(key);
      if (!existing) {
        const init = initialTexts.get(key);
        textTracks.set(key, {
          startX: init?.x ?? s.x,
          startY: init?.y ?? s.y,
          lastX: s.x,
          lastY: s.y,
          maxDrift: init ? Math.max(Math.abs(s.x - init.x), Math.abs(s.y - init.y)) : 0,
          maxStep: 0,
        });
      } else {
        const step = Math.hypot(s.x - existing.lastX, s.y - existing.lastY);
        if (frameIndex > 1) existing.maxStep = Math.max(existing.maxStep, step);
        existing.lastX = s.x;
        existing.lastY = s.y;
        existing.maxDrift = Math.max(existing.maxDrift, Math.abs(s.x - existing.startX), Math.abs(s.y - existing.startY));
      }
    }

    // 2. Track Animator segments + exit ghosts
    let frameMovingArea = 0;
    const snap: AnimatorSegmentState[] = surface.motionSnapshot();
    for (const seg of snap) {
      if (seg.kind === "press" && seg.lifecycle === "steady") continue;
      const cx = seg.x + seg.width / 2;
      const cy = seg.y + seg.height / 2;
      let tr = tracks.get(seg.id);
      const kind: MoverKind =
        seg.lifecycle === "enter"
          ? "enter"
          : seg.lifecycle === "exit"
            ? "exit"
            : seg.lifecycle === "resize"
              ? "resize"
              : "move";
      if (!tr) {
        tr = { id: seg.id, kind, preset: seg.preset, source: "animator", samples: [] };
        tracks.set(seg.id, tr);
      } else if (kind === "exit" || (tr.kind !== "enter" && kind === "move")) {
        tr.kind = kind;
      }
      tr.samples.push({ t: tMs, x: cx, y: cy, width: seg.width, height: seg.height, alpha: seg.alpha, vx: seg.vx, vy: seg.vy });

      const speed = Math.hypot(seg.vx, seg.vy);
      if (speed > 15 || (seg.lifecycle !== "steady" && (Math.abs(seg.x - seg.targetX) > 1 || Math.abs(seg.y - seg.targetY) > 1))) {
        const visW = Math.max(0, Math.min(vpW, seg.x + seg.width) - Math.max(0, seg.x));
        const visH = Math.max(0, Math.min(vpH, seg.y + seg.height) - Math.max(0, seg.y));
        frameMovingArea += visW * visH;
      }
    }

    // 3. Track Canvas packed shapes
    for (const c of extractCanvasTracks(surface, shapes)) {
      const cx = c.rect.x + c.rect.width / 2;
      const cy = c.rect.y + c.rect.height / 2;
      let tr = tracks.get(c.id);
      if (!tr) {
        tr = { id: c.id, kind: "move", preset: "imperative", source: "canvas", samples: [] };
        tracks.set(c.id, tr);
      }
      const prev = tr.samples.at(-1);
      if (prev && prev.t === tMs) {
        tr.samples[tr.samples.length - 1] = { t: tMs, x: cx, y: cy, width: c.rect.width, height: c.rect.height, alpha: 1 };
      } else {
        tr.samples.push({ t: tMs, x: cx, y: cy, width: c.rect.width, height: c.rect.height, alpha: 1 });
      }
      if (prev && Math.hypot(cx - prev.x, cy - prev.y) > 0.5) {
        frameMovingArea += c.rect.width * c.rect.height;
      }
    }

    peakViewportMovingRatio = Math.max(peakViewportMovingRatio, clamp(frameMovingArea / vpArea, 0, 1));
  };

  trigger();
  surface.draw();
  sample(0, 0, true);

  const maxSteps = Math.ceil(maxMs / dtMs);
  let elapsed = 0;
  let frame = 1;
  let interruptFired = false;
  let interruptedAtMs: number | undefined;
  let interruptFrameIndex = -1;
  let stableShapesStreak = 0;
  let prevShapes = contentOf(surface);
  const hasExternalStepper = Boolean(options.onStep);

  while (frame <= maxSteps) {
    const needInterrupt = options.interrupt && !interruptFired;
    if (!surface.animating && !needInterrupt) {
      if (!hasExternalStepper || stableShapesStreak >= 3) break;
    }

    elapsed += dtMs;
    if (options.interrupt && !interruptFired && elapsed >= options.interrupt.atMs) {
      interruptFired = true;
      interruptedAtMs = elapsed;
      interruptFrameIndex = frame;
      options.interrupt.trigger();
      surface.draw();
    }

    if (options.onStep) {
      options.onStep(elapsed);
      surface.draw();
    }
    surface.advance(dtMs);
    const curShapes = contentOf(surface);
    if (Bun.deepEquals(prevShapes, curShapes)) stableShapesStreak++;
    else stableShapesStreak = 0;
    prevShapes = curShapes;

    sample(elapsed, frame, true);
    frame++;
  }

  const settled = !surface.animating;
  let idleMutated = false;
  if (settled && !hasExternalStepper) {
    const settledShapes = contentOf(surface);
    const beforeDraws = surface.perfReport().frames;
    for (let i = 0; i < idleFrames; i++) {
      if (surface.advance(dtMs)) idleMutated = true;
    }
    if (surface.perfReport().frames > beforeDraws || !Bun.deepEquals(settledShapes, contentOf(surface))) {
      idleMutated = true;
    }
  }

  // Summarize every active mover
  const movers: MoverReport[] = [];
  for (const tr of tracks.values()) {
    const pts = tr.samples;
    if (pts.length === 0) continue;
    const first = pts[0]!;
    const last = pts.at(-1)!;
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    const netTravel = Math.hypot(dx, dy);
    let pathLen = 0;
    let peakSpeed = 0;
    let alphaDelta = 0;
    let maxSizeDelta = 0;
    let maxArea = first.width * first.height;

    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const stepDist = Math.hypot(b.x - a.x, b.y - a.y);
      pathLen += stepDist;
      const dtSec = Math.max(1e-4, (b.t - a.t) / 1_000);
      peakSpeed = Math.max(peakSpeed, stepDist / dtSec);
      alphaDelta = Math.max(alphaDelta, Math.abs(b.alpha - first.alpha));
      maxSizeDelta = Math.max(maxSizeDelta, Math.abs(b.width - first.width), Math.abs(b.height - first.height));
      maxArea = Math.max(maxArea, b.width * b.height);
    }

    const actuallyChanged =
      tr.kind === "enter" ||
      tr.kind === "exit" ||
      pathLen > 1.0 ||
      alphaDelta > 0.05 ||
      maxSizeDelta > 1.0;
    if (!actuallyChanged) continue;

    // Overshoot along net displacement vector
    let overshootRatio = 0;
    if (netTravel >= 4) {
      const ux = dx / netTravel;
      const uy = dy / netTravel;
      let maxProj = netTravel;
      for (const p of pts) {
        const proj = (p.x - first.x) * ux + (p.y - first.y) * uy;
        if (proj > maxProj) maxProj = proj;
      }
      overshootRatio = Math.max(0, (maxProj - netTravel) / netTravel);
    }

    // Settle ms: last timestamp where mover was still moving/fading materially toward its final state
    let settleMs = 0;
    for (let i = pts.length - 1; i >= 1; i--) {
      const p = pts[i]!;
      const prev = pts[i - 1]!;
      const distFromEnd = Math.hypot(p.x - last.x, p.y - last.y);
      const stepDist = Math.hypot(p.x - prev.x, p.y - prev.y);
      const alphaDiff = Math.abs(p.alpha - last.alpha);
      const alphaStep = Math.abs(p.alpha - prev.alpha);
      if (distFromEnd > 0.5 || stepDist > 0.35 || alphaDiff > 0.02 || alphaStep > 0.015) {
        settleMs = p.t;
        break;
      }
    }
    if (settleMs === 0 && (tr.kind === "enter" || tr.kind === "exit" || pathLen > 1)) {
      settleMs = last.t;
    }

    const travelPx = netTravel >= 0.5 ? netTravel : pathLen;
    const smoothness = computeSmoothnessLdlj(pts);
    const kind: MoverKind =
      tr.kind === "enter"
        ? "enter"
        : tr.kind === "exit"
          ? "exit"
          : netTravel >= 1 || pathLen >= 2
            ? "move"
            : "resize";

    movers.push({
      id: tr.id,
      kind,
      preset: tr.preset,
      start: { x: Math.round(first.x * 10) / 10, y: Math.round(first.y * 10) / 10 },
      end: { x: Math.round(last.x * 10) / 10, y: Math.round(last.y * 10) / 10 },
      travelPx: Math.round(travelPx * 10) / 10,
      pathLengthPx: Math.round(pathLen * 10) / 10,
      directionDeg: Math.round(((Math.atan2(dy, dx) * 180) / Math.PI) * 10) / 10,
      peakSpeedPxPerSec: Math.round(peakSpeed * 10) / 10,
      overshootRatio: Math.round(overshootRatio * 1000) / 1000,
      settleMs: Math.round(settleMs),
      smoothness,
      areaRatio: Math.round(clamp(maxArea / vpArea, 0, 1) * 1000) / 1000,
      samples: pts,
    });
  }

  // Pairwise mid-flight path crossings across spatial movers
  const spatialMovers = movers.filter((m) => m.kind === "move" && m.travelPx >= 8);
  const crossingPoints: CrossingPoint[] = [];
  for (let i = 0; i < spatialMovers.length; i++) {
    const a = spatialMovers[i]!;
    for (let j = i + 1; j < spatialMovers.length; j++) {
      const b = spatialMovers[j]!;
      const hit = segmentIntersection(a.start.x, a.start.y, a.end.x, a.end.y, b.start.x, b.start.y, b.end.x, b.end.y);
      if (hit) crossingPoints.push({ a: a.id, b: b.id, x: Math.round(hit.x * 10) / 10, y: Math.round(hit.y * 10) / 10 });
    }
  }

  const { directionalEntropy, commonFateClusters } = computeDirectionalMetrics(movers);
  const durationMs = movers.reduce((m, x) => Math.max(m, x.settleMs), 0);

  // Pick extrema-sampled keyframe timestamps: 0ms, peak velocity, peak overshoot (or midpoint), ~75% settle, settled
  const keyframeTimestampsMs = pickExtremaTimestamps(movers, durationMs, elapsed, dtMs);

  // Mid-flight interruption discontinuity analysis (C¹ continuity check around `interruptedAtMs`)
  let interruption: MotionReport["interruption"];
  if (interruptedAtMs !== undefined && interruptFrameIndex > 0) {
    let maxVelJump = 0;
    let maxPosJump = 0;
    const kinkIds: string[] = [];
    for (const m of movers) {
      const idx = m.samples.findIndex((p) => p.t >= interruptedAtMs!);
      if (idx < 2 || idx >= m.samples.length - 1) continue;
      const pPrev2 = m.samples[idx - 2]!;
      const pPrev = m.samples[idx - 1]!;
      const pAt = m.samples[idx]!;
      const pNext = m.samples[idx + 1]!;
      const dt1 = Math.max(1e-4, (pPrev.t - pPrev2.t) / 1_000);
      const dt2 = Math.max(1e-4, (pAt.t - pPrev.t) / 1_000);
      const dt3 = Math.max(1e-4, (pNext.t - pAt.t) / 1_000);
      const vBeforeX = (pPrev.x - pPrev2.x) / dt1;
      const vBeforeY = (pPrev.y - pPrev2.y) / dt1;
      const jumpDist = Math.hypot(pAt.x - pPrev.x, pAt.y - pPrev.y);
      const vAtX = (pAt.x - pPrev.x) / dt2;
      const vAtY = (pAt.y - pPrev.y) / dt2;
      const vAfterX = (pNext.x - pAt.x) / dt3;
      const vAfterY = (pNext.y - pAt.y) / dt3;

      const velJump = Math.max(
        Math.hypot(vAtX - vBeforeX, vAtY - vBeforeY),
        Math.hypot(vAfterX - vBeforeX, vAfterY - vBeforeY),
      );
      const reversedInstantly = vBeforeX * vAfterX + vBeforeY * vAfterY < -100_000 && velJump > 900;
      const teleported = jumpDist > 30 && jumpDist > Math.hypot(pPrev.x - pPrev2.x, pPrev.y - pPrev2.y) * 2.5 + 15;
      maxPosJump = Math.max(maxPosJump, jumpDist);
      maxVelJump = Math.max(maxVelJump, velJump);
      if (teleported || reversedInstantly) kinkIds.push(m.id);
    }
    interruption = {
      atMs: interruptedAtMs,
      maxVelocityJumpPxPerSec: Math.round(maxVelJump),
      maxPositionJumpPx: Math.round(maxPosJump * 10) / 10,
      hasKink: kinkIds.length > 0,
      kinkIds,
    };
  }

  // Reduced motion compliance summary
  let reducedSpatial = 0;
  let reducedMax = 0;
  if (options.simulateReduced) {
    const rm = options.simulateReduced();
    reducedSpatial = rm.spatialDisplacementPx;
    reducedMax = rm.maxMoverTravelPx;
  } else if (surface.isReducedMotion) {
    for (const m of movers) {
      if (m.kind === "move") {
        reducedSpatial += m.travelPx;
        reducedMax = Math.max(reducedMax, m.travelPx);
      }
    }
  }

  const hasOverload = movers.some((m) => m.kind === "move" && m.areaRatio >= 0.22 && m.travelPx >= 85) ||
    (peakViewportMovingRatio >= 0.55 && movers.some((m) => m.kind === "move" && m.travelPx >= 85));
  const hasChaos = (directionalEntropy >= 1.2 && commonFateClusters >= 4) || crossingPoints.length > 0;
  const verdict: SceneMotionSummary["verdict"] =
    movers.length === 0 ? "static" : hasChaos ? "chaos" : hasOverload ? "overload" : "calm";

  return {
    report: {
      movers,
      scene: {
        verdict,
        durationMs,
        directionalEntropy,
        commonFateClusters,
        peakViewportMovingRatio: Math.round(peakViewportMovingRatio * 1000) / 1000,
        pathCrossings: crossingPoints.length,
        crossingPoints,
        keyframeTimestampsMs,
      },
      reducedMotion: {
        spatialDisplacementPx: Math.round(reducedSpatial * 10) / 10,
        maxMoverTravelPx: Math.round(reducedMax * 10) / 10,
        compliant: reducedMax <= 12,
      },
      ...(interruption && { interruption }),
    },
    frames,
    viewport: { width: vpW, height: vpH },
    look: surface.look,
    settled,
    idleMutated,
    interruptedAtMs,
    textTracks,
  };
}

function pickExtremaTimestamps(movers: readonly MoverReport[], durationMs: number, elapsedMs: number, dtMs: number): number[] {
  const endT = Math.max(durationMs, Math.min(elapsedMs, dtMs * 4));
  if (endT <= 0 || movers.length === 0) return [0, dtMs, dtMs * 2, dtMs * 3];

  // Find peak aggregate speed timestamp and peak overshoot timestamp
  let peakSpeedT = Math.round(endT * 0.22);
  let bestSpeed = -1;
  let peakOvershootT = Math.round(endT * 0.55);
  let bestOvershoot = -1;

  for (const m of movers) {
    const pts = m.samples;
    if (pts.length < 2) continue;
    const first = pts[0]!;
    const last = pts.at(-1)!;
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    const net = Math.hypot(dx, dy);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const speed = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1e-3, (b.t - a.t) / 1_000);
      if (speed > bestSpeed && b.t > 0 && b.t < endT) {
        bestSpeed = speed;
        peakSpeedT = b.t;
      }
      if (net >= 4 && b.t > 0 && b.t < endT) {
        const proj = ((b.x - first.x) * dx + (b.y - first.y) * dy) / net - net;
        if (proj > bestOvershoot) {
          bestOvershoot = proj;
          peakOvershootT = b.t;
        }
      }
    }
  }

  const raw = [0, peakSpeedT, peakOvershootT, Math.round(endT * 0.78), endT];
  const uniq: number[] = [];
  for (const t of raw.sort((a, b) => a - b)) {
    const clamped = Math.max(0, Math.round(t));
    if (uniq.length === 0 || clamped > uniq.at(-1)!) uniq.push(clamped);
  }
  while (uniq.length < 4) {
    const last = uniq.at(-1) ?? 0;
    uniq.push(last + dtMs);
  }
  return uniq.slice(0, 5);
}

/** Captures a transition between two Engine states (stepping active `"frame"` timers automatically). */
export function inspectTransition(
  prevEngine: Engine,
  nextEngine: Engine,
  config: Pick<DoomedConfig, "window" | "design">,
  options: { isDark?: boolean; metrics?: TextMetrics; designOverride?: Design; reducedMotion?: boolean; dtMs?: number; maxMs?: number } = {},
): MotionCaptureResult {
  const metrics = options.metrics ?? estimatedMetrics;
  const design = options.designOverride ?? config.design;
  const isDark = options.isDark ?? false;

  const runOnce = (reduced: boolean): MotionCaptureResult => {
    // Clone nextEngine snapshot so stepping frame timers doesn't mutate the caller's Engine
    const liveNext = new Engine(nextEngine.app, nextEngine.snapshot(), false, false);
    let activeEngine = prevEngine;
    const hasFrameTimers = liveNext.timers().some((t) => t.every === "frame");
    const surface = new Surface({
      metrics,
      width: config.window.width,
      height: config.window.height,
      design,
      isDark,
      animate: true,
      virtualClock: true,
      reducedMotion: reduced,
      render: () => activeEngine.render(() => {}),
      draw() {},
      copy() {},
    });
    try {
      return captureMotionTrace(
        surface,
        () => {
          activeEngine = liveNext;
        },
        {
          dtMs: options.dtMs,
          maxMs: options.maxMs,
          onStep: hasFrameTimers
            ? (elapsedMs) => {
                for (const t of liveNext.timers()) {
                  if (t.every === "frame") liveNext.apply({ type: "timer", name: t.name, at: elapsedMs, seed: 1 });
                }
              }
            : undefined,
        },
      );
    } finally {
      surface.close();
    }
  };

  const main = runOnce(Boolean(options.reducedMotion || lookOf(design, isDark).reducedMotion));
  if (!options.reducedMotion && !lookOf(design, isDark).reducedMotion) {
    const rm = runOnce(true);
    let spatialDisplacementPx = 0;
    let maxMoverTravelPx = 0;
    for (const m of rm.report.movers) {
      if (m.kind === "move") {
        spatialDisplacementPx += m.travelPx;
        maxMoverTravelPx = Math.max(maxMoverTravelPx, m.travelPx);
      }
    }
    main.report.reducedMotion = {
      spatialDisplacementPx: Math.round(spatialDisplacementPx * 10) / 10,
      maxMoverTravelPx: Math.round(maxMoverTravelPx * 10) / 10,
      compliant: maxMoverTravelPx <= 12,
    };
  }
  return main;
}

/** Formats a MotionReport into a compact, readable Markdown motion narrative for agents. */
export function formatMotionReport(report: MotionReport): string {
  const { scene, movers, reducedMotion } = report;
  const lines: string[] = [
    `# Motion X-Ray (${scene.verdict.toUpperCase()})`,
    `- **Duration:** ${scene.durationMs} ms · **Movers:** ${movers.length} · **Clusters:** ${scene.commonFateClusters} · **Directional entropy:** ${scene.directionalEntropy.toFixed(2)} bits`,
    `- **Viewport moving:** ${Math.round(scene.peakViewportMovingRatio * 100)}% · **Path crossings:** ${scene.pathCrossings} · **Reduced motion:** ${reducedMotion.compliant ? "ok" : `violation (${reducedMotion.maxMoverTravelPx} px spatial)`}`,
    `- **Keyframes:** ${scene.keyframeTimestampsMs.map((t) => `${t}ms`).join(" → ")}`,
  ];
  if (movers.length > 0) {
    lines.push("## Movers");
    for (const m of movers.slice(0, 16)) {
      lines.push(
        `- \`${m.id}\` (${m.kind}, ${m.preset}): travel ${m.travelPx}px, peak ${Math.round(m.peakSpeedPxPerSec)}px/s, overshoot ${Math.round(m.overshootRatio * 100)}%, settle ${m.settleMs}ms, smoothness ${m.smoothness}`,
      );
    }
  }
  return lines.join("\n");
}

// ============================================================================
// Pure-Shape Compositors for Motion X-Ray PNG & Taste Gallery PNG
// ============================================================================

function transformShape(shape: Shape, ox: number, oy: number, scale: number, alphaMul: number, clip: Area): Shape {
  const nextAlpha = (("alpha" in shape ? shape.alpha : undefined) ?? 1) * alphaMul;
  const mapClip = (c?: Clip): Clip => {
    if (!c) return clip;
    const x1 = Math.max(clip.x, ox + c.x * scale);
    const y1 = Math.max(clip.y, oy + c.y * scale);
    const x2 = Math.min(clip.x + clip.width, ox + (c.x + c.width) * scale);
    const y2 = Math.min(clip.y + clip.height, oy + (c.y + c.height) * scale);
    return { x: x1, y: y1, width: Math.max(0, x2 - x1), height: Math.max(0, y2 - y1), ...(c.round && { round: { x: ox + c.round.x * scale, y: oy + c.round.y * scale, width: c.round.width * scale, height: c.round.height * scale, radius: c.round.radius * scale } }) };
  };
  if ("text" in shape) {
    return {
      ...shape,
      x: ox + shape.x * scale,
      y: oy + shape.y * scale,
      size: Math.max(3.5, shape.size * scale),
      ...(shape.width !== undefined && { width: shape.width * scale }),
      ...(shape.height !== undefined && { height: shape.height * scale }),
      alpha: nextAlpha,
      clip: mapClip(shape.clip),
    } satisfies TextLine;
  }
  if ("points" in shape) {
    return {
      ...shape,
      x: ox + shape.x * scale,
      y: oy + shape.y * scale,
      width: shape.width * scale,
      height: shape.height * scale,
      stroke: Math.max(1, shape.stroke * scale),
      points: shape.points.map((v) => v * scale),
      alpha: nextAlpha,
      clip: mapClip(shape.clip),
    } satisfies Line;
  }
  if ("batch" in shape) {
    return {
      ...shape,
      x: ox + shape.x * scale,
      y: oy + shape.y * scale,
      width: shape.width * scale,
      height: shape.height * scale,
      clip: mapClip(shape.clip),
    };
  }
  if ("image" in shape) {
    return {
      ...shape,
      x: ox + shape.x * scale,
      y: oy + shape.y * scale,
      width: shape.width * scale,
      height: shape.height * scale,
      alpha: nextAlpha,
      clip: mapClip(shape.clip),
    };
  }
  const b = shape as Box;
  return {
    ...b,
    x: ox + b.x * scale,
    y: oy + b.y * scale,
    width: b.width * scale,
    height: b.height * scale,
    ...(b.radius !== undefined && { radius: b.radius * scale }),
    ...(b.borderWidth !== undefined && { borderWidth: Math.max(0.5, b.borderWidth * scale) }),
    alpha: nextAlpha,
    clip: mapClip(b.clip),
  } satisfies Box;
}

function dotBox(cx: number, cy: number, radius: number, color: number, border?: number): Box {
  return {
    x: cx - radius,
    y: cy - radius,
    width: radius * 2,
    height: radius * 2,
    radius,
    color,
    ...(border !== undefined && { border, borderWidth: 1 }),
  };
}

/** Builds a composite Motion X-Ray Shape[] scene (chronophotographic trail overlay + telemetry HUD + extrema filmstrip). */
export function composeMotionXRayShapes(capture: MotionCaptureResult): {
  shapes: Shape[];
  size: { width: number; height: number };
  background: number;
} {
  const { report, frames, viewport, look } = capture;
  const pad = 16;
  const hudW = 240;
  const stripH = 156;
  const totalW = viewport.width + hudW + pad * 3;
  const totalH = viewport.height + stripH + pad * 3;
  const mainRect: Area = { x: pad, y: pad, width: viewport.width, height: viewport.height };
  const shapes: Shape[] = [];

  // 1. Main Chronophotograph Panel background + border
  shapes.push({
    x: mainRect.x,
    y: mainRect.y,
    width: mainRect.width,
    height: mainRect.height,
    color: look.color.background,
    border: look.color.borderStrong,
    borderWidth: 1,
    radius: look.radius.sm,
  });

  const firstFrame = frames[0]?.shapes ?? [];
  const lastFrame = frames.at(-1)?.shapes ?? [];
  // Ghost initial frame (translucent) + crisp settled end frame
  for (const s of firstFrame) shapes.push(transformShape(s, mainRect.x, mainRect.y, 1, 0.25, mainRect));
  for (const s of lastFrame) shapes.push(transformShape(s, mainRect.x, mainRect.y, 1, 0.92, mainRect));

  // Overlay trajectory polylines + evenly-time-spaced speed-colored spacing dots (Maya animBot / Motion-as-Prompt style!)
  for (const m of report.movers) {
    if (m.samples.length < 2) continue;
    if (m.kind === "move" && m.travelPx >= 2) {
      const pts: number[] = [];
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of m.samples) {
        const px = mainRect.x + p.x;
        const py = mainRect.y + p.y;
        minX = Math.min(minX, px);
        minY = Math.min(minY, py);
        maxX = Math.max(maxX, px);
        maxY = Math.max(maxY, py);
      }
      for (const p of m.samples) pts.push(mainRect.x + p.x - minX, mainRect.y + p.y - minY);
      shapes.push({
        x: minX,
        y: minY,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
        points: pts,
        stroke: 2,
        color: m.overshootRatio > 0.25 ? look.color.danger : look.color.accent,
        alpha: 0.7,
        clip: mainRect,
      } satisfies Line);

      // Spacing dots every ~24ms along the trajectory colored by instantaneous speed
      let nextDotT = 0;
      const peakSpeed = Math.max(1, m.peakSpeedPxPerSec);
      for (let i = 0; i < m.samples.length; i++) {
        const p = m.samples[i]!;
        if (p.t < nextDotT && i !== 0 && i !== m.samples.length - 1) continue;
        nextDotT = p.t + 24;
        const prev = i > 0 ? m.samples[i - 1]! : p;
        const speed = i > 0 ? Math.hypot(p.x - prev.x, p.y - prev.y) / Math.max(1e-3, (p.t - prev.t) / 1_000) : 0;
        const ratio = speed / peakSpeed;
        const dotColor =
          m.overshootRatio > 0.25 && i > m.samples.length / 2
            ? look.color.danger
            : ratio > 0.7
              ? look.color.warning
              : ratio > 0.3
                ? look.color.accent
                : look.color.info;
        shapes.push(dotBox(mainRect.x + p.x, mainRect.y + p.y, i === m.samples.length - 1 ? 4.5 : 3, dotColor, look.color.surface));
      }
    } else if (m.kind === "enter" || m.kind === "exit") {
      const p = m.kind === "enter" ? m.end : m.start;
      shapes.push(dotBox(mainRect.x + p.x, mainRect.y + p.y, 5, m.kind === "enter" ? look.color.success : look.color.warning, look.color.surface));
    }
  }

  // Highlight path crossings in danger color
  for (const cp of report.scene.crossingPoints) {
    shapes.push(dotBox(mainRect.x + cp.x, mainRect.y + cp.y, 7, look.tint.danger.fill, look.color.danger));
  }

  // 2. Right-side Choreography HUD + velocity sparklines
  const hudX = mainRect.x + mainRect.width + pad;
  const hudY = pad;
  shapes.push({
    x: hudX,
    y: hudY,
    width: hudW,
    height: viewport.height,
    color: look.color.surface,
    border: look.color.border,
    borderWidth: 1,
    radius: look.radius.sm,
  });

  const verdictColor =
    report.scene.verdict === "chaos" || report.scene.verdict === "overload"
      ? look.color.danger
      : report.scene.verdict === "calm"
        ? look.color.success
        : look.color.muted;
  shapes.push(
    { x: hudX + 12, y: hudY + 12, text: `MOTION X-RAY · ${report.scene.verdict.toUpperCase()}`, size: 12, bold: true, color: verdictColor },
    { x: hudX + 12, y: hudY + 34, text: `Duration: ${report.scene.durationMs} ms`, size: 11, bold: false, color: look.color.text },
    { x: hudX + 12, y: hudY + 52, text: `Entropy: ${report.scene.directionalEntropy.toFixed(2)} bits`, size: 11, bold: false, color: look.color.text },
    { x: hudX + 12, y: hudY + 70, text: `Clusters: ${report.scene.commonFateClusters}  Crossings: ${report.scene.pathCrossings}`, size: 11, bold: false, color: look.color.text },
    { x: hudX + 12, y: hudY + 88, text: `Viewport moving: ${Math.round(report.scene.peakViewportMovingRatio * 100)}%`, size: 11, bold: false, color: look.color.text },
    { x: hudX + 12, y: hudY + 106, text: `Reduced motion: ${report.reducedMotion.compliant ? "OK" : "FAIL"}`, size: 11, bold: false, color: report.reducedMotion.compliant ? look.color.success : look.color.danger },
  );

  // Velocity sparklines for top 4 movers
  let sy = hudY + 134;
  for (const m of report.movers.slice(0, 4)) {
    if (sy + 48 > hudY + viewport.height - 8) break;
    shapes.push({
      x: hudX + 12,
      y: sy,
      text: `${m.id.slice(0, 18)} (${m.settleMs}ms · ${Math.round(m.overshootRatio * 100)}%)`,
      size: 10,
      bold: false,
      color: look.color.muted,
    });
    const spX = hudX + 12;
    const spY = sy + 16;
    const spW = hudW - 24;
    const spH = 24;
    shapes.push({ x: spX, y: spY, width: spW, height: spH, color: look.color.surfaceLow, border: look.color.border, borderWidth: 1, radius: 3 });
    if (m.samples.length >= 2) {
      const maxT = Math.max(1, m.samples.at(-1)!.t);
      const peak = Math.max(1, m.peakSpeedPxPerSec);
      const pts: number[] = [];
      for (let i = 1; i < m.samples.length; i++) {
        const a = m.samples[i - 1]!;
        const b = m.samples[i]!;
        const speed = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1e-3, (b.t - a.t) / 1_000);
        pts.push((b.t / maxT) * (spW - 4) + 2, spH - 2 - clamp(speed / peak, 0, 1) * (spH - 4));
      }
      if (pts.length >= 4) {
        shapes.push({ x: spX, y: spY, width: spW, height: spH, points: pts, stroke: 1.5, color: look.color.accent });
      }
    }
    sy += 50;
  }

  // 3. Bottom Strip: Extrema-Sampled Filmstrip tiles
  const stripY = mainRect.y + mainRect.height + pad;
  const timestamps = report.scene.keyframeTimestampsMs;
  const tileCount = Math.max(1, timestamps.length);
  const tileGap = 10;
  const availW = totalW - pad * 2 - tileGap * (tileCount - 1);
  const tileW = Math.floor(availW / tileCount);
  const tileBodyH = stripH - 24;
  const tileScale = Math.min((tileW - 4) / Math.max(1, viewport.width), (tileBodyH - 4) / Math.max(1, viewport.height));

  for (let i = 0; i < timestamps.length; i++) {
    const ts = timestamps[i]!;
    const tx = pad + i * (tileW + tileGap);
    const tileClip: Area = { x: tx + 2, y: stripY + 20, width: tileW - 4, height: tileBodyH - 4 };
    shapes.push(
      { x: tx, y: stripY, width: tileW, height: stripH, color: look.color.surface, border: look.color.border, borderWidth: 1, radius: 6 },
      { x: tx + 6, y: stripY + 4, text: `t = ${ts}ms`, size: 10, bold: true, color: look.color.text },
    );
    // Find nearest captured frame
    let nearest = frames[0]!;
    let bestDiff = Infinity;
    for (const f of frames) {
      const diff = Math.abs(f.t - ts);
      if (diff < bestDiff) {
        bestDiff = diff;
        nearest = f;
      }
    }
    for (const s of nearest.shapes) {
      shapes.push(transformShape(s, tileClip.x, tileClip.y, tileScale, 1, tileClip));
    }
  }

  return { shapes, size: { width: totalW, height: totalH }, background: look.color.surfaceLow };
}

export interface GalleryVariantReport {
  name: MotionPersonality;
  settleMs: number;
  overshootRatio: number;
  spatialDisplacementPx: number;
  smoothness: number;
  directionalEntropy: number;
}

/** Runs a transition across all 4 motion personalities and composes a side-by-side Taste Gallery PNG + metrics. */
export function buildMotionGallery(
  prevEngine: Engine,
  nextEngine: Engine,
  config: Pick<DoomedConfig, "window" | "design">,
  options: { isDark?: boolean; metrics?: TextMetrics } = {},
): {
  variants: GalleryVariantReport[];
  shapes: Shape[];
  size: { width: number; height: number };
  background: number;
} {
  const personalities: MotionPersonality[] = ["crisp", "balanced", "expressive", "reduced"];
  const captures = personalities.map((preset) => {
    const designOverride: Design = { ...config.design, motion: { ...config.design?.motion, preset } };
    const capture = inspectTransition(prevEngine, nextEngine, config, {
      isDark: options.isDark,
      metrics: options.metrics,
      designOverride,
      reducedMotion: preset === "reduced",
    });
    const spatialMovers = capture.report.movers.filter((m) => m.kind === "move");
    const maxOvershoot = capture.report.movers.reduce((acc, m) => Math.max(acc, m.overshootRatio), 0);
    const totalSpatial = spatialMovers.reduce((acc, m) => acc + m.travelPx, 0);
    const avgSmoothness =
      spatialMovers.length > 0
        ? Math.round((spatialMovers.reduce((acc, m) => acc + m.smoothness, 0) / spatialMovers.length) * 1000) / 1000
        : 0;
    const summary: GalleryVariantReport = {
      name: preset,
      settleMs: capture.report.scene.durationMs,
      overshootRatio: Math.round(maxOvershoot * 1000) / 1000,
      spatialDisplacementPx: Math.round(totalSpatial * 10) / 10,
      smoothness: avgSmoothness,
      directionalEntropy: capture.report.scene.directionalEntropy,
    };
    return { preset, capture, summary };
  });

  const look = lookOf(config.design, Boolean(options.isDark));
  const pad = 14;
  const gap = 12;
  const colW = Math.max(220, Math.round(config.window.width * 0.55));
  const totalW = pad * 2 + colW * 4 + gap * 3;
  const previewScale = (colW - 12) / Math.max(1, config.window.width);
  const previewH = Math.round(config.window.height * previewScale);
  const sparkH = 26;
  const headerH = 54 + sparkH + 8;
  const totalH = pad * 2 + headerH + previewH + 16;
  const shapes: Shape[] = [];

  for (let i = 0; i < captures.length; i++) {
    const { preset, capture, summary } = captures[i]!;
    const cx = pad + i * (colW + gap);
    const cy = pad;
    const sparkX = cx + 8;
    const sparkY = cy + 48;
    const sparkW = colW - 16;
    const previewClip: Area = { x: cx + 6, y: cy + headerH, width: colW - 12, height: previewH };
    shapes.push(
      { x: cx, y: cy, width: colW, height: headerH + previewH + 10, color: look.color.surface, border: look.color.borderStrong, borderWidth: 1, radius: 8 },
      { x: cx + 10, y: cy + 8, text: preset.toUpperCase(), size: 13, bold: true, color: look.color.accent },
      { x: cx + 10, y: cy + 28, text: `${summary.settleMs}ms · ${Math.round(summary.overshootRatio * 100)}% bounce · ${summary.spatialDisplacementPx}px`, size: 10, bold: false, color: look.color.muted },
      { x: sparkX, y: sparkY, width: sparkW, height: sparkH, color: look.color.surfaceLow, border: look.color.border, borderWidth: 1, radius: 4 },
      { x: previewClip.x, y: previewClip.y, width: previewClip.width, height: previewClip.height, color: look.color.background },
    );

    // Mini displacement curve sparkline (shows crisp fast settle vs expressive overshoot hump vs flat reduced line!)
    const leadMover = capture.report.movers.find((m) => m.kind === "move" && m.travelPx >= 4);
    if (leadMover && leadMover.samples.length >= 2) {
      const first = leadMover.samples[0]!;
      const last = leadMover.samples.at(-1)!;
      const dx = last.x - first.x;
      const dy = last.y - first.y;
      const net = Math.max(1, Math.hypot(dx, dy));
      const maxT = 700; // fixed shared 700ms time axis so faster settle is immediately visible across columns!
      const pts: number[] = [];
      for (const p of leadMover.samples) {
        const proj = ((p.x - first.x) * dx + (p.y - first.y) * dy) / (net * net);
        const px = clamp(p.t / maxT, 0, 1) * (sparkW - 6) + 3;
        const py = sparkH - 4 - clamp(proj / 1.35, 0, 1) * (sparkH - 8);
        pts.push(px, py);
      }
      // Target 1.0 reference line
      const targetY = sparkH - 4 - (1 / 1.35) * (sparkH - 8);
      shapes.push(
        { x: sparkX, y: sparkY, width: sparkW, height: sparkH, points: [3, targetY, sparkW - 3, targetY], stroke: 1, color: look.color.borderStrong, alpha: 0.6 },
        { x: sparkX, y: sparkY, width: sparkW, height: sparkH, points: pts, stroke: 1.8, color: preset === "expressive" ? look.color.warning : look.color.accent },
      );
    }

    const first = capture.frames[0]?.shapes ?? [];
    const last = capture.frames.at(-1)?.shapes ?? [];
    for (const s of first) shapes.push(transformShape(s, previewClip.x, previewClip.y, previewScale, 0.25, previewClip));
    for (const s of last) shapes.push(transformShape(s, previewClip.x, previewClip.y, previewScale, 0.92, previewClip));
    for (const m of capture.report.movers) {
      if (m.kind !== "move" || m.travelPx < 2) continue;
      for (let k = 0; k < m.samples.length; k += 2) {
        const p = m.samples[k]!;
        shapes.push(dotBox(previewClip.x + p.x * previewScale, previewClip.y + p.y * previewScale, 2.5, look.color.accent));
      }
    }
  }

  return {
    variants: captures.map((c) => c.summary),
    shapes,
    size: { width: totalW, height: totalH },
    background: look.color.surfaceLow,
  };
}
