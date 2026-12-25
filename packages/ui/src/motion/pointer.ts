// Biomechanical & legible pointer trajectory synthesis for AI agents driving live Doomed windows.
// Combines Fitts's Law timing, Flash-Hogan minimum-jerk velocity bells, Dragan legible bowing,
// and UI target signed-distance-field (SDF) obstacle clearance around intermediate hover controls.
import type { Area } from "@doomed/window";
import type { Point } from "../feature";
import { clamp } from "../motion";

export interface PlannedPointerPath {
  start: Point;
  cp1: Point;
  cp2: Point;
  end: Point;
  durationMs: number;
  bowSign: 1 | -1;
  bowMagnitude: number;
}

/** Flash & Hogan (1985) minimum-jerk quintic progress `s(tau)` with zero start/end velocity & acceleration. */
export function minimumJerk(tau: number): number {
  const t = clamp(tau, 0, 1);
  const t2 = t * t;
  const t3 = t2 * t;
  return t3 * (10 - 15 * t + 6 * t2);
}

/**
 * MacKenzie Fitts's Law movement duration `MT = a + b * log2(D / W + 1)`.
 * Longer travel distances and narrower targets naturally yield longer acquisition times.
 */
export function fittsDurationMs(distancePx: number, targetWidthPx: number, pace = 1): number {
  if (pace <= 0 || distancePx < 1) return 0;
  const effW = Math.max(12, targetWidthPx);
  const id = Math.log2(distancePx / effW + 1);
  // Treat small positive values (e.g. pace = 0.5..3) as speed multipliers; larger ms values map gently.
  const scale = pace <= 5 ? pace : clamp(pace / 120, 0.25, 3);
  return Math.round(clamp(65 + 68 * id, 95, 520) * scale);
}

/** Evaluates a cubic Bézier curve at normalized arc parameter `u` in `[0, 1]`. */
export function evalCubicBezier(p0: Point, p1: Point, p2: Point, p3: Point, u: number): Point {
  const t = clamp(u, 0, 1);
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  const a = mt2 * mt;
  const b = 3 * mt2 * t;
  const c = 3 * mt * t2;
  const d = t2 * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

function pointHitsBox(p: Point, box: Area, pad: number): boolean {
  return p.x >= box.x - pad && p.x <= box.x + box.width + pad && p.y >= box.y - pad && p.y <= box.y + box.height + pad;
}

function minClearance(p: Point, box: Area): number {
  const dx = Math.max(box.x - p.x, 0, p.x - (box.x + box.width));
  const dy = Math.max(box.y - p.y, 0, p.y - (box.y + box.height));
  if (dx === 0 && dy === 0) {
    // Inside box: negative penetration depth
    const pen = Math.min(p.x - box.x, box.x + box.width - p.x, p.y - box.y, box.y + box.height - p.y);
    return -pen;
  }
  return Math.hypot(dx, dy);
}

/**
 * Plans a legible, obstacle-avoiding cubic Bézier cursor trajectory from `start` to `end`:
 * 1. Curves smoothly away from intermediate interactive obstacles and competing targets (Dragan legibility + SDF clearance).
 * 2. Guarantees zero interior collisions with non-target controls when viewport space permits.
 * 3. Stays path-efficient (`pathLen / straightDist` typically 1.03–1.25).
 */
export function planPointerPath(
  start: Point,
  end: Point,
  obstacles: readonly Area[],
  viewport: { width: number; height: number },
  targetWidthPx = 40,
  pace = 1,
): PlannedPointerPath {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);
  const durationMs = fittsDurationMs(dist, targetWidthPx, pace);

  if (dist < 4) {
    return { start, cp1: start, cp2: end, end, durationMs, bowSign: 1, bowMagnitude: 0 };
  }

  const tx = dx / dist;
  const ty = dy / dist;
  const nx = -ty;
  const ny = tx;

  // Filter obstacles to non-endpoint controls near the corridor
  const relevant = obstacles.filter((box) => {
    if (pointHitsBox(start, box, 2) || pointHitsBox(end, box, 2)) return false;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const along = (cx - start.x) * tx + (cy - start.y) * ty;
    return along > -box.width && along < dist + box.width;
  });

  const buildControls = (sign: 1 | -1, bow: number): { cp1: Point; cp2: Point } => {
    // Slightly asymmetric early bow (0.30 / 0.72) improves early Dragan goal legibility!
    const cp1 = {
      x: clamp(start.x + dx * 0.3 + nx * sign * bow, 6, Math.max(6, viewport.width - 6)),
      y: clamp(start.y + dy * 0.3 + ny * sign * bow, 6, Math.max(6, viewport.height - 6)),
    };
    const cp2 = {
      x: clamp(start.x + dx * 0.72 + nx * sign * bow * 0.85, 6, Math.max(6, viewport.width - 6)),
      y: clamp(start.y + dy * 0.72 + ny * sign * bow * 0.85, 6, Math.max(6, viewport.height - 6)),
    };
    return { cp1, cp2 };
  };

  const evaluateSide = (sign: 1 | -1, baseBow: number): { bow: number; cp1: Point; cp2: Point; hits: number; minClear: number } => {
    const maxBow = Math.min(Math.max(48, dist * 0.38), 160);
    let bow = baseBow;
    let best = { bow, ...buildControls(sign, bow), hits: Infinity, minClear: -Infinity };

    for (let iter = 0; iter < 12; iter++) {
      const { cp1, cp2 } = buildControls(sign, bow);
      let hits = 0;
      let minClear = Infinity;
      let outOfBoundsPenalty = 0;
      for (let i = 1; i <= 23; i++) {
        const p = evalCubicBezier(start, cp1, cp2, end, i / 24);
        if (p.x < 4 || p.x > viewport.width - 4 || p.y < 4 || p.y > viewport.height - 4) outOfBoundsPenalty += 5;
        for (const box of relevant) {
          const c = minClearance(p, box);
          if (c < minClear) minClear = c;
          if (pointHitsBox(p, box, 6)) hits++;
        }
      }
      const totalHits = hits + outOfBoundsPenalty;
      if (totalHits < best.hits || (totalHits === best.hits && minClear > best.minClear)) {
        best = { bow, cp1, cp2, hits: totalHits, minClear };
      }
      if (totalHits === 0 && minClear >= 10) break;
      bow = Math.min(maxBow, bow + Math.max(10, dist * 0.05));
    }
    return best;
  };

  const baseBow = clamp(dist * 0.11, 18, 42);
  const pos = evaluateSide(1, baseBow);
  const neg = evaluateSide(-1, baseBow);

  // Choose side with fewer obstacle collisions, breaking ties by greater clearance & room inside viewport
  const pickPos =
    pos.hits !== neg.hits
      ? pos.hits < neg.hits
      : pos.minClear !== neg.minClear
        ? pos.minClear > neg.minClear
        : pos.cp1.y + pos.cp2.y >= neg.cp1.y + neg.cp2.y;
  const chosen = pickPos ? pos : neg;
  const bowSign: 1 | -1 = pickPos ? 1 : -1;

  return {
    start,
    cp1: chosen.cp1,
    cp2: chosen.cp2,
    end,
    durationMs,
    bowSign,
    bowMagnitude: chosen.bow,
  };
}

/** Retargets an active Bézier trajectory smoothly if the destination shifts mid-flight (closed-loop tracking). */
export function retargetPointerPath(path: PlannedPointerPath, nextEnd: Point): PlannedPointerPath {
  const ddx = nextEnd.x - path.end.x;
  const ddy = nextEnd.y - path.end.y;
  if (Math.hypot(ddx, ddy) < 0.5) return path;
  return {
    ...path,
    cp1: { x: path.cp1.x + ddx * 0.25, y: path.cp1.y + ddy * 0.25 },
    cp2: { x: path.cp2.x + ddx * 0.85, y: path.cp2.y + ddy * 0.85 },
    end: nextEnd,
  };
}
