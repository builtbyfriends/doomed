// The parts of `Carousel` and `ImageCropper` that move a drawing behind a frame.
import { jsx } from "../../jsx-runtime";
import { type Drawing, Icon, type KeyEvent, type Node, Press, Stack } from "../feature";
import { number, optional, record, text } from "../fields";
import { projectDistance } from "../motion/gesture";
import { defineInteraction } from "./behaviors";
import { Pad, type PadPoint, type PadWheel } from "./pointer-controls";
import { Slider } from "./primitives";

export interface StripItem {
  id: string;
  label: string;
  /** Its shapes, when its top left is here. */
  draw: (x: number, y: number) => readonly Drawing[];
}

export interface StripProps {
  id: string;
  key?: string | number;
  label: string;
  items: readonly StripItem[];
  itemWidth: number;
  itemHeight: number;
  gap?: number;
  /** How wide the part that shows is. */
  width: number;
  /** What is before the buttons, such as a heading. */
  title?: Node;
  onSelect?: (id: string) => void;
}

/** How far it can scroll. The last item ends at the right edge. */
const stripEnd = ({ items, itemWidth, gap = 14, width }: StripProps) => Math.max(0, items.length * (itemWidth + gap) - gap - width);

/** Pictures next to each other that slide under the pointer, and stop with one at the start. */
export const Strip = /* @__PURE__ */ (() =>
  defineInteraction("strip", {
    description: "Row of pictures that slides with a drag, a flick or the arrows.",
    state: { at: number(0), to: number(0), grab: number(0), focus: text("") },
    transitions: {
      focus: (s, { part }: { part: string }) => {
        s.focus = part;
      },
      grab: (s, { x }: { x: number }) => {
        s.grab = x;
        s.to = s.at;
      },
      drag: (s, { x, end }: { x: number; end: number }) => {
        s.at = s.to = Math.max(0, Math.min(end, s.at + s.grab - x));
        s.grab = x;
      },
      go: (s, { to }: { to: number }) => {
        s.to = to;
      },
      glide: (s) => {
        s.at = Math.abs(s.to - s.at) < 0.5 ? s.to : s.at + (s.to - s.at) * 0.18;
      },
    },
    timers: { glide: { every: (s) => (s.at === s.to ? null : "frame"), send: "glide" } },
    view: (s, send, props: StripProps) => {
      const { id, label, items, itemWidth, itemHeight, gap = 14, width, title, onSelect } = props;
      const step = itemWidth + gap;
      const end = stripEnd(props);
      const snap = (x: number) => Math.max(0, Math.min(end, Math.round(x / step) * step));
      const { at, to } = s;
      const page = Math.max(1, Math.floor((width + gap) / step) - 1);
      const button = (name: string, icon: string, text: string, by: number, disabled: boolean) =>
        jsx(Press, { id: `${id}-${name}`, label: text, variant: "outline", radius: "full", compact: true, disabled, onPress: () => send.go({ to: snap(to + by * step) }), children: jsx(Icon, { name: icon, size: 16 }) });
      const shows = (index: number) => index * step - at > -itemWidth && index * step - at < width;
      return jsx(Stack, {
        gap: "sm",
        children: [
          jsx(Stack, {
            direction: "row",
            align: "center",
            start: title,
            end: jsx(Stack, { direction: "row", gap: "xs", children: [button("prev", "chevronLeft", `Previous in ${label}`, -page, to === 0), button("next", "chevronRight", `Next in ${label}`, page, to >= end)] }),
          }),
          jsx(Pad, {
            id,
            label,
            width,
            height: itemHeight,
            framed: true,
            shapes: items.flatMap((item, index) => (shows(index) ? item.draw(index * step - at, 0) : [])),
            parts: items.map((item, index) => ({ id: item.id, label: item.label, x: index * step - at, y: 0, width: itemWidth, height: itemHeight, radius: "md" as const })),
            activePart: items.find(({ id: item }, index) => item === s.focus && index * step >= to && index * step + itemWidth <= to + width)?.id ?? items[Math.min(items.length - 1, Math.ceil(to / step))]?.id,
            onStart: ({ x }: PadPoint) => send.grab({ x }),
            onMove: ({ x }: PadPoint) => send.drag({ x, end }),
            onEnd: ({ vx, dx, part }: PadPoint) => {
              if (Math.abs(dx) < 4 && part !== undefined) onSelect?.(part);
              else send.go({ to: snap(at - projectDistance(vx)) });
            },
            onPartPress: (part: string) => onSelect?.(part),
            onPartFocus: (part: string) => {
              send.focus({ part });
              const start = items.findIndex((item) => item.id === part) * step;
              if (start < to) send.go({ to: snap(start) });
              else if (start + itemWidth > to + width) send.go({ to: Math.min(end, Math.ceil((start + itemWidth - width) / step) * step) });
            },
            onWheel: ({ dx, dy }: PadWheel) => send.go({ to: Math.max(0, Math.min(end, to - dx - dy)) }),
          }),
        ],
      });
    },
  }))();

/** Which part of a picture is in the middle of the frame. */
export interface CropFrame {
  x: number;
  y: number;
  zoom: number;
  /** Quarter turns, clockwise. */
  turns: number;
}

export interface CropPicture {
  width: number;
  height: number;
  /** Draws the picture. `place` turns points of it (x, y, x, y, …) into points of the drawing, and `scale` is how large one of its units is. */
  draw: (place: (points: readonly number[]) => number[], scale: number) => readonly Drawing[];
}

const TURNS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

/** At zoom 1, the frame is as large as the shorter side of the picture. It never leaves the picture. */
function keptIn(frame: CropFrame, picture: CropPicture, limits: { min: number; max: number }): CropFrame {
  const zoom = Math.max(limits.min, Math.min(limits.max, frame.zoom));
  const reach = Math.min(picture.width, picture.height) / 2 / zoom;
  const within = (at: number, size: number) => Math.max(reach, Math.min(size - reach, at));
  return { turns: frame.turns, zoom, x: within(frame.x, picture.width), y: within(frame.y, picture.height) };
}

const pictureScale = (picture: CropPicture, frame: CropFrame, size: number) => (size / Math.min(picture.width, picture.height)) * frame.zoom;

export interface CropShapes {
  picture: CropPicture;
  /** Without one, the middle of the picture. */
  frame?: CropFrame | null;
  width: number;
  height: number;
  /** The width of the frame. */
  size: number;
  round?: boolean;
  /** What covers the rest. */
  cover?: number | "surface" | "surfaceLow" | "background";
  alpha?: number;
}

/** The picture in its frame, such as for a preview of the avatar on a `Canvas`. */
export function cropShapes({ picture, frame, width, height, size, round = true, cover = "surface", alpha = 1 }: CropShapes): Drawing[] {
  const at = frame ?? { x: picture.width / 2, y: picture.height / 2, zoom: 1, turns: 0 };
  const scale = pictureScale(picture, at, size);
  const [cos, sin] = TURNS[at.turns % 4]!;
  const place = (points: readonly number[]) => {
    const placed: number[] = [];
    for (let i = 0; i < points.length; i += 2) {
      const [x, y] = [(points[i]! - at.x) * scale, (points[i + 1]! - at.y) * scale];
      placed.push(width / 2 + x * cos - y * sin, height / 2 + x * sin + y * cos);
    }
    return placed;
  };
  // One shape around the frame. A seam at the left joins its outside to the hole.
  const half = size / 2;
  const hole = round
    ? Array.from({ length: 65 }, (_, i) => [width / 2 - Math.cos((i / 32) * Math.PI) * half, height / 2 + Math.sin((i / 32) * Math.PI) * half]).flat()
    : [-1, 0, -1, 1, 1, 1, 1, -1, -1, -1, -1, 0].map((side, i) => (i % 2 ? height : width) / 2 + side * half);
  const around: Drawing = { points: [0, height / 2, 0, 0, width, 0, width, height, 0, height, 0, height / 2, ...hole], stroke: 0, color: cover, fill: cover, alpha };
  return [...picture.draw(place, scale), around];
}

export interface FrameCropperProps {
  id: string;
  key?: string | number;
  label: string;
  image: CropPicture;
  width?: number;
  height?: number;
  minZoom?: number;
  maxZoom?: number;
  /** A round frame, for an avatar. */
  round?: boolean;
  /** Where the frame is. Without it, the cropper remembers that. */
  frame?: CropFrame | null;
  onFrameChange?: (frame: CropFrame) => void;
  /** Only the picture, for a screen that has its own zoom and turn controls. */
  bare?: boolean;
}

const SHADE = 0x14100d;

/** A picture that moves, zooms and turns behind a frame. */
export const FrameCropper = /* @__PURE__ */ (() =>
  defineInteraction("frame-cropper", {
    description: "Picture that moves, zooms and turns behind a frame.",
    state: { frame: optional(record({ x: number(0), y: number(0), zoom: number(1), turns: number(0) })), grabX: number(0), grabY: number(0) },
    transitions: {
      grab: (s, { x, y }: { x: number; y: number }) => {
        s.grabX = x;
        s.grabY = y;
      },
      set: (s, { frame }: { frame: CropFrame }) => {
        s.frame = frame;
      },
    },
    view: (s, send, props: FrameCropperProps) => {
      const { id, label, image, width = 330, height = 200, minZoom = 1, maxZoom = 4, round = false, bare = false } = props;
      const limits = { min: minZoom, max: maxZoom };
      const size = Math.min(width, height) - 24;
      const at = keptIn(props.frame ?? s.frame ?? { x: image.width / 2, y: image.height / 2, zoom: 1, turns: 0 }, image, limits);
      const [cos, sin] = TURNS[at.turns % 4]!;
      const change = (next: Partial<CropFrame>) => {
        const frame = keptIn({ ...at, ...next }, image, limits);
        send.set({ frame });
        props.onFrameChange?.(frame);
      };
      const move = (dx: number, dy: number) => {
        const scale = pictureScale(image, at, size);
        change({ x: at.x - (dx * cos + dy * sin) / scale, y: at.y - (dy * cos - dx * sin) / scale });
      };
      const ring = round
        ? Array.from({ length: 65 }, (_, i) => [width / 2 + Math.cos((i / 32) * Math.PI) * (size / 2), height / 2 + Math.sin((i / 32) * Math.PI) * (size / 2)]).flat()
        : [-1, -1, 1, -1, 1, 1, -1, 1, -1, -1].map((side, i) => (i % 2 ? height : width) / 2 + (side * size) / 2);
      return jsx(Stack, {
        gap: "sm",
        children: [
          jsx(Pad, {
            id,
            label,
            width,
            height,
            framed: true,
            shapes: [...cropShapes({ picture: image, frame: at, width, height, size, round, cover: SHADE, alpha: 0.62 }), { points: ring, stroke: 1.5, color: 0xffffff }],
            onStart: ({ x, y }: PadPoint) => send.grab({ x, y }),
            onMove: ({ x, y }: PadPoint) => {
              move(x - s.grabX, y - s.grabY);
              send.grab({ x, y });
            },
            onWheel: ({ dx, dy, zoom }: PadWheel) => (zoom === 1 ? move(dx, dy) : change({ zoom: at.zoom * zoom })),
            onKey: (e: KeyEvent) => {
              const by = e.shift ? 24 : 8;
              const step = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
              if (step) move(step[0]!, step[1]!);
              else if (e.key === "+" || e.key === "=") change({ zoom: at.zoom + 0.2 });
              else if (e.key === "-") change({ zoom: at.zoom - 0.2 });
              else return;
              return true;
            },
          }),
          !bare && jsx(Stack, {
            direction: "row",
            gap: "sm",
            align: "center",
            children: [
              jsx(Slider, { id: `${id}-zoom`, label: "Zoom", min: minZoom, max: maxZoom, step: 0.1, width: Math.min(180, width - 60), value: at.zoom, format: (zoom: number) => `${zoom.toFixed(1)}×`, onChange: (zoom: number) => change({ zoom }) }),
              jsx(Press, { id: `${id}-turn`, label: "Rotate", variant: "outline", compact: true, onPress: () => change({ turns: (at.turns + 1) % 4 }), children: jsx(Icon, { name: "refresh", size: 16 }) }),
            ],
          }),
        ],
      });
    },
  }))();
