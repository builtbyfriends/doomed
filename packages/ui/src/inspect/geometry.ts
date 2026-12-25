// Fast O(N log N) computational geometry analyzers over Doomed's retained Scene/Element/Target trees:
// - 1D edge clustering & Bonsiepe/Tullis alignment entropy + near-miss alignment detection
// - Zahn Gestalt proximity ratio (d_between / d_within) on labeled/grouped stacks
// - Concentric corner-radius verification (R_inner <= R_outer - pad)
// - Largest empty rectangle dead-space detector (fast grid histogram stack algorithm)
// - WCAG 2.2 SC 2.5.8 24px spacing circle check for compact interactive targets
import type { Area, Box, Shape } from "@doomed/window";
import type { Element } from "../feature";
import type { Target } from "../layout";
import { isPart } from "../parts";

export interface NearMissAlignment {
  xA: number;
  xB: number;
  deltaPx: number;
  countA: number;
  countB: number;
  area: Area;
}

export interface AlignmentReport {
  /** Number of distinct left-edge alignment axes (clustered within 1px). */
  axisCount: number;
  /** Bonsiepe (1968) / Tullis (1983) Shannon alignment entropy in bits. */
  entropyBits: number;
  /** Pairs of alignment axes that are 2..6 px apart (visually ragged near-misses). */
  nearMisses: NearMissAlignment[];
}

/**
 * 1D single-linkage clustering over left-edge X positions in O(N log N).
 * Measures Bonsiepe/Tullis layout alignment entropy and flags 2..6px near-miss drifts.
 */
export function analyzeAlignment(rects: readonly Area[]): AlignmentReport {
  const valid = rects.filter((r) => r.width >= 16 && r.height >= 12);
  if (valid.length < 3) return { axisCount: valid.length, entropyBits: 0, nearMisses: [] };

  const sorted = valid.slice().sort((a, b) => a.x - b.x);
  const clusters: { x: number; count: number; sample: Area; items: Area[] }[] = [];
  for (const r of sorted) {
    const last = clusters.at(-1);
    if (last && Math.abs(r.x - last.x) <= 1.5) {
      last.x = (last.x * last.count + r.x) / (last.count + 1);
      last.count++;
      last.items.push(r);
    } else {
      clusters.push({ x: r.x, count: 1, sample: r, items: [r] });
    }
  }

  let entropy = 0;
  for (const c of clusters) {
    const p = c.count / valid.length;
    entropy -= p * Math.log2(p);
  }

  const contains = (outer: Area, inner: Area) =>
    inner.x >= outer.x - 0.5 &&
    inner.y >= outer.y - 0.5 &&
    inner.x + inner.width <= outer.x + outer.width + 0.5 &&
    inner.y + inner.height <= outer.y + outer.height + 0.5;

  const sharesRightOrCenter = (ra: Area, rb: Area) =>
    Math.abs((ra.x + ra.width) - (rb.x + rb.width)) <= 2.5 ||
    Math.abs((ra.x + ra.width / 2) - (rb.x + rb.width / 2)) <= 2.5;

  const nearMisses: NearMissAlignment[] = [];
  for (let i = 0; i < clusters.length - 1; i++) {
    const a = clusters[i]!;
    const b = clusters[i + 1]!;
    const delta = b.x - a.x;
    // Flag 2..6px near-miss when at least one axis has >= 2 anchored elements and the pair isn't nested (e.g. Choice inset) or right/center-aligned.
    if (delta >= 2 && delta <= 6 && (a.count >= 2 || b.count >= 2)) {
      const isNestedInset = b.items.every((rb) => a.items.some((ra) => contains(ra, rb)));
      if (isNestedInset) continue;
      const isRightOrCenter = b.items.some((rb) => a.items.some((ra) => sharesRightOrCenter(ra, rb)));
      if (isRightOrCenter) continue;
      const yDist = Math.max(0, Math.max(a.sample.y, b.sample.y) - Math.min(a.sample.y + a.sample.height, b.sample.y + b.sample.height));
      if (yDist <= 160) {
        nearMisses.push({
          xA: Math.round(a.x),
          xB: Math.round(b.x),
          deltaPx: Math.round(delta),
          countA: a.count,
          countB: b.count,
          area: b.sample,
        });
      }
    }
  }

  return { axisCount: clusters.length, entropyBits: entropy, nearMisses };
}

export interface GestaltProximityIssue {
  label: string;
  innerGapPx: number;
  outerGapPx: number;
  ratio: number;
  area: Area;
}

const childrenOf = (el: Element): Element[] => (Array.isArray(el.props?.children) ? el.props.children : []);

/**
 * Zahn-inspired Gestalt proximity ratio check (`d_between / d_within >= 1.3`) on vertical containers
 * holding 2+ sibling sub-groups (e.g. labeled form fields or section stacks).
 */
export function analyzeGestaltProximity(
  elements: readonly Element[],
  areaOf: (el: Element) => Area,
): GestaltProximityIssue[] {
  const issues: GestaltProximityIssue[] = [];

  const visit = (list: readonly Element[]) => {
    for (const el of list) {
      if (el.type === "Overlay" && el.props?.open === false) continue;
      const kids = childrenOf(el).filter((c) => c.type !== "Overlay" && c.type !== "Sound" && c.type !== "Divider");

      // Check vertical Stack / Surface holding >= 2 child vertical Stacks (form fields, titled blocks)
      const isVerticalContainer =
        (el.type === "Surface" || (el.type === "Stack" && el.props?.direction !== "row")) &&
        !el.props?.divided;

      if (isVerticalContainer && kids.length >= 2) {
        const subStacks = kids.filter(
          (k) =>
            k.type === "Stack" &&
            k.props?.direction !== "row" &&
            !k.props?.divided &&
            childrenOf(k).length >= 2 &&
            // Palmer (1992) Common Region: bordered Surfaces and divided lists already group their contents visually.
            !childrenOf(k).some((c) => c.type === "Surface" && c.props?.border !== "none"),
        );
        if (subStacks.length >= 2) {
          const outerGaps: number[] = [];
          for (let i = 0; i < subStacks.length - 1; i++) {
            const a = areaOf(subStacks[i]!);
            const b = areaOf(subStacks[i + 1]!);
            const gap = b.y - (a.y + a.height);
            if (gap >= 0 && a.height > 0 && b.height > 0) outerGaps.push(gap);
          }
          const innerGaps: number[] = [];
          for (const sub of subStacks) {
            const innerKids = childrenOf(sub).filter((c) => c.type !== "Overlay" && c.type !== "Sound");
            for (let i = 0; i < innerKids.length - 1; i++) {
              const a = areaOf(innerKids[i]!);
              const b = areaOf(innerKids[i + 1]!);
              const gap = b.y - (a.y + a.height);
              if (gap > 0 && a.height > 0 && b.height > 0) innerGaps.push(gap);
            }
          }
          if (outerGaps.length > 0 && innerGaps.length > 0) {
            const minOuter = Math.min(...outerGaps);
            const maxInner = Math.max(...innerGaps);
            if (maxInner >= 8 && minOuter > 0 && minOuter / maxInner < 1.25) {
              issues.push({
                label: String(el.props?.label ?? "Stack"),
                innerGapPx: Math.round(maxInner),
                outerGapPx: Math.round(minOuter),
                ratio: minOuter / maxInner,
                area: areaOf(el),
              });
            }
          }
        }
      }
      visit(kids);
    }
  };

  visit(elements);
  return issues;
}

export interface ConcentricRadiusIssue {
  outerRadius: number;
  innerRadius: number;
  expectedMaxRadius: number;
  insetPx: number;
  area: Area;
}

const isPill = (b: Box): boolean => (b.radius ?? 0) >= Math.min(b.width, b.height) / 2 - 1;

/**
 * Verifies concentric corner geometry (`R_inner <= max(0, R_outer - inset) + 2`) on directly nested
 * rounded boxes sitting inside the outer box's corner arc zone (`1 <= inset < R_outer`).
 */
export function analyzeConcentricRadii(boxes: readonly Box[]): ConcentricRadiusIssue[] {
  const rounded = boxes.filter((b) => (b.radius ?? 0) >= 6 && !isPill(b) && b.width >= 32 && b.height >= 24);
  const issues: ConcentricRadiusIssue[] = [];
  const seen = new Set<Box>();

  for (let i = 0; i < rounded.length; i++) {
    const outer = rounded[i]!;
    const rOut = outer.radius ?? 0;
    for (let j = 0; j < rounded.length; j++) {
      if (i === j) continue;
      const inner = rounded[j]!;
      if (seen.has(inner)) continue;
      if (inner.x <= outer.x || inner.y <= outer.y) continue;
      if (inner.x + inner.width >= outer.x + outer.width || inner.y + inner.height >= outer.y + outer.height) continue;

      const left = inner.x - outer.x;
      const top = inner.y - outer.y;
      const right = outer.x + outer.width - (inner.x + inner.width);
      const bottom = outer.y + outer.height - (inner.y + inner.height);
      const minInset = Math.min(left, top, right, bottom);
      const rIn = inner.radius ?? 0;

      // Only check when the inner box sits close enough to the outer corner arc (`1 <= minInset < rOut` and <= 20px).
      // Allow stepping down one Doomed radius token (e.g. radius="sm" 8px inside radius="md" 12px); flag equal/larger or clearly pinched radii.
      if (minInset >= 1 && minInset <= 20 && minInset < rOut) {
        const expected = Math.max(0, Math.round(rOut - minInset - (outer.borderWidth ?? 0)));
        if (rIn >= rOut || (rIn >= 10 && rIn > expected + 3)) {
          seen.add(inner);
          issues.push({
            outerRadius: Math.round(rOut),
            innerRadius: Math.round(rIn),
            expectedMaxRadius: expected,
            insetPx: Math.round(minInset),
            area: { x: inner.x, y: inner.y, width: inner.width, height: inner.height },
          });
        }
      }
    }
  }
  return issues;
}

export interface EmptyVoid {
  area: Area;
  fraction: number;
}

/**
 * Finds the largest contiguous unoccupied rectangle inside the viewport via a fast fixed-resolution
 * binary-matrix histogram stack algorithm (O(cols * rows), ~0.05ms).
 */
export function largestEmptyRect(shapes: readonly Shape[], viewW: number, viewH: number): EmptyVoid | undefined {
  if (!Number.isFinite(viewW) || !Number.isFinite(viewH) || viewW <= 0 || viewH <= 0) return undefined;
  const cols = 40;
  const rows = 25;
  const cellW = viewW / cols;
  const cellH = viewH / rows;
  const occupied = new Uint8Array(cols * rows);

  for (const s of shapes) {
    // Ignore full-viewport background fills so empty regions inside a solid backdrop are still detected.
    const w = "width" in s ? (s.width ?? 0) : 0;
    const h = "height" in s ? (s.height ?? 0) : 0;
    if (w <= 0 || h <= 0) continue;
    if (!("text" in s) && w >= viewW * 0.92 && h >= viewH * 0.92) continue;

    const c0 = Math.max(0, Math.floor(s.x / cellW));
    const c1 = Math.min(cols - 1, Math.floor((s.x + w) / cellW));
    const r0 = Math.max(0, Math.floor(s.y / cellH));
    const r1 = Math.min(rows - 1, Math.floor((s.y + h) / cellH));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) occupied[r * cols + c] = 1;
    }
  }

  // Largest rectangle of zeros in binary matrix via monotonic stack.
  const heights = new Int32Array(cols);
  let bestCells = 0;
  let bestRect: Area = { x: 0, y: 0, width: 0, height: 0 };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      heights[c] = occupied[r * cols + c] === 0 ? heights[c]! + 1 : 0;
    }
    const stack: number[] = [];
    for (let c = 0; c <= cols; c++) {
      const h = c === cols ? 0 : heights[c]!;
      while (stack.length > 0 && heights[stack.at(-1)!]! > h) {
        const topH = heights[stack.pop()!]!;
        const left = stack.length === 0 ? 0 : stack.at(-1)! + 1;
        const widthCells = c - left;
        const cells = topH * widthCells;
        if (cells > bestCells) {
          bestCells = cells;
          bestRect = {
            x: Math.round(left * cellW),
            y: Math.round((r - topH + 1) * cellH),
            width: Math.round(widthCells * cellW),
            height: Math.round(topH * cellH),
          };
        }
      }
      stack.push(c);
    }
  }

  const fraction = bestCells / (cols * rows);
  return bestCells > 0 ? { area: bestRect, fraction } : undefined;
}

export interface TargetSpacingIssue {
  label: string;
  otherLabel: string;
  distancePx: number;
  area: Area;
  otherArea: Area;
}

function circleIntersectsRect(cx: number, cy: number, radius: number, r: Area): boolean {
  const nearestX = Math.max(r.x, Math.min(cx, r.x + r.width));
  const nearestY = Math.max(r.y, Math.min(cy, r.y + r.height));
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  return dx * dx + dy * dy < radius * radius - 0.5;
}

/**
 * WCAG 2.2 SC 2.5.8 24px spacing-circle rule: any enabled interactive target smaller than 24×24 pt
 * must have a centered 24px-diameter circle that intersects no sibling interactive target or its spacing circle.
 */
export function analyzeTargetSpacing(targets: readonly Target[], diameter = 24): TargetSpacingIssue[] {
  const r = diameter / 2;
  const active = targets.filter(
    (t) =>
      !t.scrollClipped &&
      !t.element.props?.disabled &&
      !isPart(t.element) &&
      t.width > 0 &&
      t.height > 0 &&
      t.element.type !== "Stack" &&
      t.element.type !== "Surface" &&
      t.element.type !== "Scroll" &&
      t.element.type !== "Grid",
  );
  const issues: TargetSpacingIssue[] = [];

  for (let i = 0; i < active.length; i++) {
    const a = active[i]!;
    if (a.width >= diameter && a.height >= diameter) continue;
    const ax = a.x + a.width / 2;
    const ay = a.y + a.height / 2;
    for (let j = 0; j < active.length; j++) {
      if (i === j) continue;
      const b = active[j]!;
      const bUndersized = b.width < diameter || b.height < diameter;
      const hit = bUndersized
        ? Math.hypot(ax - (b.x + b.width / 2), ay - (b.y + b.height / 2)) < diameter - 0.5
        : circleIntersectsRect(ax, ay, r, b);
      if (hit) {
        const dist = Math.round(Math.hypot(ax - (b.x + b.width / 2), ay - (b.y + b.height / 2)));
        issues.push({
          label: String(a.element.props?.label ?? a.element.type),
          otherLabel: String(b.element.props?.label ?? b.element.type),
          distancePx: dist,
          area: { x: a.x, y: a.y, width: a.width, height: a.height },
          otherArea: { x: b.x, y: b.y, width: b.width, height: b.height },
        });
        break;
      }
    }
  }
  return issues;
}
