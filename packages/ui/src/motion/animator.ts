// Post-layout inertialized spring compositor: 120 FPS layout moves, analytic SDF box morphs,
// OKLab hover/selection color glides, non-interactive exit ghosts, and WCAG 2.3.3 reduced-motion support.
// Runs strictly after Layout on cached Shape[] with zero JSX/layout re-runs and auto-sleeps at 0% idle CPU.
import type { Area, Box, Clip, ImageShape, Line, Shape, TextLine } from "@doomed/window";
import { intersectClip, movedClip } from "@doomed/window/clip";
import type { Element } from "../feature";
import { clamp, lerpColor, stepSpring, type MotionPreset } from "../motion";
import type { Look } from "@doomed/protocol/tokens";

export type ActivePreset = Exclude<MotionPreset, "none">;

export interface AnimatedSegment {
  /** Stable cross-frame identity (`k:<key>` for shared-element/keyed motion, `p:...` for Press, `c:...` for Choice). */
  id: string;
  kind: "element" | "press" | "choice";
  preset: ActivePreset;
  /** Slice `[start, end)` inside `baseShapes[]`. */
  start: number;
  end: number;
  /** Target screen bounding box (for `choice`, the selected option pill box). */
  area: Area;
  /** Index of the primary background/pill `Box` inside `baseShapes[]` (for SDF size morph & OKLab color lerp). */
  boxIndex?: number;
  /** Indexes of the lines around that box that glow. They move and resize with it. */
  glow?: number[];
  /** Whether unmounting this segment should leave a brief non-interactive fading ghost. */
  exitable: boolean;
  /** The element, so that a drag can find its own segment. Only for `drag`. */
  element?: Element;
  /** When true, clip descendant shapes to the animated bounding box during height/width transitions. */
  clipOnResize?: boolean;
}

export interface AnimatorSegmentState {
  id: string;
  kind: "element" | "press" | "choice";
  preset: ActivePreset;
  lifecycle: "enter" | "move" | "resize" | "exit" | "steady";
  x: number;
  y: number;
  width: number;
  height: number;
  targetX: number;
  targetY: number;
  targetWidth: number;
  targetHeight: number;
  vx: number;
  vy: number;
  alpha: number;
}

interface SpringScalar {
  /** Current offset or value. */
  value: number;
  velocity: number;
}

interface TrackedNode {
  id: string;
  kind: "element" | "press" | "choice";
  preset: ActivePreset;
  /** Last committed target area. */
  targetArea: Area;
  /** True while transitioning in from initial mount. */
  entering: boolean;
  /** Current inertialized position/size offsets (`actual = target + offset`). */
  dx: SpringScalar;
  dy: SpringScalar;
  dw: SpringScalar;
  dh: SpringScalar;
  /** Current opacity `[0..1]`. */
  alpha: SpringScalar;
  /** OKLab color transition state for primary Box (`color` & `border`). */
  fromColor?: number;
  toColor?: number;
  fromBorder?: number;
  toBorder?: number;
  colorT: SpringScalar;
  /** Remembered primary box for ghost-button hover-out fade. */
  lastBox?: Box;
  /** Last rendered shapes snapshot (for non-interactive exit ghost). */
  lastShapes?: Shape[];
  exitable: boolean;
}

interface ExitGhost {
  id: string;
  area: Area;
  shapes: Shape[];
  alpha: SpringScalar;
  dy: SpringScalar;
  preset: ActivePreset;
  /** Optional segment ID whose start index this ghost should paint behind (e.g. ghost Press hover-out box). */
  behindId?: string;
}

const MAX_GHOSTS = 24;
const POS_EPS = 0.25;
const VEL_EPS = 1.5;
const ALPHA_EPS = 0.008;
const ALPHA_VEL_EPS = 0.05;

const zero = (value = 0): SpringScalar => ({ value, velocity: 0 });

function applyShapeTransform(
  shape: Shape,
  dx: number,
  dy: number,
  alpha: number,
  clip?: Clip,
  boxOverride?: { dw?: number; dh?: number; color?: number; border?: number },
): Shape {
  const moved = Math.abs(dx) > 1e-3 || Math.abs(dy) > 1e-3;
  const faded = alpha < 0.999;
  const hasOverride = boxOverride !== undefined;
  if (!moved && !faded && !clip && !hasOverride) return shape;

  if ("batch" in shape) {
    const nextClip = clip ? intersectClip(shape.clip ? movedClip(shape.clip, dx, dy) : undefined, clip) : shape.clip ? movedClip(shape.clip, dx, dy) : undefined;
    return { ...shape, x: shape.x + dx, y: shape.y + dy, ...(nextClip && { clip: nextClip }) };
  }
  if ("text" in shape) {
    const baseClip = shape.clip ? (moved ? movedClip(shape.clip, dx, dy) : shape.clip) : undefined;
    const nextClip = clip ? intersectClip(baseClip, clip) : baseClip;
    const nextAlpha = (shape.alpha ?? 1) * alpha;
    const out: TextLine = {
      ...shape,
      x: shape.x + dx,
      y: shape.y + dy,
      ...(nextAlpha < 0.999 && { alpha: nextAlpha }),
      ...(nextClip && { clip: nextClip }),
    };
    return out;
  }
  if ("image" in shape) {
    const baseClip = shape.clip ? (moved ? movedClip(shape.clip, dx, dy) : shape.clip) : undefined;
    const nextClip = clip ? intersectClip(baseClip, clip) : baseClip;
    const nextAlpha = (shape.alpha ?? 1) * alpha;
    const out: ImageShape = {
      ...shape,
      x: shape.x + dx,
      y: shape.y + dy,
      ...(nextAlpha < 0.999 && { alpha: nextAlpha }),
      ...(nextClip && { clip: nextClip }),
    };
    return out;
  }
  if ("points" in shape) {
    const baseClip = shape.clip ? (moved ? movedClip(shape.clip, dx, dy) : shape.clip) : undefined;
    const nextClip = clip ? intersectClip(baseClip, clip) : baseClip;
    const nextAlpha = (shape.alpha ?? 1) * alpha;
    const { dw = 0, dh = 0 } = boxOverride ?? {};
    const out: Line = {
      ...shape,
      x: shape.x + dx,
      y: shape.y + dy,
      ...((dw !== 0 || dh !== 0) && {
        width: shape.width + dw,
        height: shape.height + dh,
        // The corners keep their shape.
        points: shape.points.map((at, i) => (i % 2 === 0 ? (at > shape.width / 2 ? at + dw : at) : at > shape.height / 2 ? at + dh : at)),
      }),
      ...(nextAlpha < 0.999 && { alpha: nextAlpha }),
      ...(nextClip && { clip: nextClip }),
    };
    return out;
  }
  const baseClip = shape.clip ? (moved ? movedClip(shape.clip, dx, dy) : shape.clip) : undefined;
  const nextClip = clip ? intersectClip(baseClip, clip) : baseClip;
  const nextAlpha = (shape.alpha ?? 1) * alpha;
  const dw = boxOverride?.dw ?? 0;
  const dh = boxOverride?.dh ?? 0;
  const out: Box = {
    ...shape,
    x: shape.x + dx,
    y: shape.y + dy,
    width: Math.max(0, shape.width + dw),
    height: Math.max(0, shape.height + dh),
    ...(boxOverride?.color !== undefined && { color: boxOverride.color }),
    ...(boxOverride?.border !== undefined && { border: boxOverride.border }),
    ...(nextAlpha < 0.999 && { alpha: nextAlpha }),
    ...(nextClip && { clip: nextClip }),
  };
  return out;
}

/** What is dragged now: its segment, and how far it is from where the layout has it. */
export interface Pinned {
  id: string;
  dx: number;
  dy: number;
}

/** The shapes with one segment moved and on top of the others. */
export function pinShapes(shapes: Shape[], { start, end }: Pick<AnimatedSegment, "start" | "end">, { dx, dy }: Pick<Pinned, "dx" | "dy">): Shape[] {
  const moved = shapes.slice(start, end).map((shape) => applyShapeTransform(shape, dx, dy, 1));
  return [...shapes.slice(0, start), ...shapes.slice(end), ...moved];
}

/**
 * Post-layout spring animator. Tracks keyed elements, `Press` hover/selection colors, and `Choice` active pills.
 * Produces animated `Shape[]` directly from cached post-layout shapes in O(active) time and reports `isAnimating`
 * so `window.animate(false)` sleeps at 0% idle CPU the instant every spring settles.
 */
export class Animator {
  private readonly nodes = new Map<string, TrackedNode>();
  private ghosts: ExitGhost[] = [];
  private baseShapes: Shape[] = [];
  private segments: AnimatedSegment[] = [];
  private look: Look | undefined = undefined;
  private initialized = false;
  private lastTimeMs = 0;
  private active = false;
  private pinned: Pinned | undefined = undefined;

  constructor(private reducedMotion = false) {}

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  get isAnimating(): boolean {
    return this.active;
  }

  private effectiveReduced(look?: Look): boolean {
    return this.reducedMotion || Boolean(look?.reducedMotion);
  }

  /** Exposes exact per-segment live positions, velocities, alphas, and active exit ghosts for motion inspection. */
  snapshot(): AnimatorSegmentState[] {
    const out: AnimatorSegmentState[] = [];
    for (const seg of this.segments) {
      const node = this.nodes.get(seg.id);
      if (!node) continue;
      const moved = Math.abs(node.dx.value) > 0.05 || Math.abs(node.dy.value) > 0.05 || Math.hypot(node.dx.velocity, node.dy.velocity) > 0.5;
      const resized = Math.abs(node.dw.value) > 0.05 || Math.abs(node.dh.value) > 0.05;
      const lifecycle: AnimatorSegmentState["lifecycle"] = node.entering
        ? "enter"
        : moved
          ? "move"
          : resized
            ? "resize"
            : "steady";
      out.push({
        id: node.id,
        kind: node.kind,
        preset: node.preset,
        lifecycle,
        x: node.targetArea.x + node.dx.value,
        y: node.targetArea.y + node.dy.value,
        width: Math.max(0, node.targetArea.width + node.dw.value),
        height: Math.max(0, node.targetArea.height + node.dh.value),
        targetX: node.targetArea.x,
        targetY: node.targetArea.y,
        targetWidth: node.targetArea.width,
        targetHeight: node.targetArea.height,
        vx: node.dx.velocity,
        vy: node.dy.velocity,
        alpha: node.alpha.value,
      });
    }
    for (const ghost of this.ghosts) {
      if (ghost.behindId !== undefined) continue;
      out.push({
        id: ghost.id,
        kind: "element",
        preset: ghost.preset,
        lifecycle: "exit",
        x: ghost.area.x,
        y: ghost.area.y + ghost.dy.value,
        width: ghost.area.width,
        height: ghost.area.height,
        targetX: ghost.area.x,
        targetY: ghost.area.y - 4,
        targetWidth: ghost.area.width,
        targetHeight: ghost.area.height,
        vx: 0,
        vy: ghost.dy.velocity,
        alpha: ghost.alpha.value,
      });
    }
    return out;
  }

  /** Returns the innermost active animated offset covering `area` (used for closed-loop cursor tracking). */
  liveOffsetFor(area: Area): { dx: number; dy: number } {
    let dx = 0;
    let dy = 0;
    const cx = area.x + area.width / 2;
    const cy = area.y + area.height / 2;
    for (const seg of this.segments) {
      if (seg.kind !== "element") continue;
      const a = seg.area;
      if (cx >= a.x - 1 && cx <= a.x + a.width + 1 && cy >= a.y - 1 && cy <= a.y + a.height + 1) {
        const node = this.nodes.get(seg.id);
        if (node && (Math.abs(node.dx.value) > 0.05 || Math.abs(node.dy.value) > 0.05)) {
          dx = node.dx.value;
          dy = node.dy.value;
        }
      }
    }
    return { dx, dy };
  }

  /** Snaps all spatial position/size offsets (used on window resize or jump-scroll so content stays 1:1 locked). */
  snapLayout(): void {
    for (const node of this.nodes.values()) {
      node.dx.value = node.dx.velocity = 0;
      node.dy.value = node.dy.velocity = 0;
      node.dw.value = node.dw.velocity = 0;
      node.dh.value = node.dh.velocity = 0;
    }
    this.ghosts = [];
  }

  /** Holds a segment at a distance from its place, until `release`. */
  pin(pinned: Pinned): void {
    this.pinned = pinned;
  }

  /** Lets go of the pinned segment. It springs to its place, and starts at this speed (pixels per second). */
  release(vx: number, vy: number): void {
    const node = this.pinned && this.nodes.get(this.pinned.id);
    this.pinned = undefined;
    if (!node) return;
    if (this.reducedMotion || this.look?.reducedMotion) {
      node.dx = zero();
      node.dy = zero();
      return;
    }
    node.dx.velocity = vx;
    node.dy.velocity = vy;
    this.active = true;
  }

  private holdPinned(): void {
    const node = this.pinned && this.nodes.get(this.pinned.id);
    if (!node) return;
    node.dx = zero(this.pinned!.dx);
    node.dy = zero(this.pinned!.dy);
    node.alpha = zero(1);
  }

  /** Commits a new layout pass's shapes & segments, retargeting existing springs with velocity preserved. */
  commit(baseShapes: Shape[], segments: AnimatedSegment[], look: Look, nowMs: number): Shape[] {
    // Advance existing springs up to `nowMs` before retargeting so mid-flight interruptions preserve live position & velocity!
    if (this.initialized && this.active && this.look) {
      const dt = Math.max(0, Math.min(200, nowMs - this.lastTimeMs));
      if (dt > 0) this.advanceScalars(dt, this.look);
    }
    this.lastTimeMs = nowMs;
    this.baseShapes = baseShapes;
    this.segments = segments;
    this.look = look;

    const seen = new Set<string>();
    const allowMotion = this.initialized;
    const reduced = this.effectiveReduced(look);

    for (const seg of segments) {
      seen.add(seg.id);
      const box = seg.boxIndex !== undefined ? (baseShapes[seg.boxIndex] as Box | undefined) : undefined;
      const existing = this.nodes.get(seg.id);

      if (!existing) {
        const entering = allowMotion && seg.kind === "element";
        const enterDy = entering && !reduced && seg.preset !== "effects" ? -6 : 0;
        const enterDh = entering && !reduced && seg.clipOnResize && seg.preset !== "effects" ? -seg.area.height * 0.65 : 0;
        const node: TrackedNode = {
          id: seg.id,
          kind: seg.kind,
          preset: seg.preset,
          targetArea: { ...seg.area },
          entering,
          dx: zero(0),
          dy: zero(enterDy),
          dw: zero(0),
          dh: zero(enterDh),
          alpha: zero(entering ? 0 : 1),
          toColor: box?.color,
          toBorder: box?.border,
          colorT: zero(1),
          lastBox: box ? { ...box } : undefined,
          exitable: seg.exitable,
        };
        this.nodes.set(seg.id, node);
      } else {
        existing.preset = seg.preset;
        existing.exitable = seg.exitable;

        // Inertialized retarget: preserve current visual position `prevTarget + offset` and current velocity!
        const ddx = existing.targetArea.x - seg.area.x;
        const ddy = existing.targetArea.y - seg.area.y;
        const ddw = existing.targetArea.width - seg.area.width;
        const ddh = existing.targetArea.height - seg.area.height;

        if (allowMotion && !reduced && (seg.kind === "choice" || (seg.kind === "element" && seg.preset !== "effects"))) {
          if (Math.abs(ddx) > 0.5) existing.dx.value += ddx;
          if (Math.abs(ddy) > 0.5) existing.dy.value += ddy;
          if (Math.abs(ddw) > 0.5) existing.dw.value += ddw;
          if (Math.abs(ddh) > 0.5) existing.dh.value += ddh;
        } else {
          existing.dx.value = existing.dx.velocity = 0;
          existing.dy.value = existing.dy.velocity = 0;
          existing.dw.value = existing.dw.velocity = 0;
          existing.dh.value = existing.dh.velocity = 0;
        }
        existing.targetArea = { ...seg.area };

        // Color & ghost-box transitions for Press / Surface / Choice pills (OKLab perceptual lerp)
        if (seg.kind === "press") {
          const prevBox = existing.lastBox;
          if (box && !prevBox && allowMotion) {
            // Ghost button gained a hover/selected fill -> fade box in smoothly
            existing.alpha = zero(0);
            existing.fromColor = box.color;
            existing.toColor = box.color;
            existing.fromBorder = box.border;
            existing.toBorder = box.border;
            existing.colorT = zero(1);
          } else if (!box && prevBox && allowMotion) {
            // Ghost button lost its hover/selected fill -> spawn a quick non-interactive fade-out box behind the button label
            this.pushGhost(seg.id, seg.area, [prevBox], "effects", false, seg.id);
            existing.alpha = zero(1);
            existing.fromColor = existing.toColor = undefined;
            existing.fromBorder = existing.toBorder = undefined;
            existing.colorT = zero(1);
          } else if (box && prevBox && allowMotion && (box.color !== existing.toColor || box.border !== existing.toBorder)) {
            const curColor =
              existing.fromColor !== undefined && existing.toColor !== undefined
                ? lerpColor(existing.fromColor, existing.toColor, clamp(existing.colorT.value, 0, 1))
                : prevBox.color;
            const curBorder =
              existing.fromBorder !== undefined && existing.toBorder !== undefined
                ? lerpColor(existing.fromBorder, existing.toBorder, clamp(existing.colorT.value, 0, 1))
                : prevBox.border ?? box.border;
            existing.fromColor = curColor;
            existing.toColor = box.color;
            existing.fromBorder = curBorder;
            existing.toBorder = box.border;
            existing.colorT = zero(0);
          } else if (box) {
            existing.toColor = box.color;
            existing.toBorder = box.border;
          }
          existing.lastBox = box ? { ...box } : undefined;
        }
      }
    }

    // Any previously tracked node absent from the new frame unmounts (spawning an inert ghost if exitable)
    for (const [id, node] of this.nodes) {
      if (seen.has(id)) continue;
      if (allowMotion && node.exitable && node.lastShapes && node.lastShapes.length > 0) {
        this.pushGhost(node.id, node.targetArea, node.lastShapes, "effects", !reduced);
      }
      this.nodes.delete(id);
    }

    this.initialized = true;
    this.holdPinned();
    return this.compose();
  }

  /** Advances all active springs to `nowMs` and returns the newly composed `Shape[]`, or `undefined` if idle. */
  step(nowMs: number): Shape[] | undefined {
    if (!this.active || !this.look) return undefined;
    const dt = Math.max(0, Math.min(200, nowMs - this.lastTimeMs));
    this.lastTimeMs = nowMs;
    if (dt === 0) return undefined;
    this.advanceScalars(dt, this.look);
    return this.compose();
  }

  private pushGhost(id: string, area: Area, shapes: Shape[], preset: ActivePreset, lift: boolean, behindId?: string): void {
    if (this.ghosts.length >= MAX_GHOSTS) this.ghosts.shift();
    this.ghosts.push({
      id,
      area: { ...area },
      shapes,
      alpha: zero(1),
      dy: { value: 0, velocity: lift ? -24 : 0 },
      preset,
      ...(behindId !== undefined && { behindId }),
    });
  }

  private advanceScalars(dtMs: number, look: Look): void {
    const reduced = this.effectiveReduced(look);
    for (const node of this.nodes.values()) {
      const sp = look.spring[node.preset];
      const ef = look.spring.effects;
      if (node.dx.value !== 0 || node.dx.velocity !== 0) {
        const s = stepSpring(node.dx.value, node.dx.velocity, 0, dtMs, sp.stiffness, sp.damping, POS_EPS, VEL_EPS);
        node.dx.value = s.value;
        node.dx.velocity = s.velocity;
      }
      if (node.dy.value !== 0 || node.dy.velocity !== 0) {
        const s = stepSpring(node.dy.value, node.dy.velocity, 0, dtMs, sp.stiffness, sp.damping, POS_EPS, VEL_EPS);
        node.dy.value = s.value;
        node.dy.velocity = s.velocity;
      }
      if (node.dw.value !== 0 || node.dw.velocity !== 0) {
        const s = stepSpring(node.dw.value, node.dw.velocity, 0, dtMs, sp.stiffness, sp.damping, POS_EPS, VEL_EPS);
        node.dw.value = s.value;
        node.dw.velocity = s.velocity;
      }
      if (node.dh.value !== 0 || node.dh.velocity !== 0) {
        const s = stepSpring(node.dh.value, node.dh.velocity, 0, dtMs, sp.stiffness, sp.damping, POS_EPS, VEL_EPS);
        node.dh.value = s.value;
        node.dh.velocity = s.velocity;
      }
      if (node.alpha.value !== 1 || node.alpha.velocity !== 0) {
        const s = stepSpring(node.alpha.value, node.alpha.velocity, 1, dtMs, ef.stiffness, ef.damping, ALPHA_EPS, ALPHA_VEL_EPS);
        node.alpha.value = clamp(s.value, 0, 1);
        node.alpha.velocity = s.done ? 0 : s.velocity;
      }
      if (node.colorT.value !== 1 || node.colorT.velocity !== 0) {
        const s = stepSpring(node.colorT.value, node.colorT.velocity, 1, dtMs, ef.stiffness, ef.damping, ALPHA_EPS, ALPHA_VEL_EPS);
        node.colorT.value = clamp(s.value, 0, 1);
        node.colorT.velocity = s.done ? 0 : s.velocity;
      }
      if (node.entering && !this.isNodeMoving(node)) node.entering = false;
    }
    this.holdPinned();

    if (this.ghosts.length > 0) {
      // Asymmetric fast exit (Emil Kowalski / Sam Selikoff): exit opacity completes ~2.5x faster than layout contraction
      // so dissolving rows vanish cleanly before sliding siblings occupy their space.
      const exitStiff = 1_600;
      const exitDamp = 80;
      const alive: ExitGhost[] = [];
      for (const ghost of this.ghosts) {
        const a = stepSpring(ghost.alpha.value, ghost.alpha.velocity, 0, dtMs, exitStiff, exitDamp, ALPHA_EPS, ALPHA_VEL_EPS);
        ghost.alpha.value = clamp(a.value, 0, 1);
        ghost.alpha.velocity = a.done ? 0 : a.velocity;
        if (!reduced) {
          const d = stepSpring(ghost.dy.value, ghost.dy.velocity, -4, dtMs, exitStiff, exitDamp, POS_EPS, VEL_EPS);
          ghost.dy.value = d.value;
          ghost.dy.velocity = d.velocity;
        }
        if (ghost.alpha.value > 0.02) alive.push(ghost);
      }
      this.ghosts = alive;
    }
  }

  private isNodeMoving(node: TrackedNode): boolean {
    return (
      node.dx.value !== 0 ||
      node.dx.velocity !== 0 ||
      node.dy.value !== 0 ||
      node.dy.velocity !== 0 ||
      node.dw.value !== 0 ||
      node.dw.velocity !== 0 ||
      node.dh.value !== 0 ||
      node.dh.velocity !== 0 ||
      node.alpha.value < 0.999 ||
      node.alpha.velocity !== 0 ||
      node.colorT.value < 0.999 ||
      node.colorT.velocity !== 0
    );
  }

  private compose(): Shape[] {
    let anyMoving = this.ghosts.length > 0;
    const base = this.baseShapes;
    const n = base.length;

    // Fast path: check if any tracked node is actively moving
    if (!anyMoving) {
      for (const seg of this.segments) {
        const node = this.nodes.get(seg.id);
        if (node && this.isNodeMoving(node)) {
          anyMoving = true;
          break;
        }
      }
    }

    this.active = anyMoving;

    if (!anyMoving) {
      // Snapshot settled shapes for exitable segments so future unmounts have exact last visuals
      for (const seg of this.segments) {
        const node = this.nodes.get(seg.id);
        if (node && seg.exitable) node.lastShapes = base.slice(seg.start, seg.end);
      }
      return base;
    }

    // Per-shape accumulated transforms:
    // - Innermost moving spatial segment owns absolute (dx, dy) to avoid double-translating nested keyed children
    // - Opacity multiplies top-down; resize clip intersects top-down
    const dxArr = new Float64Array(n);
    const dyArr = new Float64Array(n);
    const alphaArr = new Float64Array(n).fill(1);
    const clipArr: (Clip | undefined)[] = new Array(n);
    const boxOverrides = new Map<number, { dw?: number; dh?: number; color?: number; border?: number }>();
    const onTop = new Set<number>();

    for (const seg of this.segments) {
      const node = this.nodes.get(seg.id);
      if (!node || !this.isNodeMoving(node)) continue;

      if (seg.kind === "press") {
        // Only the Press background box gets the OKLab color/fade transition; text stays sharp!
        if (seg.boxIndex !== undefined && seg.boxIndex < n) {
          const ov = boxOverrides.get(seg.boxIndex) ?? {};
          if (node.alpha.value < 0.999) alphaArr[seg.boxIndex] = alphaArr[seg.boxIndex]! * node.alpha.value;
          if (node.colorT.value < 0.999 && node.fromColor !== undefined && node.toColor !== undefined) {
            ov.color = lerpColor(node.fromColor, node.toColor, clamp(node.colorT.value, 0, 1));
            if (node.fromBorder !== undefined && node.toBorder !== undefined) {
              ov.border = lerpColor(node.fromBorder, node.toBorder, clamp(node.colorT.value, 0, 1));
            }
            boxOverrides.set(seg.boxIndex, ov);
          }
        }
        continue;
      }

      if (seg.kind === "choice") {
        // Glide the selected pill Box smoothly across the Choice track
        for (const i of seg.boxIndex === undefined ? [] : [seg.boxIndex, ...(seg.glow ?? [])]) {
          dxArr[i] = node.dx.value;
          dyArr[i] = node.dy.value;
          if (Math.abs(node.dw.value) > 0.05 || Math.abs(node.dh.value) > 0.05) boxOverrides.set(i, { dw: node.dw.value, dh: node.dh.value });
        }
        continue;
      }

      // Element segment (Stack / Surface / Press with `key` + `motion`)
      const hasMove = Math.abs(node.dx.value) > 0.05 || Math.abs(node.dy.value) > 0.05;
      const hasResize = Math.abs(node.dw.value) > 0.05 || Math.abs(node.dh.value) > 0.05;
      const resizeClip =
        seg.clipOnResize && hasResize
          ? {
              x: seg.area.x + node.dx.value,
              y: seg.area.y + node.dy.value,
              width: Math.max(0, seg.area.width + node.dw.value),
              height: Math.max(0, seg.area.height + node.dh.value),
            }
          : undefined;

      for (let i = seg.start; i < seg.end && i < n; i++) {
        if (hasMove) {
          dxArr[i] = node.dx.value;
          dyArr[i] = node.dy.value;
        }
        if (node.alpha.value < 0.999) alphaArr[i] = alphaArr[i]! * node.alpha.value;
        if (resizeClip) clipArr[i] = intersectClip(clipArr[i], resizeClip);
      }
      if (hasResize && seg.boxIndex !== undefined && seg.boxIndex < n) {
        const ov = boxOverrides.get(seg.boxIndex) ?? {};
        ov.dw = node.dw.value;
        ov.dh = node.dh.value;
        boxOverrides.set(seg.boxIndex, ov);
        for (const i of seg.glow ?? []) boxOverrides.set(i, { dw: node.dw.value, dh: node.dh.value });
      }
    }

    // What is dragged moves as a whole, also with elements inside that have their own motion.
    const look = this.look;
    const pinned = this.pinned;
    const pinnedId = pinned?.id;
    let pinnedSeg: AnimatedSegment | undefined;
    if (pinned) {
      for (let i = 0; i < this.segments.length; i++) {
        if (this.segments[i]!.id === pinned.id) {
          pinnedSeg = this.segments[i]!;
          break;
        }
      }
    }
    if (pinnedSeg && pinned) {
      for (let i = pinnedSeg.start; i < pinnedSeg.end && i < n; i++) {
        dxArr[i] = pinned.dx;
        dyArr[i] = pinned.dy;
        if (pinnedSeg.boxIndex !== undefined) onTop.add(i);
      }
    }

    const out: Shape[] = [];
    const elevated: { seg: AnimatedSegment; node: TrackedNode; dist: number }[] = [];
    const elevatedIndices = new Set<number>();

    // Identify cross-group flying ghost rows (large flight > 40px without an own background box) so they glide
    // cleanly ABOVE intermediate rows on a subtle elevated surface card that dissolves as they land!
    if (look) {
      for (let sIdx = 0; sIdx < this.segments.length; sIdx++) {
        const seg = this.segments[sIdx]!;
        const node = this.nodes.get(seg.id);
        if (!node || seg.kind !== "element" || seg.boxIndex !== undefined) continue;
        const dist = Math.hypot(node.dx.value, node.dy.value);
        if (dist > 40 || seg.id === pinnedId) {
          elevated.push({ seg, node, dist });
          for (let i = seg.start; i < seg.end && i < n; i++) elevatedIndices.add(i);
        }
      }
    }

    // Group background fade-out ghosts by the exact shape index they belong behind (e.g. ghost Press label).
    const behindAt = new Map<number, ExitGhost[]>();
    const overlayGhosts: ExitGhost[] = [];
    if (this.ghosts.length > 0) {
      const segStartById = new Map<string, number>();
      for (const seg of this.segments) segStartById.set(seg.id, seg.start);
      for (const ghost of this.ghosts) {
        const at = ghost.behindId !== undefined ? segStartById.get(ghost.behindId) : undefined;
        if (at !== undefined) {
          const list = behindAt.get(at) ?? [];
          list.push(ghost);
          behindAt.set(at, list);
        } else {
          overlayGhosts.push(ghost);
        }
      }
    }

    for (let i = 0; i < n; i++) {
      const behind = behindAt.get(i);
      if (behind) {
        for (const ghost of behind) {
          for (const s of ghost.shapes) {
            out.push(applyShapeTransform(s, 0, ghost.dy.value, ghost.alpha.value));
          }
        }
      }
      if (elevatedIndices.has(i) || onTop.has(i)) continue;
      out.push(applyShapeTransform(base[i]!, dxArr[i]!, dyArr[i]!, alphaArr[i]!, clipArr[i], boxOverrides.get(i)));
    }

    // Update exitable snapshots with live animated visuals before appending ghosts
    for (let sIdx = 0; sIdx < this.segments.length; sIdx++) {
      const seg = this.segments[sIdx]!;
      const node = this.nodes.get(seg.id);
      if (node && seg.exitable) {
        const snap: Shape[] = [];
        for (let i = seg.start; i < seg.end && i < n; i++) {
          snap.push(applyShapeTransform(base[i]!, dxArr[i]!, dyArr[i]!, alphaArr[i]!, clipArr[i], boxOverrides.get(i)));
        }
        node.lastShapes = snap;
      }
    }

    // Append inert fading exit ghosts
    if (overlayGhosts.length > 0) {
      for (const ghost of overlayGhosts) {
        for (const s of ghost.shapes) {
          out.push(applyShapeTransform(s, 0, ghost.dy.value, ghost.alpha.value));
        }
      }
    }

    for (const i of onTop) out.push(applyShapeTransform(base[i]!, dxArr[i]!, dyArr[i]!, alphaArr[i]!, clipArr[i], boxOverrides.get(i)));

    // Paint elevated cross-group flying rows on top with a subtle landing-dissolve surface card
    if (elevated.length > 0 && look) {
      const surfaceColor = look.color.surface;
      const borderStrong = look.color.borderStrong;
      const radiusSm = look.radius.sm;
      for (let eIdx = 0; eIdx < elevated.length; eIdx++) {
        const { seg, node, dist } = elevated[eIdx]!;
        const liftAlpha = (seg.id === pinnedId ? 1 : clamp((dist - 40) / 50, 0, 1)) * node.alpha.value;
        out.push({
          x: seg.area.x + node.dx.value,
          y: seg.area.y + node.dy.value,
          width: seg.area.width,
          height: seg.area.height,
          color: surfaceColor,
          border: borderStrong,
          borderWidth: 1,
          radius: radiusSm,
          alpha: liftAlpha,
        });
        for (let i = seg.start; i < seg.end && i < n; i++) {
          out.push(applyShapeTransform(base[i]!, dxArr[i]!, dyArr[i]!, alphaArr[i]!, clipArr[i], boxOverrides.get(i)));
        }
      }
    }
    return out;
  }
}
