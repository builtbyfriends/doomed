// 120 FPS zero-relayout multiplayer cursor overlay.
// Projects remote peers' cursors across differing window widths & Canvas bounds using semantic anchors,
// interpolates smoothly with critically damped springs, and auto-sleeps at 0% CPU once settled.
import type { CursorAnchor, CursorPoint, PeerPresence } from "@doomed/protocol/sync";
import type { Area, Box, Line, Shape, TextLine } from "@doomed/window";
import type { Element } from "../feature";
import { findControl, lastingName, locate } from "../screen";
import type { Look, Signal } from "@doomed/protocol/tokens";

export interface AnimatedCursor {
  clientId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  label: string;
  color: Signal;
  pressed: boolean;
  initialized: boolean;
}

const SIGNALS: readonly Signal[] = ["accent", "info", "success", "warning", "danger"];
/** Critically damped spring angular frequency (~28 rad/s -> crisp ~90ms settle without overshoot). */
const OMEGA = 28;
const SETTLE_EPSILON = 0.25;

/** Deterministic fallback signal color derived from `clientId` when peer state has no `color` field. */
export function peerColorOf(clientId: string, explicit?: unknown): Signal {
  if (typeof explicit === "string" && (SIGNALS as readonly string[]).includes(explicit)) return explicit as Signal;
  let hash = 0;
  for (let i = 0; i < clientId.length; i++) hash = ((hash << 5) - hash + clientId.charCodeAt(i)) | 0;
  return SIGNALS[Math.abs(hash) % SIGNALS.length]!;
}

/** Readable display label for a peer's cursor badge. */
export function peerLabelOf(clientId: string, state: Record<string, any> | undefined): string {
  const name = state?.name ?? state?.displayName ?? state?.user?.name;
  if (typeof name === "string" && name.trim()) return name.trim().slice(0, 20);
  return clientId.slice(0, 8);
}

/**
 * Projects a remote `CursorPoint` into local page coordinates:
 * 1. Exact `Canvas` coordinates if hovering a matching labeled `Canvas`.
 * 2. Relative semantic `anchor` coordinates if the anchored element exists in this layout.
 * 3. Universal page `(x, y)` fallback.
 */
export function resolveCursorPoint(
  cursor: CursorPoint,
  elements: Element[],
  areaOf: (path: Element[]) => Area,
): { x: number; y: number } {
  if (cursor.canvas) {
    const found = findCanvasPath(elements, cursor.canvas.label);
    if (found) {
      const area = areaOf(found);
      return { x: area.x + cursor.canvas.x, y: area.y + cursor.canvas.y };
    }
  }
  if (cursor.anchor) {
    const path = locate(elements, [
      { type: cursor.anchor.type, name: cursor.anchor.name, within: cursor.anchor.within, nth: cursor.anchor.nth },
    ])[0];
    if (path) {
      const area = areaOf(path);
      return {
        x: area.x + cursor.anchor.rx * area.width,
        y: area.y + cursor.anchor.ry * area.height,
      };
    }
  }
  return { x: cursor.x, y: cursor.y };
}

/** Captures a local window-space pointer position into a cross-resolution `CursorPoint`. */
export function captureCursorPoint(
  windowX: number,
  windowY: number,
  scroll: number,
  pressed: boolean,
  elements: Element[],
  areaOf: (path: Element[]) => Area,
  targetElement?: { element: Element; x: number; y: number; width: number; height: number },
): CursorPoint {
  const pageX = Math.round(windowX * 10) / 10;
  const pageY = Math.round((windowY + scroll) * 10) / 10;
  const point: CursorPoint = { x: pageX, y: pageY, ...(pressed && { pressed: true }) };

  if (targetElement && targetElement.element.type === "Canvas" && targetElement.element.props.label) {
    point.canvas = {
      label: targetElement.element.props.label,
      x: Math.max(0, Math.min(targetElement.width, Math.round((windowX - targetElement.x) * 10) / 10)),
      y: Math.max(0, Math.min(targetElement.height, Math.round((windowY - targetElement.y) * 10) / 10)),
    };
    return point;
  }

  if (targetElement) {
    const name = lastingName(elements, targetElement.element);
    if (name.name) {
      const path = locate(elements, [name])[0];
      if (path) {
        const area = areaOf(path);
        if (area.width > 0 && area.height > 0) {
          const anchor: CursorAnchor = {
            type: name.type,
            name: name.name,
            ...(name.within !== undefined && { within: name.within }),
            nth: name.nth,
            rx: Math.max(0, Math.min(1, (pageX - area.x) / area.width)),
            ry: Math.max(0, Math.min(1, (pageY - area.y) / area.height)),
          };
          point.anchor = anchor;
        }
      }
    }
  }
  return point;
}

function findCanvasPath(elements: Element[], label: string, trail: Element[] = []): Element[] | undefined {
  for (const el of elements) {
    const next = [...trail, el];
    if (el.type === "Canvas" && el.props.label === label) return next;
    const inside = el.props.children ? findCanvasPath(el.props.children, label, next) : undefined;
    if (inside) return inside;
  }
  return undefined;
}

/**
 * Manages smooth 120 FPS spring interpolation and vector rendering for remote multiplayer cursors.
 * Runs completely post-layout so cursor updates incur zero JSX re-renders or layout passes.
 */
export class CursorOverlay {
  private readonly cursors = new Map<string, AnimatedCursor>();
  private lastStepAt = 0;

  /** Syncs target positions from `PresenceStore.rawPeers()` and resolves semantic anchors against current layout. */
  syncPeers(peers: Iterable<PeerPresence>, elements: Element[], areaOf: (path: Element[]) => Area): boolean {
    const activeIds = new Set<string>();
    let changed = false;

    for (const peer of peers) {
      if (!peer.cursor) continue;
      activeIds.add(peer.clientId);
      const projected = resolveCursorPoint(peer.cursor, elements, areaOf);
      const label = peerLabelOf(peer.clientId, peer.state);
      const color = peerColorOf(peer.clientId, peer.state?.color);
      const pressed = Boolean(peer.cursor.pressed);

      let entry = this.cursors.get(peer.clientId);
      if (!entry) {
        entry = {
          clientId: peer.clientId,
          x: projected.x,
          y: projected.y,
          vx: 0,
          vy: 0,
          targetX: projected.x,
          targetY: projected.y,
          label,
          color,
          pressed,
          initialized: true,
        };
        this.cursors.set(peer.clientId, entry);
        changed = true;
      } else {
        if (
          Math.abs(entry.targetX - projected.x) > 0.1 ||
          Math.abs(entry.targetY - projected.y) > 0.1 ||
          entry.label !== label ||
          entry.color !== color ||
          entry.pressed !== pressed
        ) {
          entry.targetX = projected.x;
          entry.targetY = projected.y;
          entry.label = label;
          entry.color = color;
          entry.pressed = pressed;
          changed = true;
        }
      }
    }

    for (const id of [...this.cursors.keys()]) {
      if (!activeIds.has(id)) {
        this.cursors.delete(id);
        changed = true;
      }
    }
    return changed;
  }

  /** True if any remote cursor is still interpolating toward its target (drives `window.animate(true)`). */
  get isMoving(): boolean {
    for (const c of this.cursors.values()) {
      if (Math.hypot(c.targetX - c.x, c.targetY - c.y) > SETTLE_EPSILON || Math.hypot(c.vx, c.vy) > 1) {
        return true;
      }
    }
    return false;
  }

  get count(): number {
    return this.cursors.size;
  }

  /** Advances critically damped spring physics for all remote cursors. Returns true if any moved. */
  step(nowMs: number): boolean {
    const dt = this.lastStepAt === 0 ? 1 / 60 : Math.min(0.05, Math.max(0.001, (nowMs - this.lastStepAt) / 1000));
    this.lastStepAt = nowMs;
    let moved = false;

    const exp = Math.exp(-OMEGA * dt);
    for (const c of this.cursors.values()) {
      const dx = c.x - c.targetX;
      const dy = c.y - c.targetY;
      if (Math.hypot(dx, dy) <= SETTLE_EPSILON && Math.hypot(c.vx, c.vy) <= 1) {
        if (c.x !== c.targetX || c.y !== c.targetY) {
          c.x = c.targetX;
          c.y = c.targetY;
          c.vx = 0;
          c.vy = 0;
          moved = true;
        }
        continue;
      }
      // Exact analytical critically damped spring integration (unconditionally stable at any FPS!)
      const nextX = c.targetX + (dx + (c.vx + OMEGA * dx) * dt) * exp;
      const nextVx = (c.vx - (c.vx + OMEGA * dx) * OMEGA * dt) * exp;
      const nextY = c.targetY + (dy + (c.vy + OMEGA * dy) * dt) * exp;
      const nextVy = (c.vy - (c.vy + OMEGA * dy) * OMEGA * dt) * exp;
      c.x = nextX;
      c.vx = nextVx;
      c.y = nextY;
      c.vy = nextVy;
      moved = true;
    }
    if (!this.isMoving) this.lastStepAt = 0;
    return moved;
  }

  /** Current interpolated cursor list (used by Web GPU-composited DOM cursor overlay). */
  all(): readonly AnimatedCursor[] {
    return [...this.cursors.values()];
  }

  /** Renders crisp native vector cursor arrows + name pills in page coordinates (Metal / D2D / Cairo). */
  shapes(look: Look, fromY: number, toY: number): Shape[] {
    if (this.cursors.size === 0) return [];
    const out: Shape[] = [];
    const badgeFontSize = look.textSize.xs;
    const badgeHeight = Math.round(badgeFontSize * 1.45) + 4;

    for (const c of this.cursors.values()) {
      if (c.y + 40 < fromY || c.y - 12 > toY) continue;
      const fill = look.color[c.color];
      const ink = look.color.onAccent;
      const x = Math.round(c.x);
      const y = Math.round(c.y);

      // Subtle press indicator halo when peer is dragging/clicking
      if (c.pressed) {
        const halo: Box = {
          x: x - 6,
          y: y - 6,
          width: 12,
          height: 12,
          radius: 6,
          color: look.tint[c.color].fill,
          border: fill,
          borderWidth: 1.5,
        };
        out.push(halo);
      }

      // Crisp Figma-style vector cursor arrow polygon with white/background contrast outline
      const arrow: Line = {
        x,
        y,
        width: 16,
        height: 18,
        points: [0, 0, 0, 15, 4.5, 11.5, 9.5, 16, 12, 14.5, 7, 10, 13, 9.5, 0, 0],
        stroke: 1.5,
        color: look.color.surface,
        fill,
      };
      out.push(arrow);

      // Name pill badge next to cursor tip
      const estTextWidth = Math.max(24, Math.round(c.label.length * badgeFontSize * 0.62));
      const pillW = estTextWidth + 12;
      const pillX = x + 13;
      const pillY = y + 14;
      const pill: Box = {
        x: pillX,
        y: pillY,
        width: pillW,
        height: badgeHeight,
        radius: Math.round(badgeHeight / 2),
        color: fill,
      };
      const text: TextLine = {
        x: pillX + 6,
        y: pillY + 2,
        text: c.label,
        size: badgeFontSize,
        bold: true,
        color: ink,
        width: estTextWidth,
        height: badgeHeight - 4,
      };
      out.push(pill, text);
    }
    return out;
  }
}

export { findControl };
