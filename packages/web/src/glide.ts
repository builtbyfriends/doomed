// Moves elements in the browser as the native window does: what is dragged follows the pointer, and what changes place glides there.
import { stepSpring } from "@doomed/ui/motion";
import type { Look } from "@doomed/protocol/tokens";

interface Movable {
  style: Record<string, string>;
  parentNode: unknown;
  /** False once the page doesn't have it anymore. */
  isConnected?: boolean;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
}

interface Place {
  x: number;
  y: number;
}

interface Moving extends Place {
  /** Pixels per second. */
  vx: number;
  vy: number;
  held: boolean;
}

/** Beyond this, reading where everything is takes too long for each change. */
const MAX_GLIDERS = 300;

export interface Glide {
  /** This element glides when its place changes. */
  add(node: Movable): void;
  remove(node: Movable): void;
  /** Runs a change of the page, and lets what it moved glide from where it was. */
  around(change: () => void): void;
  /** Where the page has an element, without how far it's moved. */
  placeOf(node: Movable): Place;
  hold(node: Movable, dx: number, dy: number): void;
  /** Springs to its place, and starts at this speed (pixels per second). */
  release(node: Movable, vx: number, vy: number): void;
  /** Forgets everything in this element. */
  forget(root: unknown): void;
}

export function createGlide(options: { look(): Look; reduced(): boolean; frame(run: () => void): number; cancel(id: number): void; now(): number }): Glide {
  const gliders = new Set<Movable>();
  const moving = new Map<Movable, Moving>();
  let frame: number | undefined;
  let last = 0;

  const show = (node: Movable, at: Moving | undefined) => {
    node.style.transform = at && (at.x !== 0 || at.y !== 0) ? `translate(${at.x}px, ${at.y}px)` : "";
    node.style.zIndex = at?.held ? "5" : at ? "1" : "";
    node.style.position = at ? "relative" : "";
  };

  /** Also counts what moves around the element. */
  const movedBy = (node: Movable): Place => {
    let [x, y] = [0, 0];
    for (let at = node as Movable | null; at; at = at.parentNode as Movable | null) {
      const own = moving.get(at);
      if (own) [x, y] = [x + own.x, y + own.y];
    }
    return { x, y };
  };

  const placeOf = (node: Movable): Place => {
    const { left, top } = node.getBoundingClientRect();
    const moved = movedBy(node);
    return { x: left - moved.x, y: top - moved.y };
  };

  const step = () => {
    frame = undefined;
    const now = options.now();
    const elapsed = Math.min(64, now - last);
    last = now;
    const { stiffness, damping } = options.look().spring.spatial;
    for (const [node, at] of moving) {
      if (at.held) continue;
      const x = stepSpring(at.x, at.vx, 0, elapsed, stiffness, damping, 0.25, 1.5);
      const y = stepSpring(at.y, at.vy, 0, elapsed, stiffness, damping, 0.25, 1.5);
      if (x.done && y.done) {
        moving.delete(node);
        show(node, undefined);
      } else {
        Object.assign(at, { x: x.value, vx: x.velocity, y: y.value, vy: y.velocity });
        show(node, at);
      }
    }
    run();
  };

  const isIn = (node: Movable, root: unknown): boolean => {
    for (let at: unknown = node; at; at = (at as Movable).parentNode) if (at === root) return true;
    return false;
  };

  const run = () => {
    if (frame !== undefined || ![...moving.values()].some(({ held }) => !held)) return;
    frame = options.frame(step);
  };

  const start = (node: Movable, at: Moving) => {
    if (moving.size === 0 || frame === undefined) last = options.now();
    moving.set(node, at);
    show(node, at);
    run();
  };

  return {
    add: (node) => void gliders.add(node),
    remove(node) {
      gliders.delete(node);
      if (moving.delete(node)) show(node, undefined);
    },
    placeOf,
    around(change) {
      for (const node of gliders) {
        if (node.isConnected !== false) continue;
        gliders.delete(node);
        moving.delete(node);
      }
      if (gliders.size === 0 || gliders.size > MAX_GLIDERS || options.reduced()) return change();
      const before = new Map([...gliders].map((node) => [node, placeOf(node)]));
      // What is in something else that glides must only glide by its own change.
      const inside = (node: Movable, places: Map<Movable, Place>): Place | undefined => {
        for (let at = node.parentNode as Movable | null; at; at = at.parentNode as Movable | null) if (places.has(at)) return places.get(at);
        return undefined;
      };
      const parents = new Map([...before.keys()].map((node) => [node, inside(node, before)]));
      change();
      const after = new Map([...gliders].filter((node) => before.has(node)).map((node) => [node, placeOf(node)]));
      for (const [node, place] of after) {
        if (moving.get(node)?.held) continue;
        const old = before.get(node)!;
        const [oldParent, parent] = [parents.get(node), inside(node, after)];
        const dx = old.x - place.x - (oldParent && parent ? oldParent.x - parent.x : 0);
        const dy = old.y - place.y - (oldParent && parent ? oldParent.y - parent.y : 0);
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
        const at = moving.get(node) ?? { x: 0, y: 0, vx: 0, vy: 0, held: false };
        start(node, { ...at, x: at.x + dx, y: at.y + dy });
      }
    },
    hold(node, dx, dy) {
      const at = { x: dx, y: dy, vx: 0, vy: 0, held: true };
      moving.set(node, at);
      show(node, at);
    },
    release(node, vx, vy) {
      const at = moving.get(node);
      if (!at) return;
      if (options.reduced()) {
        moving.delete(node);
        show(node, undefined);
      } else start(node, { ...at, vx, vy, held: false });
    },
    forget(root) {
      for (const node of [...gliders, ...moving.keys()]) {
        if (!isIn(node, root)) continue;
        gliders.delete(node);
        if (moving.delete(node)) show(node, undefined);
      }
      if (moving.size > 0 || frame === undefined) return;
      options.cancel(frame);
      frame = undefined;
    },
  };
}
