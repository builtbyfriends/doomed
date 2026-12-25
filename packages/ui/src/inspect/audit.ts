// Headless rendered-frame, accessibility, hover/focus layout-invariance, and motion-stability auditor.
// Works cross-platform on Doomed's pure Layout/Target/Shape/A11yNode trees with zero OS window dependencies.
import type { DoomedConfig } from "@doomed/protocol/config";
import { estimatedMetrics, type TextMetrics } from "@doomed/window/text";
import { isBox, type Area, type Box, type Shape, type TextLine } from "@doomed/window";
import { withoutBackdrops } from "@doomed/window/clip";
import { FRAME_MS, type Engine } from "../engine";
import type { Element } from "../feature";
import type { Target } from "../layout";
import { captureMotionTrace } from "../motion/inspect";
import { isPart } from "../parts";
import { Surface } from "../surface";
import { contrast, READABLE } from "@doomed/protocol/tokens";
import { raggedColumns } from "./columns";
import { emptySpacers } from "./spacers";

/** The color of a box at a place, for one with a gradient from edge to edge. */
function colorAt(box: Box, x: number, y: number): number {
  const { color, gradient } = box;
  if (!gradient || gradient.toAlpha !== undefined) return color;
  const [dx, dy] = [x - box.x - box.width / 2, y - box.y - box.height / 2];
  const turn = ((gradient.angle ?? 180) * Math.PI) / 180;
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  const along = gradient.radial
    ? Math.hypot(dx, dy) / (Math.max(box.width, box.height) / 2)
    : 0.5 + (dx * sin - dy * cos) / (box.width * Math.abs(sin) + box.height * Math.abs(cos));
  const part = Math.min(1, Math.max(0, along));
  return [16, 8, 0].reduce((rgb, shift) => {
    const [from, to] = [(color >> shift) & 255, (gradient.to >> shift) & 255];
    return rgb | (Math.round(from + (to - from) * part) << shift);
  }, 0);
}

export type AuditRule =
  | "non-finite-shape"
  | "zero-size-target"
  | "tiny-target"
  | "target-overlap"
  | "clip-overflow"
  | "overlay-viewport-overflow"
  | "missing-label"
  | "ambiguous-label"
  | "low-contrast"
  | "ragged-columns"
  | "empty-spacer"
  | "hover-layout-shift"
  | "focus-layout-shift"
  | "motion-pixel-jitter"
  | "motion-jump"
  | "motion-never-settles"
  | "motion-idle-redraw"
  | "motion-overload"
  | "motion-chaos"
  | "motion-crossing"
  | "motion-excessive-overshoot"
  | "motion-sluggish-utility"
  | "motion-interruption-kink"
  | "motion-reduced-motion-violation"
  | "aria-duplicate-id"
  | "aria-missing-controls"
  | "aria-invalid-range"
  | "aria-orphaned-role";

export type AuditSeverity = "error" | "warning";

export interface AuditFinding {
  rule: AuditRule;
  severity: AuditSeverity;
  label?: string;
  detail: string;
  rect?: Area;
  otherRect?: Area;
}

export interface AuditOptions {
  /** Minimum interactive target edge in pt (WCAG 2.2 AA 2.5.8 default: 24 pt). */
  minTargetPt?: number;
  /** Maximum overlap area in px² tolerated between two interactive targets (default: 1). */
  overlapTolerancePx2?: number;
  /** Check rendered text contrast against the enclosing opaque Box / background (default: true). */
  checkContrast?: boolean;
  /** Check hover and focus layout invariance across interactive controls (default: true). */
  checkLayoutShift?: boolean;
  /** Maximum enabled controls probed for hover/focus layout shift (default: 16). */
  maxShiftProbes?: number;
  /** Layout shift tolerance in px (default: 0.5). */
  shiftTolerancePx?: number;
  /** Rule names to skip. */
  disable?: AuditRule[];
}

export interface MotionAuditOptions {
  /** Step size in ms (default: 16 ms / 60 Hz). */
  dtMs?: number;
  /** Maximum simulation window in ms before flagging `motion-never-settles` (default: 2000 ms). */
  maxMs?: number;
  /** Stationary element drift tolerance in px (default: 0.5 px). */
  jitterTolerancePx?: number;
  /** Single-frame teleport threshold in px after the trigger frame (default: 80 px). */
  jumpThresholdPx?: number;
  /** Number of extra post-settle idle frames to verify zero redundant redraws (default: 3). */
  idleFrames?: number;
  /** Optional per-step callback (e.g. stepping engine `"frame"` timers on the virtual clock). */
  onStep?: (elapsedMs: number) => void;
  /** Optional mid-flight interruption trigger to verify C¹ velocity continuity on retargeting. */
  interrupt?: { atMs: number; trigger: () => void };
  /** Check WCAG 2.3.3 reduced-motion compliance when `surface.isReducedMotion` is active. */
  checkReducedMotion?: boolean;
  /** `"repeat"` enforces brisk responsiveness (<=250ms) for high-frequency utility triggers like search/filters. */
  interactionFrequency?: "focal" | "repeat";
  /** Maximum tolerated spring overshoot ratio before flagging `motion-excessive-overshoot` (default: 0.25). */
  maxOvershootRatio?: number;
  /** Maximum tolerated settle time in ms for `"repeat"` utility interactions (default: 250 ms). */
  maxUtilitySettleMs?: number;
}

const INTERACTIVE = /* @__PURE__ */ new Set(["Press", "Input", "Choice", "Canvas"]);

const rectStr = (r: Area): string => `(${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}×${Math.round(r.height)})`;

function overlapArea(a: Area, b: Area): number {
  const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return x > 1 && y > 1 ? x * y : 0;
}

function pointInArea(x: number, y: number, a: Area): boolean {
  return x >= a.x && x <= a.x + a.width && y >= a.y && y <= a.y + a.height;
}

function targetName(t: Target): string {
  const base = String(t.element.props?.label ?? "").trim() || t.element.type;
  return t.option !== undefined ? `${base}[${t.option}]` : base;
}

/** Collects interactive controls along with their closest enclosing labeled group. */
function collectControlsWithGroup(
  elements: Element[],
  group = "",
  out: { element: Element; group: string }[] = [],
): { element: Element; group: string }[] {
  for (const el of elements) {
    if (INTERACTIVE.has(el.type)) {
      if (el.type === "Canvas" && el.props?.plain && !el.props?.onStart && !el.props?.onMove) continue;
      out.push({ element: el, group });
      continue;
    }
    const children: Element[] | undefined = el.props?.children;
    if (children) {
      const nextGroup = (el.type === "Stack" || el.type === "Surface") && el.props.label ? String(el.props.label) : group;
      collectControlsWithGroup(children, nextGroup, out);
    }
  }
  return out;
}

/** Runs single-frame layout, accessibility, contrast, and hover/focus invariance checks on `surface`. */
export function auditFrame(surface: Surface, options: AuditOptions = {}): AuditFinding[] {
  const disabled = new Set(options.disable ?? []);
  const findings: AuditFinding[] = [];
  const push = (finding: AuditFinding) => {
    if (!disabled.has(finding.rule)) findings.push(finding);
  };

  surface.draw();
  const shapes = withoutBackdrops(surface.shapes());
  const targets = surface.targets();
  const { width: viewW } = surface.size;
  const bg = surface.look.color.background;

  // 1. Non-finite or negative shapes
  for (const s of shapes) {
    if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) {
      push({ rule: "non-finite-shape", severity: "error", detail: `Shape has non-finite position (${s.x}, ${s.y})` });
      continue;
    }
    const w = "width" in s ? s.width : 0;
    const h = "height" in s ? s.height : 0;
    if ((w !== undefined && (!Number.isFinite(w) || w < 0)) || (h !== undefined && (!Number.isFinite(h) || h < 0))) {
      push({ rule: "non-finite-shape", severity: "error", detail: `Shape at (${s.x}, ${s.y}) has invalid size ${w}×${h}` });
    }
  }

  // 2. Missing labels & duplicate ambiguous labels within the same group
  const controls = collectControlsWithGroup(surface.elements);
  const byScope = new Map<string, number>();
  for (const { element, group } of controls) {
    const raw = String(element.props?.label ?? "").trim();
    if (!raw) {
      push({
        rule: "missing-label",
        severity: "error",
        detail: `${element.type}${group ? ` in "${group}"` : ""} has an empty label`,
      });
      continue;
    }
    const scopeKey = `${group}\0${element.type}\0${raw}`;
    byScope.set(scopeKey, (byScope.get(scopeKey) ?? 0) + 1);
  }
  for (const [scopeKey, count] of byScope) {
    if (count < 2) continue;
    const [group, type, label] = scopeKey.split("\0") as [string, string, string];
    push({
      rule: "ambiguous-label",
      severity: "warning",
      label,
      detail: `${count} ${type} controls share label "${label}"${group ? ` in "${group}"` : ""}; give rows distinct labels or group wrappers`,
    });
  }

  // 3. Target geometry: zero-size, tiny targets, horizontal overflow, and overlaps
  const minTarget = options.minTargetPt ?? 24;
  const overlapTol = options.overlapTolerancePx2 ?? 1;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]!;
    // The pointer goes through the parts of a drawing.
    if (isPart(t.element)) continue;
    const name = targetName(t);
    const rect: Area = { x: t.x, y: t.y, width: t.width, height: t.height };
    if (t.width <= 0 || t.height <= 0) {
      push({
        rule: "zero-size-target",
        severity: "error",
        label: name,
        detail: `Interactive ${t.element.type} "${name}" has zero size ${rectStr(rect)}`,
        rect,
      });
    } else if (!t.scrollClipped && !t.element.props?.disabled && (t.width < minTarget || t.height < minTarget)) {
      push({
        rule: "tiny-target",
        severity: "warning",
        label: name,
        detail: `Interactive ${t.element.type} "${name}" is ${Math.round(t.width)}×${Math.round(t.height)} pt (WCAG AA recommends >= ${minTarget}×${minTarget} pt)`,
        rect,
      });
    }
    if (t.x < -1 || t.y < -1 || (Number.isFinite(viewW) && t.x + t.width > viewW + 1.5)) {
      push({
        rule: "clip-overflow",
        severity: "warning",
        label: name,
        detail: `Control "${name}" ${rectStr(rect)} overflows viewport width ${viewW}`,
        rect,
      });
    }
    if (t.element.type === "Canvas" && Number(t.element.props?.width) > t.width + 1) {
      push({
        rule: "clip-overflow",
        severity: "warning",
        label: name,
        detail: `Canvas "${name}" requests ${t.element.props.width} px width but only has ${Math.round(t.width)} px, so it's drawn smaller`,
        rect,
      });
    }
    for (let j = i + 1; j < targets.length; j++) {
      const other = targets[j]!;
      // Interactive wrapper containers (e.g. Tooltip hover Stack / ContextMenu Stack) intentionally enclose their child controls.
      // Targets on different overlay z-layers legitimately float above base-page controls.
      const isContainer = (el: Element) => el.type === "Stack" || el.type === "Surface" || el.type === "Scroll" || el.type === "Grid";
      if ((t.layer ?? 0) !== (other.layer ?? 0) || isContainer(t.element) || isContainer(other.element) || isPart(other.element)) continue;
      const area = overlapArea(rect, other);
      if (area > overlapTol) {
        const otherRect: Area = { x: other.x, y: other.y, width: other.width, height: other.height };
        push({
          rule: "target-overlap",
          severity: "error",
          label: name,
          detail: `Interactive targets "${name}" ${rectStr(rect)} and "${targetName(other)}" ${rectStr(otherRect)} overlap by ${Math.round(area)} px²`,
          rect,
          otherRect,
        });
      }
    }
  }

  // 3b. Open overlay viewport overflow (overlays are viewport-anchored and cannot scroll with the root page)
  const { height: viewH } = surface.size;
  for (const { overlay, kind, area } of surface.overlays()) {
    const name = String(overlay.props?.label ?? overlay.props?.id ?? kind);
    const overRight = Number.isFinite(viewW) && area.x + area.width > viewW + 1.5;
    const overBottom = Number.isFinite(viewH) && area.y + area.height > viewH + 1.5;
    if (area.x < -1 || area.y < -1 || overRight || overBottom) {
      push({
        rule: "overlay-viewport-overflow",
        severity: "error",
        label: name,
        detail: `${kind} overlay "${name}" ${rectStr(area)} overflows viewport ${Math.round(viewW)}×${Math.round(viewH)}`,
        rect: area,
      });
    }
  }

  // 4. Text overflow & rendered contrast against enclosing opaque boxes painted BEFORE the text
  const inputRects: Area[] = targets.filter((t) => t.element.type === "Input");
  const disabledRects: Area[] = targets.filter((t) => Boolean(t.element.props?.disabled));
  const seenBoxes: Box[] = [];
  const checkContrast = options.checkContrast ?? true;

  for (const s of shapes) {
    if (isBox(s) && (s.alpha ?? 1) >= 0.95) seenBoxes.push(s);
    if (!("text" in s) || !s.text.trim()) continue;
    const t = s as TextLine;
    const tw = t.width ?? 0;
    const th = t.height ?? t.size;
    const cx = t.x + tw / 2;
    const cy = t.y + th / 2;
    const inInput = inputRects.some((r) => pointInArea(cx, cy, r));

    if (!inInput && Number.isFinite(viewW) && (t.x < -1 || t.x + tw > viewW + 2)) {
      push({
        rule: "clip-overflow",
        severity: "warning",
        label: t.text.slice(0, 40),
        detail: `Text "${t.text.slice(0, 40)}" extends past viewport width ${viewW} (right=${Math.round(t.x + tw)})`,
        rect: { x: t.x, y: t.y, width: tw, height: th },
      });
    } else if (!inInput && t.clip && tw > t.clip.width + 2) {
      push({
        rule: "clip-overflow",
        severity: "warning",
        label: t.text.slice(0, 40),
        detail: `Text "${t.text.slice(0, 40)}" (${Math.round(tw)} px) is clipped by container (${Math.round(t.clip.width)} px)`,
        rect: { x: t.x, y: t.y, width: tw, height: th },
      });
    }

    if (checkContrast && !disabledRects.some((r) => pointInArea(cx, cy, r))) {
      let effectiveBg = bg;
      for (const box of seenBoxes) {
        if (!pointInArea(cx, cy, box)) continue;
        // Of a gradient, the color behind the text that the text shows least on.
        const behind = [t.x, t.x + tw].flatMap((x) => [t.y, t.y + th].map((y) => colorAt(box, x, y)));
        effectiveBg = behind.reduce((worst, end) => (contrast(t.color, end) < contrast(t.color, worst) ? end : worst));
      }
      const ratio = contrast(t.color, effectiveBg);
      const isLarge = t.size >= 20 || (t.bold && t.size >= 18);
      const needed = Math.min(isLarge ? 3 : READABLE, surface.look.design.minContrast ?? READABLE);
      if (ratio < needed - 0.05) {
        push({
          rule: "low-contrast",
          severity: "error",
          label: t.text.slice(0, 40),
          detail: `Text "${t.text.slice(0, 40)}" contrast is ${ratio.toFixed(2)}:1 (needs >= ${needed}:1)`,
          rect: { x: t.x, y: t.y, width: tw, height: th },
        });
      }
    }
  }

  // 5. Rows of texts that don't line up
  for (const { text, column, spread, rows, isGrid, area } of raggedColumns(surface.elements, (element) => surface.placeOf(element))) {
    push({
      rule: "ragged-columns",
      severity: isGrid ? "error" : "warning",
      label: text,
      detail: `Column ${column} ("${text}") starts at places ${spread} px apart in ${rows} rows. Use DataTable, or give each cell a Stack with width="fill"`,
      rect: area,
    });
  }

  // 6. Empty drawings that hold others apart
  const spacers = emptySpacers(surface.elements);
  if (spacers) {
    push({
      rule: "empty-spacer",
      severity: "warning",
      detail: `${spacers.count} empty drawings only take up space (${spacers.sizes}). Use gap, padding, minHeight or end on what is around them`,
    });
  }

  // 7. WAI-ARIA pattern consistency (duplicate IDs, missing controls/activeDescendant, slider bounds, orphaned roles)
  const idCounts = new Map<string, number>();
  const collectIds = (list: Element[]) => {
    for (const el of list) {
      if (el.props?.id !== undefined && String(el.props.id).trim() !== "") {
        const id = String(el.props.id);
        idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
      }
      if (Array.isArray(el.props?.children)) collectIds(el.props.children);
    }
  };
  collectIds(surface.elements);
  for (const [id, count] of idCounts) {
    if (count > 1) {
      push({
        rule: "aria-duplicate-id",
        severity: "error",
        label: id,
        detail: `${count} elements share duplicate id "${id}"`,
      });
    }
  }

  const REQUIRED_PARENT_ROLE: Record<string, readonly string[]> = {
    tab: ["tablist"],
    option: ["listbox"],
    menuitem: ["menu", "menubar"],
    treeitem: ["tree"],
    gridcell: ["grid"],
    radio: ["radiogroup"],
  };
  const walkAria = (list: Element[], ancestorRoles: Set<string>) => {
    for (const el of list) {
      const a11y = el.props?.a11y;
      const label = String(el.props?.label ?? el.props?.id ?? el.type);
      if (a11y) {
        if (a11y.controls && (a11y.expanded === true || a11y.role === "tab") && !idCounts.has(String(a11y.controls))) {
          push({
            rule: "aria-missing-controls",
            severity: "error",
            label,
            detail: `Element "${label}" references aria-controls="${a11y.controls}", which is not mounted`,
          });
        }
        if (a11y.activeDescendant && a11y.expanded !== false && !idCounts.has(String(a11y.activeDescendant))) {
          push({
            rule: "aria-missing-controls",
            severity: "error",
            label,
            detail: `Element "${label}" references aria-activedescendant="${a11y.activeDescendant}", which is not mounted`,
          });
        }
        if (a11y.role === "slider" || a11y.role === "meter" || a11y.role === "progressbar" || a11y.role === "spinbutton") {
          const min = a11y.valueMin;
          const max = a11y.valueMax;
          const now = a11y.valueNow;
          if (
            typeof min !== "number" ||
            typeof max !== "number" ||
            typeof now !== "number" ||
            !Number.isFinite(min) ||
            !Number.isFinite(max) ||
            !Number.isFinite(now) ||
            min > max ||
            now < min ||
            now > max
          ) {
            push({
              rule: "aria-invalid-range",
              severity: "error",
              label,
              detail: `Range control "${label}" (${a11y.role}) has invalid range (valueNow=${now}, min=${min}, max=${max})`,
            });
          }
        }
        if (a11y.role && a11y.role in REQUIRED_PARENT_ROLE) {
          const needed = REQUIRED_PARENT_ROLE[a11y.role]!;
          if (!needed.some((r) => ancestorRoles.has(r))) {
            push({
              rule: "aria-orphaned-role",
              severity: "error",
              label,
              detail: `Element "${label}" with role="${a11y.role}" must be enclosed inside role="${needed.join('" or "')}"`,
            });
          }
        }
      }
      if (Array.isArray(el.props?.children) && el.props.children.length > 0) {
        const nextAncestors = a11y?.role ? new Set([...ancestorRoles, a11y.role]) : ancestorRoles;
        walkAria(el.props.children, nextAncestors);
      }
    }
  };
  walkAria(surface.elements, new Set());

  // 8. Hover & focus layout invariance (no layout jump when hovering/focusing controls)
  if ((options.checkLayoutShift ?? true) && targets.length > 0) {
    const tol = options.shiftTolerancePx ?? 0.5;
    const limit = options.maxShiftProbes ?? 16;
    const seenEl = new Set<Element>();
    const probes: Element[] = [];
    for (const t of targets) {
      if (t.element.props?.disabled || seenEl.has(t.element)) continue;
      seenEl.add(t.element);
      probes.push(t.element);
      if (probes.length >= limit) break;
    }

    // Without messages and other overlays, which the probes leave out too.
    const still = surface.inspectAttentionShift(undefined, "hover");
    const checkShift = (mode: "hover" | "focus", rule: "hover-layout-shift" | "focus-layout-shift", el: Element) => {
      const shifted = surface.inspectAttentionShift(el, mode);
      if (shifted.length !== still.length) {
        push({
          rule,
          severity: "error",
          label: String(el.props?.label ?? el.type),
          detail: `${mode} on "${el.props?.label ?? el.type}" changed target count (${still.length} → ${shifted.length})`,
        });
        return;
      }
      for (let i = 0; i < still.length; i++) {
        const a = still[i]!;
        const b = shifted[i]!;
        const delta = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.width - b.width), Math.abs(a.height - b.height));
        if (delta > tol) {
          push({
            rule,
            severity: "error",
            label: targetName(a),
            detail: `${mode} on "${el.props?.label ?? el.type}" shifted "${targetName(a)}" by ${delta.toFixed(1)} px`,
            rect: { x: a.x, y: a.y, width: a.width, height: a.height },
            otherRect: { x: b.x, y: b.y, width: b.width, height: b.height },
          });
          return;
        }
      }
    };

    for (const el of probes) {
      if (el.type === "Press") checkShift("hover", "hover-layout-shift", el);
      if (el.type !== "Canvas") checkShift("focus", "focus-layout-shift", el);
    }
  }

  return findings;
}

/**
 * Steps a `Surface` with `animate: true` across a transition on a virtual clock and audits both
 * mechanical stability (jitter, teleports, settling, idle redraws) and perceptual motion quality
 * (directional chaos, path crossings, viewport overload, overshoot, utility speed, interruption continuity, and WCAG 2.3.3 reduced motion).
 */
export function auditMotion(
  surface: Surface,
  trigger: () => void,
  options: MotionAuditOptions = {},
): AuditFinding[] {
  const dtMs = options.dtMs ?? FRAME_MS;
  const maxMs = options.maxMs ?? 2_000;
  const jitterTol = options.jitterTolerancePx ?? 0.5;
  const jumpThreshold = options.jumpThresholdPx ?? 80;
  const idleFrames = options.idleFrames ?? 3;
  const maxOvershoot = options.maxOvershootRatio ?? 0.25;
  const maxUtilitySettle = options.maxUtilitySettleMs ?? 300;
  const findings: AuditFinding[] = [];

  const trace = captureMotionTrace(surface, trigger, {
    dtMs,
    maxMs,
    idleFrames,
    onStep: options.onStep,
    interrupt: options.interrupt,
    checkReducedMotion: options.checkReducedMotion,
  });

  if (!trace.settled) {
    findings.push({
      rule: "motion-never-settles",
      severity: "error",
      detail: `Animation did not settle within ${maxMs} ms`,
    });
  } else if (trace.idleMutated) {
    findings.push({
      rule: "motion-idle-redraw",
      severity: "error",
      detail: `Surface continued mutating or redrawing during ${idleFrames} idle frames after settling`,
    });
  }

  for (const [key, tr] of trace.textTracks) {
    const netDelta = Math.max(Math.abs(tr.lastX - tr.startX), Math.abs(tr.lastY - tr.startY));
    const label = key.slice(0, key.lastIndexOf("#")).slice(0, 40);
    if (netDelta < 0.25 && tr.maxDrift >= jitterTol) {
      findings.push({
        rule: "motion-pixel-jitter",
        severity: "error",
        label,
        detail: `Stationary text "${label}" drifted by ${tr.maxDrift.toFixed(2)} px during sibling animation`,
      });
    }
    if (tr.maxStep > jumpThreshold) {
      findings.push({
        rule: "motion-jump",
        severity: "warning",
        label,
        detail: `Text "${label}" jumped ${tr.maxStep.toFixed(1)} px in a single ${dtMs} ms frame`,
      });
    }
  }

  const { movers, scene, reducedMotion, interruption } = trace.report;

  // 1. Multi-direction visual chaos (high directional entropy + competing Gestalt clusters)
  if (scene.directionalEntropy >= 1.2 && scene.commonFateClusters >= 4) {
    findings.push({
      rule: "motion-chaos",
      severity: "warning",
      detail: `${scene.commonFateClusters} simultaneous competing motion directions (entropy ${scene.directionalEntropy.toFixed(2)} bits) exceed coherent visual tracking limits`,
    });
  }

  // 2. Mid-flight path crossings between sibling movers
  if (scene.pathCrossings > 0) {
    const first = scene.crossingPoints[0]!;
    findings.push({
      rule: "motion-crossing",
      severity: "warning",
      label: first.a,
      detail: `${scene.pathCrossings} mid-flight trajectory crossing${scene.pathCrossings === 1 ? "" : "s"} detected (e.g. "${first.a}" × "${first.b}")`,
    });
  }

  // 3. Vestibular viewport overload (large surface moving far in a non-scroll transition)
  const giantMover = movers.find((m) => m.kind === "move" && m.areaRatio >= 0.22 && m.travelPx >= 85);
  if (giantMover || (scene.peakViewportMovingRatio >= 0.55 && movers.some((m) => m.kind === "move" && m.travelPx >= 85))) {
    findings.push({
      rule: "motion-overload",
      severity: "warning",
      ...(giantMover && { label: giantMover.id }),
      detail: giantMover
        ? `Large surface "${giantMover.id}" (${Math.round(giantMover.areaRatio * 100)}% of viewport) translated ${giantMover.travelPx} px`
        : `${Math.round(scene.peakViewportMovingRatio * 100)}% of viewport moved simultaneously across >85 px`,
    });
  }

  // 4. Excessive spring overshoot / jelly ringing
  for (const m of movers) {
    if (m.overshootRatio > maxOvershoot) {
      findings.push({
        rule: "motion-excessive-overshoot",
        severity: "warning",
        label: m.id,
        detail: `"${m.id}" overshot its target by ${Math.round(m.overshootRatio * 100)}% (limit ${Math.round(maxOvershoot * 100)}%, smoothness ${m.smoothness})`,
      });
    }
  }

  // 5. High-frequency utility responsiveness ("repeat" inputs should settle briskly)
  if (options.interactionFrequency === "repeat") {
    for (const m of movers) {
      if (m.preset === "gentle" || m.settleMs > maxUtilitySettle) {
        findings.push({
          rule: "motion-sluggish-utility",
          severity: "warning",
          label: m.id,
          detail: `High-frequency utility transition "${m.id}" (${m.preset}) took ${m.settleMs} ms to settle (budget <= ${maxUtilitySettle} ms)`,
        });
      }
    }
  }

  // 7. Mid-flight interruption C¹ continuity
  if (interruption?.hasKink) {
    findings.push({
      rule: "motion-interruption-kink",
      severity: "error",
      label: interruption.kinkIds[0],
      detail: `Mid-flight interruption at ${interruption.atMs} ms caused a discontinuous kink on ${interruption.kinkIds.join(", ")} (pos jump ${interruption.maxPositionJumpPx} px, vel jump ${interruption.maxVelocityJumpPxPerSec} px/s)`,
    });
  }

  // 7. WCAG 2.3.3 reduced-motion spatial compliance
  if ((options.checkReducedMotion || surface.isReducedMotion) && !reducedMotion.compliant) {
    findings.push({
      rule: "motion-reduced-motion-violation",
      severity: "error",
      detail: `Spatial translation of ${reducedMotion.maxMoverTravelPx} px occurred while reducedMotion was enabled (WCAG 2.3.3 expects opacity cross-fades only)`,
    });
  }

  return findings;
}

/** Convenience headless frame auditor for an `Engine` + `DoomedConfig`. */
export function auditEngine(
  engine: Engine,
  config: Pick<DoomedConfig, "window" | "design">,
  options: AuditOptions & { isDark?: boolean; metrics?: TextMetrics } = {},
): AuditFinding[] {
  const surface = new Surface({
    metrics: options.metrics ?? estimatedMetrics,
    width: config.window.width,
    height: config.window.height,
    design: config.design,
    isDark: options.isDark ?? false,
    render: () => engine.render(() => {}),
    draw() {},
    copy() {},
  });
  try {
    return auditFrame(surface, options);
  } finally {
    surface.close();
  }
}

export function formatAudit(findings: AuditFinding[]): string {
  if (findings.length === 0) return "audit: ok (0 issues)";
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.length - errors;
  const header = `audit: ${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}`;
  const lines = findings.map((f) => `  [${f.severity}:${f.rule}] ${f.detail}`);
  return [header, ...lines].join("\n");
}
