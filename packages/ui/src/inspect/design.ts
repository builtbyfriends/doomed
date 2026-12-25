// Experimental mechanical UI, visual design, color, typography, Gestalt, and UX checks (`auditDesign`).
// Every finding emits a concrete admissible-alternative fix (VeriHarness pattern) and targets <10% false positives.
import { isBox, type Area, type Box, type Shape, type TextLine } from "@doomed/window";
import { withoutBackdrops } from "@doomed/window/clip";
import type { Element } from "../feature";
import { textOf } from "../screen";
import { Surface } from "../surface";
import { contrast, signalNames } from "@doomed/protocol/tokens";
import { APCA_HALATION_LC, calcAPCA, minApcaLc } from "@doomed/protocol/tokens/apca";
import { findCvdCollisions } from "@doomed/protocol/tokens/cvd";
import {
  analyzeAlignment,
  analyzeConcentricRadii,
  analyzeGestaltProximity,
  analyzeTargetSpacing,
  largestEmptyRect,
} from "./geometry";

export type DesignFamily = "hierarchy" | "color" | "typography" | "geometry" | "microcopy";

export type DesignRule =
  | "multiple-primary-actions"
  | "nested-bordered-surface"
  | "heading-hierarchy"
  | "accent-area-overuse"
  | "apca-contrast"
  | "dark-halation"
  | "non-text-contrast"
  | "cvd-signal-collision"
  | "prose-measure"
  | "type-scale-bloat"
  | "widow-word"
  | "elastic-text-overflow"
  | "near-miss-alignment"
  | "alignment-entropy"
  | "gestalt-proximity-ratio"
  | "concentric-radius-mismatch"
  | "dead-space-void"
  | "target-spacing-circle"
  | "vague-or-jargon-label"
  | "placeholder-or-spacer-hack";

export interface DesignFinding {
  rule: DesignRule;
  family: DesignFamily;
  severity: "error" | "warning";
  label?: string;
  detail: string;
  /** Exact admissible-alternative replacement (VeriHarness pattern). */
  fix: string;
  rect?: Area;
}

export interface DesignAuditOptions {
  /**
   * Rule preset:
   * - `"core"`: proven high-precision best-practice rules (default for always-on `doomed audit` / `doomed check` warnings).
   * - `"full"`: all 20 rules including stricter/experimental checks (default when calling `auditDesign()` directly or passing `--design`).
   */
  preset?: "core" | "full";
  /** Restrict checks to specific rule families (used for fractional-factorial ablations). */
  families?: readonly DesignFamily[];
  /** Individual rule IDs to skip. */
  disable?: readonly DesignRule[];
  /** Run WCAG SC 1.4.12 elastic text-spacing stress pass (default true for `"full"`, false for `"core"`). */
  checkElasticText?: boolean;
}

/** Proven, high-precision universal best-practice rules graduated to always-on non-blocking warnings. */
export const CORE_DESIGN_RULES: ReadonlySet<DesignRule> = new Set<DesignRule>([
  "multiple-primary-actions",
  "nested-bordered-surface",
  "heading-hierarchy",
  "accent-area-overuse",
  "apca-contrast",
  "dark-halation",
  "non-text-contrast",
  "prose-measure",
  "concentric-radius-mismatch",
  "near-miss-alignment",
  "gestalt-proximity-ratio",
  "placeholder-or-spacer-hack",
]);

const ALL_FAMILIES: readonly DesignFamily[] = ["hierarchy", "color", "typography", "geometry", "microcopy"];
const VAGUE_CTAS = new Set(["submit", "ok", "click here", "click", "button", "go", "action", "do it"]);
const PLACEHOLDER_RE = /\b(lorem ipsum|todo|fixme|placeholder|tbd)\b|^item\s+[0-9]+$/i;
const IDENT_LEAK_RE = /^[a-z]+[A-Z][a-zA-Z0-9]*$|^[a-z]+_[a-z0-9_]+$/;

const childrenOf = (el: Element): Element[] => (Array.isArray(el.props?.children) ? el.props.children : []);

function pointInArea(x: number, y: number, a: Area): boolean {
  return x >= a.x && x <= a.x + a.width && y >= a.y && y <= a.y + a.height;
}

function enclosingBg(x: number, y: number, boxes: readonly Box[], rootBg: number): number {
  let bg = rootBg;
  for (const box of boxes) {
    if (pointInArea(x, y, box)) bg = box.color;
  }
  return bg;
}

/** Runs mechanical UI, design, color, typography, Gestalt, and microcopy checks on `surface`. */
export function auditDesign(surface: Surface, options: DesignAuditOptions = {}): DesignFinding[] {
  const preset = options.preset ?? "full";
  const families = new Set<DesignFamily>(options.families ?? ALL_FAMILIES);
  const disabled = new Set<DesignRule>(options.disable ?? []);
  const findings: DesignFinding[] = [];
  const push = (finding: DesignFinding) => {
    if (preset === "core" && !CORE_DESIGN_RULES.has(finding.rule)) return;
    if (families.has(finding.family) && !disabled.has(finding.rule)) findings.push(finding);
  };

  surface.draw();
  const shapes = withoutBackdrops(surface.shapes());
  const targets = surface.targets();
  const { width: viewW, height: viewH } = surface.size;
  const rootBg = surface.look.color.background;
  const boxes = shapes.filter((s): s is Box => isBox(s) && (s.alpha ?? 1) >= 0.95);
  const texts = shapes.filter((s): s is TextLine => "text" in s && Boolean(s.text.trim()));

  // ---- 1. HIERARCHY & RESTRAINT ----
  if (families.has("hierarchy")) {
    const primaryButtons: Element[] = [];
    const headings: { el: Element; text: string; size: string }[] = [];
    const nestedSurfaces: Element[] = [];
    const openModalRoots: Element[] = [];

    const walk = (list: readonly Element[], borderedSurfaceDepth: number, inModal: boolean) => {
      for (const el of list) {
        if (el.type === "Overlay") {
          if (el.props?.open === false) continue;
          if ((el.props?.kind ?? "modal") === "modal") {
            openModalRoots.push(el);
            continue;
          }
        }
        const isBorderedSurface =
          el.type === "Surface" &&
          el.props?.border !== "none" &&
          el.props?.width !== "sidebar" &&
          el.props?.radius !== "full" && // badges/pills are not cards
          el.props?.padding !== "xs";

        if (isBorderedSurface && borderedSurfaceDepth >= 1) nestedSurfaces.push(el);

        if (
          el.type === "Press" &&
          !el.props?.disabled &&
          el.props?.color === "accent" &&
          el.props?.variant !== "ghost" &&
          el.props?.variant !== "outline" &&
          !el.props?.selected
        ) {
          primaryButtons.push(el);
        }

        if (el.type === "Text" && el.props?.role === "heading") {
          headings.push({ el, text: textOf(el).trim(), size: String(el.props?.size ?? "md") });
        }

        walk(childrenOf(el), isBorderedSurface ? borderedSurfaceDepth + 1 : borderedSurfaceDepth, inModal);
      }
    };
    walk(surface.elements, 0, false);

    if (primaryButtons.length > 1) {
      const labels = primaryButtons.slice(0, 4).map((b) => `"${b.props?.label ?? "Button"}"`).join(", ");
      push({
        rule: "multiple-primary-actions",
        family: "hierarchy",
        severity: "warning",
        label: String(primaryButtons[0]!.props?.label ?? ""),
        detail: `${primaryButtons.length} primary color="accent" buttons compete on one screen (${labels})`,
        fix: `Keep color="accent" on the single primary action; change secondary buttons to variant="outline" or omit color`,
        rect: surface.placeOf(primaryButtons[1]!),
      });
    }

    for (const nested of nestedSurfaces.slice(0, 3)) {
      push({
        rule: "nested-bordered-surface",
        family: "hierarchy",
        severity: "warning",
        label: String(nested.props?.label ?? "Surface"),
        detail: `Bordered Surface "${nested.props?.label ?? "Surface"}" is nested directly inside another bordered Surface (card-in-card soup)`,
        fix: `Replace the inner Surface with a Stack (using gap or divided) or set border="none" color="surfaceLow" on the inner container`,
        rect: surface.placeOf(nested),
      });
    }

    if (texts.length >= 6 && headings.length === 0) {
      push({
        rule: "heading-hierarchy",
        family: "hierarchy",
        severity: "warning",
        detail: `Screen renders ${texts.length} text lines with no role="heading" landmark`,
        fix: `Add role="heading" size="lg" (or size="xl") to the primary screen title Text`,
      });
    } else {
      const largeHeadings = headings.filter((h) => h.size === "xl");
      if (largeHeadings.length > 1) {
        push({
          rule: "heading-hierarchy",
          family: "hierarchy",
          severity: "warning",
          label: largeHeadings[1]!.text,
          detail: `${largeHeadings.length} competing size="xl" headings weaken page focal point`,
          fix: `Reserve size="xl" for the single main page title and demote secondary headings to size="lg" or size="md"`,
          rect: surface.placeOf(largeHeadings[1]!.el),
        });
      }
      // Duplicate identical heading text
      const seenHeadings = new Set<string>();
      for (const h of headings) {
        const key = h.text.toLowerCase();
        if (key && seenHeadings.has(key)) {
          push({
            rule: "heading-hierarchy",
            family: "hierarchy",
            severity: "warning",
            label: h.text,
            detail: `Heading "${h.text}" is repeated verbatim on the same screen`,
            fix: `Remove the duplicate heading or give each section a distinct title`,
            rect: surface.placeOf(h.el),
          });
          break;
        }
        seenHeadings.add(key);
      }
    }

    // 60-30-10 chromatic restraint: saturated solid accent area <= 15% of viewport
    if (Number.isFinite(viewW) && Number.isFinite(viewH) && viewW > 0 && viewH > 0) {
      const accentHex = surface.look.color.accent;
      let accentArea = 0;
      for (const b of boxes) {
        if (b.color === accentHex) accentArea += b.width * b.height;
      }
      const ratio = accentArea / (viewW * viewH);
      if (ratio > 0.15) {
        push({
          rule: "accent-area-overuse",
          family: "hierarchy",
          severity: "warning",
          detail: `Solid accent fills cover ${(ratio * 100).toFixed(0)}% of the viewport (60-30-10 restraint targets <= 15%)`,
          fix: `Use neutral surface / surfaceLow / surfaceHigh containers and reserve solid accent fills for the primary CTA and small highlights`,
        });
      }
    }
  }

  // ---- 2. COLOR & VISION SCIENCE (APCA, HALATION, SC 1.4.11, MACHADO CVD) ----
  if (families.has("color")) {
    const disabledRects: Area[] = targets.filter((t) => Boolean(t.element.props?.disabled));
    const placeholderRects: Area[] = targets.filter(
      (t) => (t.element.type === "Input" || t.element.type === "TextArea") && !String(t.element.props?.value ?? ""),
    );
    let apcaCount = 0;
    let halationCount = 0;

    for (const t of texts) {
      const trimmed = t.text.trim();
      const tw = t.width ?? 0;
      const th = t.height ?? t.size;
      const cx = t.x + tw / 2;
      const cy = t.y + th / 2;
      if (disabledRects.some((r) => pointInArea(cx, cy, r))) continue;
      const bg = enclosingBg(cx, cy, boxes, rootBg);
      const lc = calcAPCA(t.color, bg);
      const absLc = Math.abs(lc);
      const isPlaceholder = placeholderRects.some((r) => pointInArea(cx, cy, r));
      const isSpot = isPlaceholder || (t.size <= 13 && trimmed.length <= 12);
      const role = isSpot ? "spot" : trimmed.length >= 50 ? "body" : "ui";
      const minLc = minApcaLc(t.size, Boolean(t.bold), role);

      if (absLc < minLc - 1 && apcaCount < 5) {
        apcaCount++;
        push({
          rule: "apca-contrast",
          family: "color",
          severity: absLc < minLc - 15 ? "error" : "warning",
          label: trimmed.slice(0, 40),
          detail: `Text "${trimmed.slice(0, 40)}" (${t.size}px${t.bold ? " bold" : ""}) has APCA |Lc|=${absLc.toFixed(0)} (needs >= ${minLc})`,
          fix: `Use color="text" for primary copy or adjust color token lightness so |Lc| >= ${minLc} (avoid bolding entire paragraphs)`,
          rect: { x: t.x, y: t.y, width: tw, height: th },
        });
      } else if (lc <= -APCA_HALATION_LC && t.size <= 18 && trimmed.length >= 24 && halationCount < 2) {
        halationCount++;
        push({
          rule: "dark-halation",
          family: "color",
          severity: "warning",
          label: trimmed.slice(0, 40),
          detail: `Light-on-dark body text "${trimmed.slice(0, 40)}" hits APCA Lc=${lc.toFixed(0)} (|Lc| >= ${APCA_HALATION_LC} causes halation blur for astigmatic readers)`,
          fix: `Soften dark-mode text toward off-white (e.g. 0xf2f2ee) or lift dark background slightly (e.g. 0x121211) so |Lc| stays in 80..98`,
          rect: { x: t.x, y: t.y, width: tw, height: th },
        });
      }
    }

    // WCAG 2.1 SC 1.4.11 non-text UI contrast (>= 3:1 for interactive input/button borders or solid fills against surrounding surface)
    let nonTextCount = 0;
    for (const t of targets) {
      if (t.element.props?.disabled || (t.element.type !== "Input" && t.element.type !== "TextArea")) continue;
      const box = boxes.find(
        (b) => Math.abs(b.x - t.x) <= 1.5 && Math.abs(b.y - t.y) <= 1.5 && Math.abs(b.width - t.width) <= 2 && b.border !== undefined,
      );
      if (!box || box.border === undefined) continue;
      const outsideBg = enclosingBg(Math.max(0, box.x - 2), Math.max(0, box.y - 2), boxes.filter((b) => b !== box), rootBg);
      const borderContrast = Math.max(contrast(box.border, outsideBg), contrast(box.color, outsideBg));
      // Flag truly invisible input boundaries (< 1.2:1) without false-firing on subtle M3 hairline borders.
      if (borderContrast < 1.2 && nonTextCount < 3) {
        nonTextCount++;
        push({
          rule: "non-text-contrast",
          family: "color",
          severity: "warning",
          label: String(t.element.props?.label ?? t.element.type),
          detail: `Input "${t.element.props?.label ?? "Input"}" boundary contrast against surrounding surface is ${borderContrast.toFixed(2)}:1 (barely distinguishable)`,
          fix: `Increase design.color.border / borderStrong contrast against surface so input boundaries remain clearly perceivable`,
          rect: { x: box.x, y: box.y, width: box.width, height: box.height },
        });
      }
    }

    // Machado (2009) CVD separability across semantic status signals when customized in `design.color`.
    const customColors = surface.look.design.color;
    const STATUS_SIGNALS = new Set<string>(signalNames.filter((s) => s !== "accent"));
    const usedSignals = new Set<string>();
    const collectSignals = (list: readonly Element[]) => {
      for (const el of list) {
        if (el.type === "Overlay" && el.props?.open === false) continue;
        const c = el.props?.color;
        if (typeof c === "string" && STATUS_SIGNALS.has(c)) usedSignals.add(c);
        collectSignals(childrenOf(el));
      }
    };
    collectSignals(surface.elements);
    const hasCustomSignal = Boolean(customColors && [...usedSignals].some((s) => s in customColors));
    if (usedSignals.size >= 2 && hasCustomSignal) {
      const sigEntries = [...usedSignals].map((s): [string, number] => [s, surface.look.color[s as keyof typeof surface.look.color]]);
      for (const col of findCvdCollisions(sigEntries, 0.055).slice(0, 3)) {
        push({
          rule: "cvd-signal-collision",
          family: "color",
          severity: "warning",
          label: `${col.pair[0]}/${col.pair[1]}`,
          detail: `Custom semantic colors "${col.pair[0]}" and "${col.pair[1]}" collapse under ${col.kind} (OKLab ΔE=${col.deltaE.toFixed(3)})`,
          fix: `Separate lightness or blue-channel chroma of design.color.${col.pair[0]} and ${col.pair[1]}, and pair status colors with distinct icons/glyphs`,
        });
      }
    }
  }

  // ---- 3. TYPOGRAPHY (CPL MEASURE, SCALE BLOAT, WIDOWS, ELASTIC SC 1.4.12) ----
  if (families.has("typography")) {
    const distinctSizes = new Set<number>();
    let subFloorCount = 0;
    for (const t of texts) {
      distinctSizes.add(t.size);
      if (t.size < 12 && subFloorCount < 2) {
        subFloorCount++;
        push({
          rule: "type-scale-bloat",
          family: "typography",
          severity: "warning",
          label: t.text.slice(0, 30),
          detail: `Text "${t.text.slice(0, 30)}" renders at ${t.size}px (below 12px legibility floor)`,
          fix: `Use size="xs" (>= 12px) for captions/badges and size="sm" or size="md" (>= 13px) for body copy`,
          rect: { x: t.x, y: t.y, width: t.width ?? 0, height: t.height ?? t.size },
        });
      }
    }
    if (distinctSizes.size > 5) {
      push({
        rule: "type-scale-bloat",
        family: "typography",
        severity: "warning",
        detail: `${distinctSizes.size} distinct font sizes (${[...distinctSizes].sort((a, b) => a - b).join(", ")}px) fragment typographic hierarchy`,
        fix: `Consolidate to <= 5 semantic text sizes (xs, sm, md, lg, xl) and differentiate with weight="medium"/"bold" or color="muted"`,
      });
    }

    // Walk Text elements to inspect wrapped lines for CPL measure (45..90) and widow trailing words
    let measureCount = 0;
    let widowCount = 0;
    const walkText = (list: readonly Element[]) => {
      for (const el of list) {
        if (el.type === "Overlay" && el.props?.open === false) continue;
        if (el.type === "Text" && !el.props?.mono && !el.props?.truncate) {
          const full = textOf(el).trim();
          const area = surface.placeOf(el);
          if (full.length >= 100 && area.width > 0) {
            const lines = texts.filter(
              (t) => t.x >= area.x - 2 && t.y >= area.y - 2 && t.x + (t.width ?? 0) <= area.x + area.width + 4 && t.y + (t.height ?? t.size) <= area.y + area.height + 4,
            );
            if (lines.length >= 2) {
              const avgCpl = lines.slice(0, -1).reduce((sum, l) => sum + l.text.length, 0) / (lines.length - 1);
              if (avgCpl > 92 && measureCount < 3) {
                measureCount++;
                push({
                  rule: "prose-measure",
                  family: "typography",
                  severity: "warning",
                  label: full.slice(0, 40),
                  detail: `Multi-line prose averages ~${Math.round(avgCpl)} characters/line (comfortable reading measure is 45–90 CPL)`,
                  fix: `Add prose on <Text prose> or set maxWidth={620} on the enclosing <Stack> to cap line length`,
                  rect: area,
                });
              }
              const lastLine = lines.at(-1)!.text.trim();
              const prevLine = lines.at(-2)!.text.trim();
              if (
                lines.length >= 2 &&
                !lastLine.includes(" ") &&
                lastLine.length <= 10 &&
                prevLine.length >= 30 &&
                widowCount < 2
              ) {
                widowCount++;
                push({
                  rule: "widow-word",
                  family: "typography",
                  severity: "warning",
                  label: lastLine,
                  detail: `Orphan/widow word "${lastLine}" sits alone on the last wrapped line of "${full.slice(0, 40)}..."`,
                  fix: `Tighten copy slightly or adjust container maxWidth so the last line carries >= 2 words`,
                  rect: area,
                });
              }
            }
          }
        }
        walkText(childrenOf(el));
      }
    };
    walkText(surface.elements);

    // WCAG 2.1 SC 1.4.12 elastic typography stress check: re-layout at 1.25x text sizes & 1.5x line-height
    const runElastic = options.checkElasticText ?? (preset === "full");
    if (runElastic && Number.isFinite(viewW) && viewW > 0) {
      const baseDesign = surface.look.design;
      const baseText = surface.look.textSize;
      const stressedDesign = {
        ...baseDesign,
        text: {
          xs: Math.round(baseText.xs * 1.25),
          sm: Math.round(baseText.sm * 1.25),
          md: Math.round(baseText.md * 1.25),
          lg: Math.round(baseText.lg * 1.25),
          xl: Math.round(baseText.xl * 1.25),
        },
        controls: {
          ...baseDesign.controls,
          lineHeight: {
            text: Math.max(1.5, surface.look.controls.lineHeight.text),
            heading: Math.max(1.3, surface.look.controls.lineHeight.heading),
          },
        },
      };
      const baseOverflows = new Set(
        texts.filter((t) => (t.x + (t.width ?? 0)) > viewW + 2).map((t) => t.text),
      );
      let stressedShapes: Shape[] = [];
      const probe = new Surface({
        metrics: (surface as any).options.metrics,
        width: viewW,
        height: viewH,
        design: stressedDesign,
        isDark: surface.look.isDark,
        render: () => surface.elements,
        draw: (drawn) => void (stressedShapes = drawn),
        copy() {},
      });
      try {
        probe.draw();
        const newOverflow = withoutBackdrops(stressedShapes).find(
          (s): s is TextLine =>
            "text" in s &&
            Boolean(s.text.trim()) &&
            !baseOverflows.has(s.text) &&
            s.x + (s.width ?? 0) > viewW + 4,
        );
        if (newOverflow) {
          push({
            rule: "elastic-text-overflow",
            family: "typography",
            severity: "warning",
            label: newOverflow.text.slice(0, 40),
            detail: `Under WCAG SC 1.4.12 elastic spacing (1.25× text / 1.5× line-height), "${newOverflow.text.slice(0, 40)}" overflows viewport width ${viewW}`,
            fix: `Allow rows to wrap or give sibling panes width="fill" instead of fixed widths so enlarged text reflows without clipping`,
            rect: { x: newOverflow.x, y: newOverflow.y, width: newOverflow.width ?? 0, height: newOverflow.height ?? newOverflow.size },
          });
        }
      } finally {
        probe.close();
      }
    }
  }

  // ---- 4. SPATIAL LAYOUT & GESTALT GEOMETRY ----
  if (families.has("geometry")) {
    const alignRects: Area[] = [
      ...boxes
        .filter((b) => b.width >= 48 && b.height >= 20 && b.width < viewW * 0.92)
        .map((b) => ({ x: b.x, y: b.y, width: b.width, height: b.height })),
      ...targets
        .filter((t) => t.width >= 48 && t.height >= 20)
        .map((t) => ({ x: t.x, y: t.y, width: t.width, height: t.height })),
    ];
    const align = analyzeAlignment(alignRects);
    for (const nm of align.nearMisses.slice(0, 3)) {
      push({
        rule: "near-miss-alignment",
        family: "geometry",
        severity: "warning",
        detail: `Left edges at x=${nm.xA}px (${nm.countA} items) and x=${nm.xB}px (${nm.countB} items) are ${nm.deltaPx}px off-grid`,
        fix: `Align sibling containers to a shared padding/gap token (e.g. padding="md" or width="fill") to remove the ${nm.deltaPx}px jitter`,
        rect: nm.area,
      });
    }
    if (align.axisCount >= 16 && align.entropyBits > 4.0) {
      push({
        rule: "alignment-entropy",
        family: "geometry",
        severity: "warning",
        detail: `High horizontal alignment fragmentation (${align.axisCount} distinct left edges, entropy ${align.entropyBits.toFixed(2)} bits)`,
        fix: `Consolidate elements onto a cleaner column grid using Grid, DataTable, or consistent Stack padding/indent tokens`,
      });
    }

    for (const g of analyzeGestaltProximity(surface.elements, (el) => surface.placeOf(el)).slice(0, 3)) {
      push({
        rule: "gestalt-proximity-ratio",
        family: "geometry",
        severity: "warning",
        label: g.label,
        detail: `Container "${g.label}" has outer group gap (${g.outerGapPx}px) too close to inner field gap (${g.innerGapPx}px, ratio ${g.ratio.toFixed(2)} < 1.25)`,
        fix: `Increase outer Stack gap (e.g. gap="md" or gap="lg") or tighten inner Stack gap="xs" so related items group visibly`,
        rect: g.area,
      });
    }

    for (const cr of analyzeConcentricRadii(boxes).slice(0, 3)) {
      push({
        rule: "concentric-radius-mismatch",
        family: "geometry",
        severity: "warning",
        detail: `Nested box radius (${cr.innerRadius}px) looks pinched inside outer radius (${cr.outerRadius}px) at ${cr.insetPx}px inset (concentric target <= ${cr.expectedMaxRadius}px)`,
        fix: `Use a smaller inner radius token (e.g. radius="sm" or omit radius to inherit concentric clamping) or increase outer padding`,
        rect: cr.area,
      });
    }

    if (texts.length >= 3 && targets.length >= 2 && Number.isFinite(viewW) && Number.isFinite(viewH)) {
      const empty = largestEmptyRect(shapes, viewW, viewH);
      if (empty && empty.fraction > 0.48) {
        push({
          rule: "dead-space-void",
          family: "geometry",
          severity: "warning",
          detail: `An unoccupied void covers ${(empty.fraction * 100).toFixed(0)}% of the viewport (${empty.area.width}×${empty.area.height}px)`,
          fix: `Let the main pane fill remaining space (width="fill" / height="fill") or distribute content across balanced columns`,
          rect: empty.area,
        });
      }
    }

    for (const sp of analyzeTargetSpacing(targets, 24).slice(0, 3)) {
      push({
        rule: "target-spacing-circle",
        family: "geometry",
        severity: "warning",
        label: sp.label,
        detail: `Compact target "${sp.label}" is only ${sp.distancePx}px center-to-center from "${sp.otherLabel}" (fails WCAG 2.2 SC 2.5.8 24px spacing circle)`,
        fix: `Add gap="sm" between compact controls or remove compact so each target reaches >= 24×24 pt`,
        rect: sp.area,
      });
    }
  }

  // ---- 5. UX & MICROCOPY ----
  if (families.has("microcopy")) {
    let microCount = 0;
    let placeholderCount = 0;
    const walkCopy = (list: readonly Element[]) => {
      for (const el of list) {
        if (el.type === "Overlay" && el.props?.open === false) continue;
        if (el.type === "Press" && !el.props?.disabled && microCount < 4) {
          const label = String(el.props?.label ?? "").trim();
          const low = label.toLowerCase();
          if (VAGUE_CTAS.has(low)) {
            microCount++;
            push({
              rule: "vague-or-jargon-label",
              family: "microcopy",
              severity: "warning",
              label,
              detail: `Generic button label "${label}" doesn't explain what the user gets`,
              fix: `Replace "${label}" with a specific verb + object (e.g. "Save Changes", "Create Workspace", "Send Reply")`,
              rect: surface.placeOf(el),
            });
          } else if (IDENT_LEAK_RE.test(label)) {
            microCount++;
            push({
              rule: "vague-or-jargon-label",
              family: "microcopy",
              severity: "warning",
              label,
              detail: `Visible control label "${label}" looks like a code identifier`,
              fix: `Replace "${label}" with plain human words`,
              rect: surface.placeOf(el),
            });
          }
        }
        if (el.type === "Canvas" && Array.isArray(el.props?.shapes) && el.props.shapes.length === 0 && placeholderCount < 2) {
          placeholderCount++;
          push({
            rule: "placeholder-or-spacer-hack",
            family: "microcopy",
            severity: "warning",
            label: String(el.props?.label ?? "Canvas"),
            detail: `Empty Canvas (${el.props?.width ?? 0}×${el.props?.height ?? 0}px) is used as a blank spacer`,
            fix: `Replace the empty Canvas with Stack gap, padding, or start/end slots`,
            rect: surface.placeOf(el),
          });
        }
        if (el.type === "Text" && !el.props?.mono && placeholderCount < 3) {
          const txt = textOf(el).trim();
          if (PLACEHOLDER_RE.test(txt)) {
            placeholderCount++;
            push({
              rule: "placeholder-or-spacer-hack",
              family: "microcopy",
              severity: "warning",
              label: txt.slice(0, 40),
              detail: `Placeholder text "${txt.slice(0, 40)}" was left in the UI`,
              fix: `Replace placeholder copy with realistic domain content`,
              rect: surface.placeOf(el),
            });
          }
        }
        walkCopy(childrenOf(el));
      }
    };
    walkCopy(surface.elements);
  }

  return findings;
}

/** Formats experimental design-audit findings with admissible-alternative fixes. */
export function formatDesignAudit(findings: readonly DesignFinding[]): string {
  if (findings.length === 0) return "design audit: ok (0 findings)";
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.length - errors;
  const lines = [`design audit: ${errors} error(s), ${warnings} warning(s)`];
  for (const f of findings) {
    lines.push(`  [${f.severity.toUpperCase()} ${f.family}/${f.rule}] ${f.detail}`);
    lines.push(`    fix: ${f.fix}`);
  }
  return lines.join("\n");
}
