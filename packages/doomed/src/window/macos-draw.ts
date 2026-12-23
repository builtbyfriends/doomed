// Draws text and boxes with CoreGraphics.
import { dlopen, toArrayBuffer, type Pointer } from "bun:ffi";
import { reaches } from "./changes";
import { drawLines } from "./macos-text";
import { getClass, kept, loadFramework, message, nsString, selector, type ObjectPointer, withAutoreleasePool } from "./objc";
import type { Area, Box, Line, Shape, Size, TextLine } from ".";

loadFramework("AppKit", "NSBeep");

const { symbols: graphics } = dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", {
  CGBitmapContextCreate: { args: ["ptr", "u64", "u64", "u64", "u64", "ptr", "u32"], returns: "ptr" },
  CGBitmapContextCreateImage: { args: ["ptr"], returns: "ptr" },
  CGColorSpaceCreateWithName: { args: ["ptr"], returns: "ptr" },
  CGContextRelease: { args: ["ptr"], returns: "void" },
  CGImageRelease: { args: ["ptr"], returns: "void" },
  CGContextSaveGState: { args: ["ptr"], returns: "void" },
  CGContextRestoreGState: { args: ["ptr"], returns: "void" },
  CGContextTranslateCTM: { args: ["ptr", "f64", "f64"], returns: "void" },
  CGContextScaleCTM: { args: ["ptr", "f64", "f64"], returns: "void" },
  CGContextSetTextPosition: { args: ["ptr", "f64", "f64"], returns: "void" },
  CGContextBeginPath: { args: ["ptr"], returns: "void" },
  CGContextMoveToPoint: { args: ["ptr", "f64", "f64"], returns: "void" },
  CGContextAddArcToPoint: { args: ["ptr", "f64", "f64", "f64", "f64", "f64"], returns: "void" },
  CGContextAddLineToPoint: { args: ["ptr", "f64", "f64"], returns: "void" },
  CGContextClosePath: { args: ["ptr"], returns: "void" },
  CGContextFillPath: { args: ["ptr"], returns: "void" },
  CGContextStrokePath: { args: ["ptr"], returns: "void" },
  CGContextDrawPath: { args: ["ptr", "i32"], returns: "void" },
  CGContextAddLines: { args: ["ptr", "ptr", "u64"], returns: "void" },
  CGContextSetLineWidth: { args: ["ptr", "f64"], returns: "void" },
  CGContextSetLineCap: { args: ["ptr", "i32"], returns: "void" },
  CGContextSetLineJoin: { args: ["ptr", "i32"], returns: "void" },
  CGContextSetStrokeColorWithColor: { args: ["ptr", "ptr"], returns: "void" },
  CGContextClip: { args: ["ptr"], returns: "void" },
  CGContextSetFillColorWithColor: { args: ["ptr", "ptr"], returns: "void" },
});

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getObject = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });
const getColor = message({ args: ["ptr", "ptr", "f64", "f64", "f64", "f64"], returns: "ptr" });
const getLength = message({ args: ["ptr", "ptr"], returns: "u64" });
const imageData = message({ args: ["ptr", "ptr", "u64", "ptr"], returns: "ptr" });

// Values from the CoreGraphics and AppKit headers.
const ALPHA_NONE_SKIP_FIRST = 6;
const BYTE_ORDER_32_LITTLE = 2 << 12;
const ROUND = 1;
const FILL_AND_STROKE = 3;
const FILE_TYPE_PNG = 4n;
const SCREENSHOT_SCALE = 2;

export const nsColor = kept((rgb: number) => {
  const channel = (shift: number) => ((rgb >> shift) & 0xff) / 255;
  return getColor(getClass("NSColor"), selector("colorWithSRGBRed:green:blue:alpha:"), channel(16), channel(8), channel(0), 1)!;
});

const colorSpaces = kept((name: string) => graphics.CGColorSpaceCreateWithName(nsString(name))!);
export const srgb = (): ObjectPointer => colorSpaces("kCGColorSpaceSRGB");

/** For drawing into pixels, measured in logical pixels from the top left. */
export function bitmapContext(pixels: Pointer | Uint8Array, width: number, height: number, bytesPerRow: number, scale: number): ObjectPointer {
  const context = graphics.CGBitmapContextCreate(pixels, width, height, 8, bytesPerRow, srgb(), ALPHA_NONE_SKIP_FIRST | BYTE_ORDER_32_LITTLE);
  if (!context) throw new Error(`Could not draw into a picture of ${width} by ${height}`);
  graphics.CGContextTranslateCTM(context, 0, height);
  graphics.CGContextScaleCTM(context, scale, -scale);
  return context;
}

export const releaseContext = (context: ObjectPointer): void => graphics.CGContextRelease(context);

function addPath(context: ObjectPointer, x: number, y: number, width: number, height: number, radius: number): void {
  const [right, bottom] = [x + width, y + height];
  const corner = Math.max(0, Math.min(radius, width / 2, height / 2));
  graphics.CGContextBeginPath(context);
  if (corner === 0) {
    // CoreGraphics is much faster when it sees that this is a rectangle.
    graphics.CGContextMoveToPoint(context, x, y);
    graphics.CGContextAddLineToPoint(context, right, y);
    graphics.CGContextAddLineToPoint(context, right, bottom);
    graphics.CGContextAddLineToPoint(context, x, bottom);
    return graphics.CGContextClosePath(context);
  }
  graphics.CGContextMoveToPoint(context, x + width / 2, y);
  graphics.CGContextAddArcToPoint(context, right, y, right, bottom, corner);
  graphics.CGContextAddArcToPoint(context, right, bottom, x, bottom, corner);
  graphics.CGContextAddArcToPoint(context, x, bottom, x, y, corner);
  graphics.CGContextAddArcToPoint(context, x, y, right, y, corner);
  graphics.CGContextClosePath(context);
}

function fill(context: ObjectPointer, x: number, y: number, width: number, height: number, radius: number, color: number): void {
  if (width <= 0 || height <= 0) return;
  addPath(context, x, y, width, height, radius);
  graphics.CGContextSetFillColorWithColor(context, get(nsColor(color), selector("CGColor")));
  graphics.CGContextFillPath(context);
}

function drawBox(context: ObjectPointer, { x, y, width, height, color, radius = 0, border, borderWidth = 1 }: Box, scale: number): void {
  if (border === undefined && radius === 0) {
    // To the closest pixels of the display. A caret is where its letter is, and would be blurred between two pixels.
    const [left, top, right, bottom] = [x, y, x + width, y + height].map((value) => Math.round(value * scale) / scale) as [number, number, number, number];
    return fill(context, left, top, right - left, bottom - top, 0, color);
  }
  if (border === undefined) return fill(context, x, y, width, height, radius, color);
  fill(context, x, y, width, height, radius, border);
  fill(context, x + borderWidth, y + borderWidth, width - 2 * borderWidth, height - 2 * borderWidth, radius - borderWidth, color);
}

/** The points of a line, for CoreGraphics. */
let corners = new Float64Array(64);

function drawLine(context: ObjectPointer, line: Line): void {
  const { x, y, points, stroke, color, fill, clip } = line;
  // A drawing can have thousands of lines, and most don't reach its edges.
  const isCut = clip && (x < clip.x || y < clip.y || x + line.width > clip.x + clip.width || y + line.height > clip.y + clip.height);
  if (isCut) {
    graphics.CGContextSaveGState(context);
    addPath(context, clip.x, clip.y, clip.width, clip.height, 0);
    graphics.CGContextClip(context);
  }
  // One point is a line to itself, which shows as a dot.
  const count = Math.max(4, points.length);
  if (corners.length < count) corners = new Float64Array(2 * count);
  for (let index = 0; index < count; index++) corners[index] = points[index % points.length]! + (index % 2 === 0 ? x : y);
  graphics.CGContextBeginPath(context);
  graphics.CGContextAddLines(context, corners, count / 2);
  graphics.CGContextSetLineWidth(context, stroke);
  graphics.CGContextSetLineCap(context, ROUND);
  graphics.CGContextSetLineJoin(context, ROUND);
  graphics.CGContextSetStrokeColorWithColor(context, get(nsColor(color), selector("CGColor")));
  if (fill === undefined) graphics.CGContextStrokePath(context);
  else {
    graphics.CGContextSetFillColorWithColor(context, get(nsColor(fill), selector("CGColor")));
    graphics.CGContextDrawPath(context, FILL_AND_STROKE);
  }
  if (isCut) graphics.CGContextRestoreGState(context);
}

function drawText(context: ObjectPointer, { x, y, text, size, bold, color, clip }: TextLine): void {
  graphics.CGContextSaveGState(context);
  if (clip) {
    addPath(context, clip.x, clip.y, clip.width, clip.height, 0);
    graphics.CGContextClip(context);
  }
  graphics.CGContextSetFillColorWithColor(context, get(nsColor(color), selector("CGColor")));
  drawLines(context, text, size, bold, (down, draw) => {
    graphics.CGContextSaveGState(context);
    graphics.CGContextTranslateCTM(context, x, y + down);
    // Letters stand on their line, so for them up is up.
    graphics.CGContextScaleCTM(context, 1, -1);
    graphics.CGContextSetTextPosition(context, 0, 0);
    draw();
    graphics.CGContextRestoreGState(context);
  });
  graphics.CGContextRestoreGState(context);
}

/** Draws lines that are next to each other in the order of a picture. Returns false if it doesn't, and then the CPU does. */
export type DrawLines = (lines: Line[], area: Area) => boolean;

/** Draws one part of a picture again, from the background up. `scale` is how many pixels of the display one of ours has. */
export function drawArea(context: ObjectPointer, shapes: Shape[], area: Area, background: number, scale: number, drawMany?: DrawLines): void {
  // To whole pixels, because half a pixel would mix with what was there.
  const [x, y] = [Math.floor(area.x), Math.floor(area.y)];
  const whole = { x, y, width: Math.ceil(area.x + area.width) - x, height: Math.ceil(area.y + area.height) - y };
  graphics.CGContextSaveGState(context);
  addPath(context, whole.x, whole.y, whole.width, whole.height, 0);
  graphics.CGContextClip(context);
  fill(context, whole.x, whole.y, whole.width, whole.height, 0, background);
  let lines: Line[] = [];
  const finishLines = () => {
    if (lines.length === 0) return;
    if (!drawMany?.(lines, whole)) for (const line of lines) drawLine(context, line);
    lines = [];
  };
  for (const shape of shapes) {
    if (!reaches(shape, whole)) continue;
    if ("points" in shape) {
      lines.push(shape);
      continue;
    }
    finishLines();
    if ("text" in shape) drawText(context, shape);
    else drawBox(context, shape, scale);
  }
  finishLines();
  graphics.CGContextRestoreGState(context);
}

/** A picture of shapes, without a window. */
export function shapesToPng(shapes: Shape[], size: Size, background: number): Uint8Array {
  return withAutoreleasePool(() => {
    const [width, height] = [Math.ceil(size.width * SCREENSHOT_SCALE), Math.ceil(size.height * SCREENSHOT_SCALE)];
    const pixels = new Uint8Array(width * height * 4);
    const context = bitmapContext(pixels, width, height, width * 4, SCREENSHOT_SCALE);
    drawArea(context, shapes, { x: 0, y: 0, ...size }, background, SCREENSHOT_SCALE);
    const image = graphics.CGBitmapContextCreateImage(context);
    const bitmap = getObject(get(getClass("NSBitmapImageRep"), selector("alloc")), selector("initWithCGImage:"), image);
    const png = imageData(bitmap, selector("representationUsingType:properties:"), FILE_TYPE_PNG, get(getClass("NSDictionary"), selector("dictionary")));
    const bytes = new Uint8Array(toArrayBuffer(get(png, selector("bytes")) as Pointer, 0, Number(getLength(png, selector("length")))).slice(0));
    get(bitmap, selector("autorelease"));
    graphics.CGImageRelease(image);
    releaseContext(context);
    return bytes;
  });
}
