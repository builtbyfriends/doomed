// Headless rendered-frame, accessibility, hover/focus layout-invariance, and motion-stability auditor.
// Works cross-platform on Doomed's pure Layout/Target/Shape/A11yNode trees with zero OS window dependencies.
import type { DoomedConfig } from "..";
import { estimatedMetrics, type TextMetrics } from "../text";
import { isBox, type Area, type Box, type Shape, type TextLine } from "../window";
import { FRAME_MS, type Engine } from "./engine";
import type { Element } from "./feature";
import type { Target } from "./layout";
import { Surface } from "./surface";
import { contrast } from "./tokens";

export type AuditRule =
  | "non-finite-shape"
  | "zero-size-target"
  | "tiny-target"
  | "target-overlap"
  | "clip-overflow"
  | "missing-label"
  | "ambiguous-label"
  | "low-contrast"
  | "hover-layout-shift"
  | "focus-layout-shift"
  | "motion-pixel-jitter"
  | "motion-jump"
  | "motion-never-settles"
  | "motion-idle-redraw";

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
}

const INTERACTIVE = new Set(["Press", "Input", "Choice", "Canvas"]);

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
  const shapes = surface.shapes();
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
    } else if (!t.element.props?.disabled && (t.width < minTarget || t.height < minTarget)) {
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
        detail: `Canvas "${name}" requests ${t.element.props.width} px width but is clipped to ${Math.round(t.width)} px`,
        rect,
      });
    }
    for (let j = i + 1; j < targets.length; j++) {
      const other = targets[j]!;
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

  // 4. Text overflow & rendered contrast against enclosing opaque boxes
  const inputRects: Area[] = targets.filter((t) => t.element.type === "Input");
  const disabledRects: Area[] = targets.filter((t) => Boolean(t.element.props?.disabled));
  const boxes: Box[] = shapes.filter((s): s is Box => isBox(s) && (s.alpha ?? 1) >= 0.95);
  const checkContrast = options.checkContrast ?? true;

  for (const s of shapes) {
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
      for (const box of boxes) {
        if (pointInArea(cx, cy, box)) effectiveBg = box.color;
      }
      const ratio = contrast(t.color, effectiveBg);
      const isLarge = t.size >= 20 || (t.bold && t.size >= 18);
      const needed = isLarge ? 3.0 : 4.5;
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

  // 5. Hover & focus layout invariance (no layout jump when hovering/focusing controls)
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

    const checkShift = (mode: "hover" | "focus", rule: "hover-layout-shift" | "focus-layout-shift", el: Element) => {
      const shifted = surface.inspectAttentionShift(el, mode);
      if (shifted.length !== targets.length) {
        push({
          rule,
          severity: "error",
          label: String(el.props?.label ?? el.type),
          detail: `${mode} on "${el.props?.label ?? el.type}" changed target count (${targets.length} → ${shifted.length})`,
        });
        return;
      }
      for (let i = 0; i < targets.length; i++) {
        const a = targets[i]!;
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

interface TextTrack {
  key: string;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  maxDriftFromStart: number;
  maxStep: number;
  frames: number;
}

/**
 * Steps a `Surface` with `animate: true` across a transition on a virtual clock and detects
 * stationary pixel jitter, single-frame teleports, non-settling springs, and post-settle idle redraws.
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
  const findings: AuditFinding[] = [];

  surface.draw();
  const initialShapes = surface.shapes();
  const initialTexts = new Map<string, { x: number; y: number }>();
  const textCounts = new Map<string, number>();
  for (const s of initialShapes) {
    if (!("text" in s)) continue;
    const n = textCounts.get(s.text) ?? 0;
    textCounts.set(s.text, n + 1);
    initialTexts.set(`${s.text}#${n}`, { x: s.x, y: s.y });
  }

  trigger();
  surface.draw();

  const tracks = new Map<string, TextTrack>();
  const sampleFrame = (shapes: Shape[], frameIndex: number) => {
    const seen = new Map<string, number>();
    for (const s of shapes) {
      if (!("text" in s)) continue;
      const n = seen.get(s.text) ?? 0;
      seen.set(s.text, n + 1);
      const key = `${s.text}#${n}`;
      const existing = tracks.get(key);
      if (!existing) {
        const init = initialTexts.get(key);
        tracks.set(key, {
          key,
          startX: init?.x ?? s.x,
          startY: init?.y ?? s.y,
          lastX: s.x,
          lastY: s.y,
          maxDriftFromStart: init ? Math.max(Math.abs(s.x - init.x), Math.abs(s.y - init.y)) : 0,
          maxStep: 0,
          frames: 1,
        });
      } else {
        const step = Math.hypot(s.x - existing.lastX, s.y - existing.lastY);
        if (frameIndex > 1) existing.maxStep = Math.max(existing.maxStep, step);
        existing.lastX = s.x;
        existing.lastY = s.y;
        existing.maxDriftFromStart = Math.max(
          existing.maxDriftFromStart,
          Math.abs(s.x - existing.startX),
          Math.abs(s.y - existing.startY),
        );
        existing.frames++;
      }
    }
  };

  sampleFrame(surface.shapes(), 0);
  const maxSteps = Math.ceil(maxMs / dtMs);
  let elapsed = 0;
  let frame = 1;
  while (surface.animating && frame <= maxSteps) {
    surface.advance(dtMs);
    elapsed += dtMs;
    sampleFrame(surface.shapes(), frame);
    frame++;
  }

  if (surface.animating) {
    findings.push({
      rule: "motion-never-settles",
      severity: "error",
      detail: `Animation did not settle within ${elapsed} ms (${frame - 1} frames)`,
    });
  } else {
    const settledShapes = surface.shapes();
    const beforeDraws = surface.perfReport().frames;
    let idleMutated = false;
    for (let i = 0; i < idleFrames; i++) {
      if (surface.advance(dtMs)) idleMutated = true;
    }
    if (idleMutated || surface.perfReport().frames > beforeDraws || !Bun.deepEquals(settledShapes, surface.shapes())) {
      findings.push({
        rule: "motion-idle-redraw",
        severity: "error",
        detail: `Surface continued mutating or redrawing during ${idleFrames} idle frames after settling`,
      });
    }
  }

  for (const tr of tracks.values()) {
    const netDelta = Math.max(Math.abs(tr.lastX - tr.startX), Math.abs(tr.lastY - tr.startY));
    const label = tr.key.slice(0, tr.key.lastIndexOf("#")).slice(0, 40);
    if (netDelta < 0.25 && tr.maxDriftFromStart >= jitterTol) {
      findings.push({
        rule: "motion-pixel-jitter",
        severity: "error",
        label,
        detail: `Stationary text "${label}" drifted by ${tr.maxDriftFromStart.toFixed(2)} px during sibling animation`,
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
