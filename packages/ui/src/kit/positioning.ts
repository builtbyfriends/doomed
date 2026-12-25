// Pure Floating-UI-style anchored placement pipeline (`flip` before `shift` with viewport clamping).
// Kept in a standalone zero-dependency module so Web bundles never pull in the native Canvas/Text Layout engine.
import type { Area, Size } from "@doomed/window";
import type { Placement } from "../feature";

export function computeAnchoredPosition(
  anchor: Area,
  floating: Size,
  viewport: Area,
  options: { placement?: Placement; offset?: number; flip?: boolean; shift?: boolean; padding?: number } = {},
): { x: number; y: number; placement: Placement } {
  const initial: Placement = options.placement ?? "bottom-start";
  const offset = options.offset ?? 6;
  const pad = options.padding ?? 8;
  const allowFlip = options.flip !== false;
  const allowShift = options.shift !== false;

  const coordsFor = (placement: Placement): { x: number; y: number } => {
    const [side, align] = placement.split("-") as [string, string | undefined];
    let x = anchor.x;
    let y = anchor.y;
    if (side === "bottom") {
      y = anchor.y + anchor.height + offset;
      x = align === "end" ? anchor.x + anchor.width - floating.width : align === "start" ? anchor.x : anchor.x + (anchor.width - floating.width) / 2;
    } else if (side === "top") {
      y = anchor.y - floating.height - offset;
      x = align === "end" ? anchor.x + anchor.width - floating.width : align === "start" ? anchor.x : anchor.x + (anchor.width - floating.width) / 2;
    } else if (side === "right") {
      x = anchor.x + anchor.width + offset;
      y = align === "start" ? anchor.y : anchor.y + (anchor.height - floating.height) / 2;
    } else {
      x = anchor.x - floating.width - offset;
      y = align === "start" ? anchor.y : anchor.y + (anchor.height - floating.height) / 2;
    }
    return { x: Math.round(x), y: Math.round(y) };
  };

  const primaryOverflow = (placement: Placement, pt: { x: number; y: number }): number => {
    const side = placement.split("-")[0]!;
    if (side === "bottom") return Math.max(0, pt.y + floating.height - (viewport.y + viewport.height - pad));
    if (side === "top") return Math.max(0, viewport.y + pad - pt.y);
    if (side === "right") return Math.max(0, pt.x + floating.width - (viewport.x + viewport.width - pad));
    return Math.max(0, viewport.x + pad - pt.x);
  };

  const oppositeOf = (placement: Placement): Placement => {
    const [side, align] = placement.split("-") as [string, string | undefined];
    const opp = side === "bottom" ? "top" : side === "top" ? "bottom" : side === "right" ? "left" : "right";
    return (align ? `${opp}-${align}` : opp) as Placement;
  };

  let placement = initial;
  let pt = coordsFor(placement);
  if (allowFlip) {
    const ov = primaryOverflow(placement, pt);
    if (ov > 0) {
      const alt = oppositeOf(placement);
      const altPt = coordsFor(alt);
      if (primaryOverflow(alt, altPt) < ov) {
        placement = alt;
        pt = altPt;
      }
    }
  }

  if (allowShift) {
    const minX = viewport.x + pad;
    const maxX = Math.max(minX, viewport.x + viewport.width - pad - floating.width);
    const minY = viewport.y + pad;
    const maxY = Math.max(minY, viewport.y + viewport.height - pad - floating.height);
    pt.x = Math.round(Math.max(minX, Math.min(maxX, pt.x)));
    pt.y = Math.round(Math.max(minY, Math.min(maxY, pt.y)));
  }

  return { x: pt.x, y: pt.y, placement };
}

/** How large a canvas is drawn in this much room. */
export const canvasScale = (wanted: number, room: number): number => (room > 0 && room < wanted ? room / wanted : 1);
