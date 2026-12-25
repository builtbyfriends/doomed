// Band-2 ("average human" perceptual craft) stylistic analyzer over Doomed's rendered Surface tree.
// Advisory metrics & warnings capturing Weber-Fechner size JND, headline punch, alignment rail snapping,
// color calmness, and optical ink density — written with Bun AOT-friendly monomorphic loops.
import { flagEnabled } from "@doomed/protocol/flags";
import type { Area, TextLine } from "@doomed/window";
import type { Element } from "../feature";
import type { CollectedTextLayout, TextBlock } from "./typography";

export type StylisticArchetype = "auto" | "editorial" | "utility" | "dashboard";

export type StylisticRule =
  | "style-near-miss-sizes"
  | "style-weak-headline"
  | "style-alignment-near-miss"
  | "style-color-clutter"
  | "style-density-cramped";

export interface StylisticFinding {
  rule: StylisticRule;
  severity: "warning";
  label?: string;
  detail: string;
  rect?: Area;
}

export interface StylisticMetrics {
  /** Sorted unique rendered non-code font sizes (px). */
  sizes: number[];
  /** Adjacent font-size pairs below Weber-Fechner perceptual JND (< 1.12×). */
  nearMissSizes: { smaller: number; larger: number; ratio: number }[];
  /** Largest heading size divided by dominant body text size (null if no heading or body). */
  headlineRatio: number | null;
  /** Top visual prominence divided by median text prominence. */
  focalDominance: number | null;
  /** Left-edge alignment rail pairs within the 2–10 px "almost aligned" uncanny valley. */
  alignmentNearMisses: {
    x1: number;
    x2: number;
    deltaPx: number;
    label1: string;
    label2: string;
  }[];
  /** Distinct non-code, non-control text ink colors rendered on screen. */
  inkHueCount: number;
  /** Rendered text ink area divided by viewport area (0..1). */
  inkDensity: number;
  /** Vertical optical center of mass as a fraction of viewport height (0 = top, 1 = bottom). */
  verticalEquilibrium: number;
}

export interface StylisticReport {
  /** Composite 0–100 advisory perceptual craft score (100 = zero Band-2 craft warnings). */
  score: number;
  metrics: StylisticMetrics;
  findings: StylisticFinding[];
}

export interface StylisticOptions {
  /** Surface archetype tuning headline-punch expectations (default: `"auto"`). */
  archetype?: StylisticArchetype;
}

function penaltyFor(rule: StylisticRule): number {
  switch (rule) {
    case "style-near-miss-sizes":
      return 12;
    case "style-weak-headline":
      return 15;
    case "style-alignment-near-miss":
      return 12;
    case "style-color-clutter":
      return 10;
    case "style-density-cramped":
      return 12;
  }
}

function median(values: number[]): number {
  const n = values.length;
  if (n === 0) return 0;
  const sorted: number[] = [];
  for (let i = 0; i < n; i++) sorted.push(values[i]!);
  sorted.sort((a, b) => a - b);
  const mid = n >> 1;
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function dominantBodySize(blocks: TextBlock[]): number | null {
  const weights = new Map<number, number>();
  let count = 0;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.isHeading) continue;
    count++;
    const sz = Math.round(b.size);
    weights.set(sz, (weights.get(sz) ?? 0) + b.text.length);
  }
  if (count === 0) return null;
  let bestSize = 0;
  let bestWeight = -1;
  for (const [sz, w] of weights) {
    if (w > bestWeight) {
      bestWeight = w;
      bestSize = sz;
    }
  }
  return bestWeight >= 0 ? bestSize : null;
}

/** Runs Band-2 perceptual craft metrics and advisory stylistic checks over a pre-collected frame text layout. */
export function analyzeStylistics(
  layout: CollectedTextLayout,
  viewport: { width: number; height: number },
  inputRects: Area[],
  options: StylisticOptions = {},
): StylisticReport {
  const archetype = options.archetype ?? "auto";
  if (!flagEnabled("typography_hierarchy_audit")) {
    return {
      score: 100,
      metrics: {
        sizes: [],
        nearMissSizes: [],
        headlineRatio: null,
        focalDominance: null,
        alignmentNearMisses: [],
        inkHueCount: 0,
        inkDensity: 0,
        verticalEquilibrium: 0.5,
      },
      findings: [],
    };
  }
  const { textLines, blocks } = layout;

  const contentBlocks: TextBlock[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (!b.inControl && !b.inGrid && !b.mono) contentBlocks.push(b);
  }

  const nonCodeLines: TextLine[] = [];
  for (let i = 0; i < textLines.length; i++) {
    const t = textLines[i]!;
    if (t.mono) continue;
    const cx = t.x + (t.width ?? 0) / 2;
    const cy = t.y + (t.height ?? t.size) / 2;
    let inInput = false;
    for (let j = 0; j < inputRects.length; j++) {
      const r = inputRects[j]!;
      if (cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height) {
        inInput = true;
        break;
      }
    }
    if (!inInput) nonCodeLines.push(t);
  }

  const findings: StylisticFinding[] = [];

  // 1. Weber-Fechner Size-Step JND (`style-near-miss-sizes`): adjacent non-code font sizes < 1.12× apart.
  // An isolated `<= 13px` caption/table micro-pair (e.g. Doomed's default 12px muted xs + 13px regular sm) is only flagged
  // when both sizes share the same weight+color (relying solely on a 1px size delta) or form a >= 3-step 1px ladder (e.g. 12→13→14px).
  const stylesBySize = new Map<number, Set<string>>();
  for (let i = 0; i < nonCodeLines.length; i++) {
    const l = nonCodeLines[i]!;
    const sz = Math.round(l.size);
    let set = stylesBySize.get(sz);
    if (set === undefined) {
      set = new Set<string>();
      stylesBySize.set(sz, set);
    }
    set.add(`${l.bold ? 1 : 0}:${l.color}`);
  }
  const sizes: number[] = [];
  for (const sz of stylesBySize.keys()) sizes.push(sz);
  sizes.sort((a, b) => a - b);

  const rawNearMiss: { smaller: number; larger: number; ratio: number }[] = [];
  for (let i = 0; i < sizes.length - 1; i++) {
    const smaller = sizes[i]!;
    const larger = sizes[i + 1]!;
    const ratio = larger / smaller;
    if (ratio < 1.12) rawNearMiss.push({ smaller, larger, ratio });
  }
  const nearMissSizes: { smaller: number; larger: number; ratio: number }[] = [];
  for (let i = 0; i < rawNearMiss.length; i++) {
    const p = rawNearMiss[i]!;
    let flagPair = rawNearMiss.length >= 2 || p.larger >= 14;
    if (!flagPair) {
      const a = stylesBySize.get(p.smaller);
      const b = stylesBySize.get(p.larger);
      if (a !== undefined && b !== undefined) {
        for (const sig of a) {
          if (b.has(sig)) {
            flagPair = true;
            break;
          }
        }
      }
    }
    if (flagPair) nearMissSizes.push(p);
  }
  if (nearMissSizes.length > 0) {
    const pairTexts: string[] = [];
    for (let i = 0; i < nearMissSizes.length; i++) {
      const p = nearMissSizes[i]!;
      pairTexts.push(`${p.smaller}→${p.larger}px (${p.ratio.toFixed(2)}×)`);
    }
    findings.push({
      rule: "style-near-miss-sizes",
      severity: "warning",
      detail: `Adjacent text sizes ${pairTexts.join(", ")} are below the ~1.12× perceptual JND; separate tiers by at least 12–15% or merge near-identical sizes`,
    });
  }

  // 2. Headline Punch (`style-weak-headline`): primary heading too close in size to dominant body copy
  let primaryHeading: TextBlock | undefined;
  let maxHeading = -1;
  for (let i = 0; i < contentBlocks.length; i++) {
    const b = contentBlocks[i]!;
    if (b.isHeading && b.size > maxHeading) {
      maxHeading = b.size;
      primaryHeading = b;
    }
  }
  const bodySize = dominantBodySize(contentBlocks);
  const headlineRatio =
    primaryHeading !== undefined && bodySize !== null && bodySize > 0 ? maxHeading / bodySize : null;
  const minPunch = archetype === "editorial" ? 1.45 : 1.33;
  if (
    contentBlocks.length >= 3 &&
    primaryHeading !== undefined &&
    headlineRatio !== null &&
    headlineRatio < minPunch - 0.005
  ) {
    findings.push({
      rule: "style-weak-headline",
      severity: "warning",
      label: primaryHeading.text.slice(0, 40),
      detail: `Primary heading "${primaryHeading.text.slice(0, 32)}" (${maxHeading}px) is only ${headlineRatio.toFixed(2)}× the ${bodySize}px body size (target >= ${minPunch.toFixed(2)}× for clear focal hierarchy)`,
      rect: {
        x: primaryHeading.x,
        y: primaryHeading.y,
        width: primaryHeading.width,
        height: primaryHeading.height,
      },
    });
  }

  // 3. Focal Prominence Dominance (metric)
  const prominences: number[] = [];
  for (let i = 0; i < contentBlocks.length; i++) {
    const b = contentBlocks[i]!;
    prominences.push(b.size * (b.bold ? 1.25 : 1.0) * (b.isMuted ? 0.85 : 1.0));
  }
  prominences.sort((a, b) => b - a);
  const medProm = median(prominences);
  const focalDominance = prominences.length >= 2 && medProm > 0 ? prominences[0]! / medProm : null;

  // 4. Alignment Rail Near-Misses (`style-alignment-near-miss`): 2–10 px left-edge jitter within the same Surface scope
  const alignmentNearMisses: StylisticMetrics["alignmentNearMisses"] = [];
  const byScope = new Map<Element | undefined, TextBlock[]>();
  for (let i = 0; i < contentBlocks.length; i++) {
    const b = contentBlocks[i]!;
    if (b.align === "center" || b.align === "end") continue;
    let list = byScope.get(b.surfaceScope);
    if (list === undefined) {
      list = [];
      byScope.set(b.surfaceScope, list);
    }
    list.push(b);
  }
  for (const scopeBlocks of byScope.values()) {
    const sortedByY: TextBlock[] = [];
    for (let i = 0; i < scopeBlocks.length; i++) sortedByY.push(scopeBlocks[i]!);
    sortedByY.sort((a, b) => (Math.abs(a.y - b.y) <= 4 ? a.x - b.x : a.y - b.y));

    const rowStarts: TextBlock[] = [];
    for (let i = 0; i < sortedByY.length; i++) {
      const b = sortedByY[i]!;
      const prev = rowStarts.length > 0 ? rowStarts[rowStarts.length - 1] : undefined;
      if (prev !== undefined) {
        const tol = Math.max(prev.size, b.size) * 0.6;
        if (Math.abs(b.y - prev.y) <= tol) {
          if (b.x < prev.x) rowStarts[rowStarts.length - 1] = b;
          continue;
        }
      }
      rowStarts.push(b);
    }

    const byX = new Map<number, TextBlock>();
    for (let i = 0; i < rowStarts.length; i++) {
      const b = rowStarts[i]!;
      const rx = Math.round(b.x);
      if (!byX.has(rx)) byX.set(rx, b);
    }
    const xs: number[] = [];
    for (const rx of byX.keys()) xs.push(rx);
    xs.sort((a, b) => a - b);

    for (let i = 0; i < xs.length - 1; i++) {
      const x1 = xs[i]!;
      const x2 = xs[i + 1]!;
      const deltaPx = x2 - x1;
      if (deltaPx >= 2 && deltaPx <= 10) {
        const b1 = byX.get(x1)!;
        const b2 = byX.get(x2)!;
        alignmentNearMisses.push({
          x1,
          x2,
          deltaPx,
          label1: b1.text.slice(0, 28),
          label2: b2.text.slice(0, 28),
        });
        findings.push({
          rule: "style-alignment-near-miss",
          severity: "warning",
          label: b2.text.slice(0, 40),
          detail: `Left edge of "${b2.text.slice(0, 28)}" (x=${x2}) drifts ${deltaPx} px off sibling rail "${b1.text.slice(0, 28)}" (x=${x1}); snap to the same rail or separate by >= 16 px`,
          rect: { x: b2.x, y: b2.y, width: b2.width, height: b2.height },
        });
      }
    }
  }

  // 5. Color / Ink Clutter (`style-color-clutter`): > 4 distinct non-code, non-control text ink colors
  const inkColors = new Set<number>();
  for (let i = 0; i < contentBlocks.length; i++) {
    const lines = contentBlocks[i]!.lines;
    for (let j = 0; j < lines.length; j++) {
      const line = lines[j]!;
      if (!line.mono) inkColors.add(line.color);
    }
  }
  const inkHueCount = inkColors.size;
  if (inkHueCount > 4) {
    findings.push({
      rule: "style-color-clutter",
      severity: "warning",
      detail: `Screen uses ${inkHueCount} distinct non-code text ink colors (recommended <= 4: primary, muted, and at most 2 semantic accents)`,
    });
  }

  // 6. Optical Ink Density & Vertical Equilibrium (`style-density-cramped`)
  const vpArea = Math.max(1, viewport.width * viewport.height);
  const vpHeight = Math.max(1, viewport.height);
  let totalTextArea = 0;
  let weightedY = 0;
  for (let i = 0; i < textLines.length; i++) {
    const l = textLines[i]!;
    const h = l.height ?? l.size;
    const area = (l.width ?? 0) * h;
    totalTextArea += area;
    weightedY += ((l.y + h / 2) / vpHeight) * area;
  }
  const inkDensity = totalTextArea / vpArea;
  const verticalEquilibrium = totalTextArea > 0 ? weightedY / totalTextArea : 0.5;
  if (contentBlocks.length >= 4 && vpArea >= 120_000 && inkDensity > 0.35) {
    findings.push({
      rule: "style-density-cramped",
      severity: "warning",
      detail: `Text ink fills ${Math.round(inkDensity * 100)}% of the viewport (recommended <= 35%); increase outer margins, section spacing, or column breathing room`,
    });
  }

  // Composite advisory craft score (0–100), capping duplicate rule deductions cleanly
  let score = 100;
  const counted = new Set<StylisticRule>();
  for (let i = 0; i < findings.length; i++) {
    const rule = findings[i]!.rule;
    const pen = penaltyFor(rule);
    if (counted.has(rule)) {
      score -= Math.round(pen / 3);
    } else {
      counted.add(rule);
      score -= pen;
    }
  }
  score = Math.max(0, Math.min(100, score));

  return {
    score,
    metrics: {
      sizes,
      nearMissSizes,
      headlineRatio,
      focalDominance,
      alignmentNearMisses,
      inkHueCount,
      inkDensity,
      verticalEquilibrium,
    },
    findings,
  };
}

export function formatStylistics(report: StylisticReport): string {
  const { score, metrics, findings } = report;
  const parts: string[] = [
    `stylistics: ${score}/100 (${findings.length} advisory ${findings.length === 1 ? "note" : "notes"})`,
    `  metrics: sizes=[${metrics.sizes.join(",")}]px, headline=${metrics.headlineRatio !== null ? `${metrics.headlineRatio.toFixed(2)}×` : "n/a"}, inks=${metrics.inkHueCount}, inkDensity=${(metrics.inkDensity * 100).toFixed(1)}%, yBalance=${Math.round(metrics.verticalEquilibrium * 100)}%`,
  ];
  for (let i = 0; i < findings.length; i++) {
    const f = findings[i]!;
    parts.push(`  [warning:${f.rule}] ${f.detail}`);
  }
  return parts.join("\n");
}
