// Draws text, boxes, lines, and packed batches with CoreGraphics.
import { existsSync, readFileSync } from "node:fs";
import { dlopen, toArrayBuffer, type Pointer } from "bun:ffi";
import { reaches } from "../changes";
import { isSameRound } from "../clip";
import { arrivedImage } from "../remote";
import { drawLines } from "./text";
import { getClass, kept, loadFramework, message, nsString, selector, type ObjectPointer, withAutoreleasePool } from "../objc";
import type { ShmHost } from "../shm";
import type { Area, BatchShape, Box, BoxGradient, Clip, ImageShape, Line, Shape, Size, TextLine } from "..";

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
  CGContextAddArc: { args: ["ptr", "f64", "f64", "f64", "f64", "f64", "i32"], returns: "void" },
  CGContextAddArcToPoint: { args: ["ptr", "f64", "f64", "f64", "f64", "f64"], returns: "void" },
  CGContextAddLineToPoint: { args: ["ptr", "f64", "f64"], returns: "void" },
  CGContextClosePath: { args: ["ptr"], returns: "void" },
  CGContextSetBlendMode: { args: ["ptr", "i32"], returns: "void" },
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
  CGContextSetShadowWithColor: { args: ["ptr", "f64", "f64", "f64", "ptr"], returns: "void" },
  CGGradientCreateWithColorComponents: { args: ["ptr", "ptr", "ptr", "u64"], returns: "ptr" },
  CGGradientRelease: { args: ["ptr"], returns: "void" },
  CGContextDrawLinearGradient: { args: ["ptr", "ptr", "f64", "f64", "f64", "f64", "u32"], returns: "void" },
  CGContextDrawRadialGradient: { args: ["ptr", "ptr", "f64", "f64", "f64", "f64", "f64", "f64", "u32"], returns: "void" },
  CGContextSetAlpha: { args: ["ptr", "f64"], returns: "void" },
  CGContextBeginTransparencyLayer: { args: ["ptr", "ptr"], returns: "void" },
  CGContextEndTransparencyLayer: { args: ["ptr"], returns: "void" },
  CGContextSetInterpolationQuality: { args: ["ptr", "i32"], returns: "void" },
  CGContextDrawImage: { args: ["ptr", "f64", "f64", "f64", "f64", "ptr"], returns: "void" },
  CGImageGetWidth: { args: ["ptr"], returns: "u64" },
  CGImageGetHeight: { args: ["ptr"], returns: "u64" },
});

let imageIOSymbols:
  | {
      CGImageDestinationCreateWithData: (data: any, type: any, count: bigint, options: any) => Pointer | null;
      CGImageDestinationSetProperties: (dest: any, props: any) => void;
      CGImageDestinationAddImage: (dest: any, image: any, props: any) => void;
      CGImageDestinationFinalize: (dest: any) => boolean;
      CGImageSourceCreateWithData: (data: any, options: any) => Pointer | null;
      CGImageSourceCreateImageAtIndex: (source: any, index: bigint, options: any) => Pointer | null;
    }
  | undefined;

function getImageIO() {
  if (!imageIOSymbols) {
    imageIOSymbols = dlopen("/System/Library/Frameworks/ImageIO.framework/ImageIO", {
      CGImageDestinationCreateWithData: { args: ["ptr", "ptr", "u64", "ptr"], returns: "ptr" },
      CGImageDestinationSetProperties: { args: ["ptr", "ptr"], returns: "void" },
      CGImageDestinationAddImage: { args: ["ptr", "ptr", "ptr"], returns: "void" },
      CGImageDestinationFinalize: { args: ["ptr"], returns: "bool" },
      CGImageSourceCreateWithData: { args: ["ptr", "ptr"], returns: "ptr" },
      CGImageSourceCreateImageAtIndex: { args: ["ptr", "u64", "ptr"], returns: "ptr" },
    }).symbols as unknown as NonNullable<typeof imageIOSymbols>;
  }
  return imageIOSymbols;
}

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getObject = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });
const getColor = message({ args: ["ptr", "ptr", "f64", "f64", "f64", "f64"], returns: "ptr" });
const getLength = message({ args: ["ptr", "ptr"], returns: "u64" });
const imageData = message({ args: ["ptr", "ptr", "u64", "ptr"], returns: "ptr" });

// Values from the CoreGraphics and AppKit headers.
const ALPHA_PREMULTIPLIED_FIRST = 2;
const ALPHA_NONE_SKIP_FIRST = 6;
const BYTE_ORDER_32_LITTLE = 2 << 12;
const ROUND = 1;
const BLEND_DESTINATION_OUT = 23;
const FILL_AND_STROKE = 3;
const INTERPOLATION_HIGH = 3;
const FILE_TYPE_JPEG = 3n;
const FILE_TYPE_PNG = 4n;
const SCREENSHOT_SCALE = 2;
const TWO_PI = Math.PI * 2;

export const nsColor = kept((rgb: number) => {
  const channel = (shift: number) => ((rgb >> shift) & 0xff) / 255;
  return getColor(getClass("NSColor"), selector("colorWithSRGBRed:green:blue:alpha:"), channel(16), channel(8), channel(0), 1)!;
});

/** Cached CGColorRef so drawing never repeats `objc_msgSend(nsColor, "CGColor")`. */
const cgColor = kept((rgb: number) => get(nsColor(rgb), selector("CGColor"))!);

const shadowCgColor = kept((alpha: number) => {
  const ns = getColor(getClass("NSColor"), selector("colorWithSRGBRed:green:blue:alpha:"), 0, 0, 0, alpha)!;
  return get(ns, selector("CGColor"))!;
});

/** Where each shadow is, in logical pixels. The blur is twice the standard deviation, as in CoreGraphics. */
export const SHADOW_SPEC = {
  sm: { dy: 1, blur: 3, alpha: 0.09 },
  md: { dy: 4, blur: 12, alpha: 0.12 },
  lg: { dy: 10, blur: 26, alpha: 0.18 },
} as const;

const colorSpaces = kept((name: string) => graphics.CGColorSpaceCreateWithName(nsString(name))!);
export const srgb = (): ObjectPointer => colorSpaces("kCGColorSpaceSRGB");

/** For drawing into pixels, measured in logical pixels from the top left. */
export function bitmapContext(pixels: Pointer | Uint8Array, width: number, height: number, bytesPerRow: number, scale: number, isClear = false): ObjectPointer {
  const context = graphics.CGBitmapContextCreate(pixels, width, height, 8, bytesPerRow, srgb(), (isClear ? ALPHA_PREMULTIPLIED_FIRST : ALPHA_NONE_SKIP_FIRST) | BYTE_ORDER_32_LITTLE);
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

/** Everything after this only shows in an area, until the graphics state is restored. */
function cut(context: ObjectPointer, clip: Clip): void {
  addPath(context, clip.x, clip.y, clip.width, clip.height, 0);
  graphics.CGContextClip(context);
  if (!clip.round) return;
  addPath(context, clip.round.x, clip.round.y, clip.round.width, clip.round.height, clip.round.radius);
  graphics.CGContextClip(context);
}

function fill(context: ObjectPointer, x: number, y: number, width: number, height: number, radius: number, color: number): void {
  if (width <= 0 || height <= 0) return;
  addPath(context, x, y, width, height, radius);
  graphics.CGContextSetFillColorWithColor(context, cgColor(color));
  graphics.CGContextFillPath(context);
}

const BEFORE_AND_AFTER = 3; // kCGGradientDrawsBeforeStartLocation | kCGGradientDrawsAfterEndLocation

/** Fills a rounded box with the colors from `color` to the other one. The numbers are the same as in the shader of gpu.ts. */
function fillGradient(context: ObjectPointer, x: number, y: number, width: number, height: number, radius: number, color: number, { to, toAlpha = 1, angle = 180, radial }: BoxGradient): void {
  if (width <= 0 || height <= 0) return;
  const channels = (rgb: number, alpha: number) => [((rgb >> 16) & 0xff) / 255, ((rgb >> 8) & 0xff) / 255, (rgb & 0xff) / 255, alpha];
  // CoreGraphics mixes colors before it fades them, so a color that fades away has to stay the same color.
  const components = new Float64Array([...channels(color, 1), ...channels(toAlpha <= 0 ? color : to, toAlpha)]);
  const gradient = graphics.CGGradientCreateWithColorComponents(srgb(), components, null, 2n)!;
  graphics.CGContextSaveGState(context);
  addPath(context, x, y, width, height, radius);
  graphics.CGContextClip(context);
  const [cx, cy] = [x + width / 2, y + height / 2];
  if (radial) graphics.CGContextDrawRadialGradient(context, gradient, cx, cy, 0, cx, cy, Math.max(width, height) / 2, BEFORE_AND_AFTER);
  else {
    const turn = (angle * Math.PI) / 180;
    const [dx, dy] = [Math.sin(turn), -Math.cos(turn)];
    const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
    graphics.CGContextDrawLinearGradient(context, gradient, cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half, BEFORE_AND_AFTER);
  }
  graphics.CGContextRestoreGState(context);
  graphics.CGGradientRelease(gradient);
}

function drawBox(context: ObjectPointer, { x, y, width, height, color, radius = 0, border, borderWidth = 1, shadow, alpha = 1, clip, gradient, cuts }: Box, scale: number): void {
  if (alpha <= 0.001) return;
  const isTranslucent = alpha < 0.999;
  const needLayer = isTranslucent && border !== undefined;
  const needState = isTranslucent || clip !== undefined || cuts === true;
  if (needState) {
    graphics.CGContextSaveGState(context);
    if (clip) {
      cut(context, clip);
    }
    if (cuts) graphics.CGContextSetBlendMode(context, BLEND_DESTINATION_OUT);
    if (isTranslucent) graphics.CGContextSetAlpha(context, alpha);
    if (needLayer) graphics.CGContextBeginTransparencyLayer(context, null);
  }
  if (gradient) {
    const line = border === undefined ? 0 : borderWidth;
    // The border goes under the whole box, so a gradient that fades away shows it. That's a box with both, which is rare.
    drawBox(context, { x, y, width, height, color: border ?? color, radius, ...(shadow && { shadow }), ...(!shadow && border === undefined && { alpha: 0 }) }, scale);
    fillGradient(context, x + line, y + line, width - 2 * line, height - 2 * line, radius - line, color, gradient);
  } else if (shadow) {
    const spec = SHADOW_SPEC[shadow];
    graphics.CGContextSaveGState(context);
    graphics.CGContextSetShadowWithColor(context, 0, -spec.dy * scale, spec.blur * scale, shadowCgColor(spec.alpha));
    fill(context, x, y, width, height, radius, border ?? color);
    graphics.CGContextRestoreGState(context);
    if (border !== undefined) {
      fill(context, x + borderWidth, y + borderWidth, width - 2 * borderWidth, height - 2 * borderWidth, radius - borderWidth, color);
    }
  } else if (border === undefined && radius === 0) {
    const [left, top, right, bottom] = [x, y, x + width, y + height].map((value) => Math.round(value * scale) / scale) as [number, number, number, number];
    fill(context, left, top, right - left, bottom - top, 0, color);
  } else if (border === undefined) {
    fill(context, x, y, width, height, radius, color);
  } else {
    fill(context, x, y, width, height, radius, border);
    fill(context, x + borderWidth, y + borderWidth, width - 2 * borderWidth, height - 2 * borderWidth, radius - borderWidth, color);
  }
  if (needLayer) graphics.CGContextEndTransparencyLayer(context);
  if (needState) graphics.CGContextRestoreGState(context);
}

/** The points of a line, for CoreGraphics. */
let corners = new Float64Array(64);

function drawLine(context: ObjectPointer, line: Line): void {
  const { x, y, points, stroke, color, fill: fillColor, alpha = 1, clip } = line;
  if (alpha <= 0.001) return;
  const isCut = clip && (clip.round || x < clip.x || y < clip.y || x + line.width > clip.x + clip.width || y + line.height > clip.y + clip.height);
  const needState = isCut || alpha < 0.999;
  if (needState) {
    graphics.CGContextSaveGState(context);
    if (isCut && clip) {
      cut(context, clip);
    }
    if (alpha < 0.999) graphics.CGContextSetAlpha(context, alpha);
  }
  const count = Math.max(4, points.length);
  if (corners.length < count) corners = new Float64Array(2 * count);
  for (let index = 0; index < count; index++) corners[index] = points[index % points.length]! + (index % 2 === 0 ? x : y);
  graphics.CGContextBeginPath(context);
  graphics.CGContextAddLines(context, corners, count / 2);
  graphics.CGContextSetLineWidth(context, stroke);
  graphics.CGContextSetLineCap(context, ROUND);
  graphics.CGContextSetLineJoin(context, ROUND);
  graphics.CGContextSetStrokeColorWithColor(context, cgColor(color));
  if (fillColor === undefined) graphics.CGContextStrokePath(context);
  else {
    graphics.CGContextSetFillColorWithColor(context, cgColor(fillColor));
    graphics.CGContextDrawPath(context, FILL_AND_STROKE);
  }
  if (needState) graphics.CGContextRestoreGState(context);
}

function drawText(context: ObjectPointer, { x, y, text, size, bold, mono, serif, italic, color, alpha = 1, clip }: TextLine): void {
  if (alpha <= 0.001) return;
  graphics.CGContextSaveGState(context);
  if (clip) {
    cut(context, clip);
  }
  if (alpha < 0.999) graphics.CGContextSetAlpha(context, alpha);
  graphics.CGContextSetFillColorWithColor(context, cgColor(color));
  drawLines(
    context,
    text,
    size,
    bold,
    (down, draw) => {
      graphics.CGContextSaveGState(context);
      graphics.CGContextTranslateCTM(context, x, y + down);
      graphics.CGContextScaleCTM(context, 1, -1);
      graphics.CGContextSetTextPosition(context, 0, 0);
      draw();
      graphics.CGContextRestoreGState(context);
    },
    Boolean(mono),
    Boolean(serif),
    Boolean(italic),
  );
  graphics.CGContextRestoreGState(context);
}

const dataWithBytes = message({ args: ["ptr", "ptr", "ptr", "u64"], returns: "ptr" });
const releaseObj = message({ args: ["ptr", "ptr"], returns: "void" });
const decodedImages = new Map<string, Pointer | null>();

function loadCGImage(src: string): Pointer | null {
  if (decodedImages.has(src)) return decodedImages.get(src)!;
  let bytes: Uint8Array | undefined;
  if (src.startsWith("data:")) {
    const comma = src.indexOf(",");
    if (comma > 0 && src.slice(0, comma).includes(";base64")) {
      try {
        bytes = Buffer.from(src.slice(comma + 1), "base64");
      } catch {
        bytes = undefined;
      }
    }
  } else if (src.startsWith("remote:")) {
    bytes = arrivedImage(src);
  } else if (!src.includes("://") && existsSync(src)) {
    try {
      bytes = readFileSync(src);
    } catch {
      bytes = undefined;
    }
  }
  let cgImage: Pointer | null = null;
  if (bytes && bytes.byteLength > 0) {
    const imageIO = getImageIO();
    const nsData = dataWithBytes(getClass("NSData"), selector("dataWithBytes:length:"), bytes, bytes.byteLength);
    if (nsData) {
      const source = imageIO.CGImageSourceCreateWithData(nsData, null);
      if (source) {
        cgImage = imageIO.CGImageSourceCreateImageAtIndex(source, 0n, null);
        releaseObj(source, selector("release"));
      }
    }
  }
  if (decodedImages.size >= 64) {
    const firstKey = decodedImages.keys().next().value;
    if (firstKey !== undefined) {
      const prev = decodedImages.get(firstKey);
      if (prev) graphics.CGImageRelease(prev);
      decodedImages.delete(firstKey);
    }
  }
  decodedImages.set(src, cgImage);
  return cgImage;
}

export function drawImage(context: ObjectPointer, shape: ImageShape): void {
  const { x, y, width, height, image, fit = "cover", radius = 0, alpha = 1, clip } = shape;
  if (alpha <= 0.001 || width <= 0 || height <= 0) return;
  graphics.CGContextSaveGState(context);
  if (clip) {
    cut(context, clip);
  }
  if (alpha < 0.999) graphics.CGContextSetAlpha(context, alpha);
  if (radius > 0) {
    addPath(context, x, y, width, height, radius);
    graphics.CGContextClip(context);
  }
  const cgImg = loadCGImage(image);
  if (!cgImg) {
    // Between black and white, so that it fits light and dark windows.
    graphics.CGContextSetAlpha(context, alpha * 0.2);
    fill(context, x, y, width, height, radius, 0x808080);
    graphics.CGContextRestoreGState(context);
    return;
  }
  const iw = Number(graphics.CGImageGetWidth(cgImg)) || width;
  const ih = Number(graphics.CGImageGetHeight(cgImg)) || height;
  let dw = width;
  let dh = height;
  let dx = x;
  let dy = y;
  if (fit === "contain") {
    const s = Math.min(width / iw, height / ih);
    dw = iw * s;
    dh = ih * s;
    dx = x + (width - dw) / 2;
    dy = y + (height - dh) / 2;
  } else if (fit === "cover") {
    const s = Math.max(width / iw, height / ih);
    dw = iw * s;
    dh = ih * s;
    dx = x + (width - dw) / 2;
    dy = y + (height - dh) / 2;
    if (radius <= 0) {
      addPath(context, x, y, width, height, 0);
      graphics.CGContextClip(context);
    }
  }
  graphics.CGContextTranslateCTM(context, 0, dy * 2 + dh);
  graphics.CGContextScaleCTM(context, 1, -1);
  graphics.CGContextSetInterpolationQuality(context, INTERPOLATION_HIGH);
  graphics.CGContextDrawImage(context, dx, dy, dw, dh, cgImg);
  graphics.CGContextRestoreGState(context);
}

/** The four corners of one rectangle, for CoreGraphics. */
const rectCorners = new Float64Array(8);

function batchBytes(shape: BatchShape, shm?: ShmHost): Uint8Array | undefined {
  if (shape.data) {
    if (shape.data instanceof Uint8Array) return shape.data.byteOffset % 4 === 0 ? shape.data : shape.data.slice();
    if (typeof shape.data === "string") return new Uint8Array(Buffer.from(shape.data, "base64"));
    if (Array.isArray(shape.data)) return new Uint8Array(shape.data);
    if (typeof shape.data === "object") return new Uint8Array(Object.values(shape.data as Record<string, number>));
  }
  if (shape.shm && shm) return shm.slice(shape.shm.offset, shape.shm.length);
  return undefined;
}

function drawBatch(context: ObjectPointer, shape: BatchShape, shm?: ShmHost): void {
  const { x, y, count, palette, clip, batch } = shape;
  if (count <= 0) return;
  const bytes = batchBytes(shape, shm);
  if (!bytes) return;
  const stride = batch === "rects" ? 5 : batch === "circles" ? 4 : 6;
  const floats = new Float32Array(bytes.buffer, bytes.byteOffset, count * stride);
  const colors = new Uint32Array(bytes.buffer, bytes.byteOffset, count * stride);
  const cgColors = palette.map((rgb) => cgColor(rgb));
  const maxColor = Math.max(0, cgColors.length - 1);

  graphics.CGContextSaveGState(context);
  if (clip) {
    cut(context, clip);
  }
  let lastColor = -1;
  if (batch === "rects") {
    for (let index = 0, offset = 0; index < count; index++, offset += 5) {
      const width = floats[offset + 2]!;
      const height = floats[offset + 3]!;
      if (width <= 0 || height <= 0) continue;
      const left = x + floats[offset]!;
      const top = y + floats[offset + 1]!;
      const colorIndex = Math.min(colors[offset + 4]!, maxColor);
      if (colorIndex !== lastColor) {
        graphics.CGContextSetFillColorWithColor(context, cgColors[colorIndex]!);
        lastColor = colorIndex;
      }
      rectCorners[0] = left;
      rectCorners[1] = top;
      rectCorners[2] = left + width;
      rectCorners[3] = top;
      rectCorners[4] = left + width;
      rectCorners[5] = top + height;
      rectCorners[6] = left;
      rectCorners[7] = top + height;
      graphics.CGContextBeginPath(context);
      graphics.CGContextAddLines(context, rectCorners, 4);
      graphics.CGContextClosePath(context);
      graphics.CGContextFillPath(context);
    }
  } else if (batch === "circles") {
    for (let index = 0, offset = 0; index < count; index++, offset += 4) {
      const radius = floats[offset + 2]!;
      if (radius <= 0) continue;
      const colorIndex = Math.min(colors[offset + 3]!, maxColor);
      if (colorIndex !== lastColor) {
        graphics.CGContextSetFillColorWithColor(context, cgColors[colorIndex]!);
        lastColor = colorIndex;
      }
      graphics.CGContextBeginPath(context);
      graphics.CGContextAddArc(context, x + floats[offset]!, y + floats[offset + 1]!, radius, 0, TWO_PI, 0);
      graphics.CGContextClosePath(context);
      graphics.CGContextFillPath(context);
    }
  } else {
    graphics.CGContextSetLineCap(context, ROUND);
    graphics.CGContextSetLineJoin(context, ROUND);
    let lastStroke = -1;
    for (let index = 0, offset = 0; index < count; index++, offset += 6) {
      const stroke = floats[offset + 4]!;
      if (stroke <= 0) continue;
      const colorIndex = Math.min(colors[offset + 5]!, maxColor);
      if (colorIndex !== lastColor) {
        graphics.CGContextSetStrokeColorWithColor(context, cgColors[colorIndex]!);
        lastColor = colorIndex;
      }
      if (stroke !== lastStroke) {
        graphics.CGContextSetLineWidth(context, stroke);
        lastStroke = stroke;
      }
      rectCorners[0] = x + floats[offset]!;
      rectCorners[1] = y + floats[offset + 1]!;
      rectCorners[2] = x + floats[offset + 2]!;
      rectCorners[3] = y + floats[offset + 3]!;
      graphics.CGContextBeginPath(context);
      graphics.CGContextAddLines(context, rectCorners, 2);
      graphics.CGContextStrokePath(context);
    }
  }
  graphics.CGContextRestoreGState(context);
}

/** Draws shapes on the GPU instead of the CPU. Returning false falls back to CoreGraphics. */
export interface DrawGpu {
  lines(lines: Line[], area: Area): boolean;
  batch(batch: BatchShape, area: Area): boolean;
}

/** Draws one part of a picture again, from the background up. `scale` is how many pixels of the display one of ours has. */
export function drawArea(context: ObjectPointer, shapes: Shape[], area: Area, background: number, scale: number, drawGpu?: DrawGpu, shm?: ShmHost): void {
  const [x, y] = [Math.floor(area.x), Math.floor(area.y)];
  const whole = { x, y, width: Math.ceil(area.x + area.width) - x, height: Math.ceil(area.y + area.height) - y };
  graphics.CGContextSaveGState(context);
  addPath(context, whole.x, whole.y, whole.width, whole.height, 0);
  graphics.CGContextClip(context);
  fill(context, whole.x, whole.y, whole.width, whole.height, 0, background);
  let lines: Line[] = [];
  const finishLines = () => {
    if (lines.length === 0) return;
    if (!drawGpu?.lines(lines, whole)) for (const line of lines) drawLine(context, line);
    lines = [];
  };
  for (const shape of shapes) {
    if (!reaches(shape, whole)) continue;
    if ("points" in shape) {
      if (!isSameRound(lines[0]?.clip?.round, shape.clip?.round)) finishLines();
      lines.push(shape);
      continue;
    }
    finishLines();
    if ("batch" in shape) {
      if (!drawGpu?.batch(shape, whole)) drawBatch(context, shape, shm);
    } else if ("text" in shape) drawText(context, shape);
    else if ("image" in shape) drawImage(context, shape);
    else drawBox(context, shape, scale);
  }
  finishLines();
  graphics.CGContextRestoreGState(context);
}

/** Renders shapes headlessly to PNG or JPEG bytes without opening a window. */
export function shapesToImage(shapes: Shape[], size: Size, background: number, format: "png" | "jpeg" = "png"): Uint8Array {
  const getPair = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "ptr" });
  const numberFrom = message({ args: ["ptr", "ptr", "f64"], returns: "ptr" });
  return withAutoreleasePool(() => {
    const [width, height] = [Math.max(1, Math.ceil(size.width * SCREENSHOT_SCALE)), Math.max(1, Math.ceil(size.height * SCREENSHOT_SCALE))];
    const pixels = new Uint8Array(width * height * 4);
    const context = bitmapContext(pixels, width, height, width * 4, SCREENSHOT_SCALE);
    drawArea(context, shapes, { x: 0, y: 0, ...size }, background, SCREENSHOT_SCALE);
    const image = graphics.CGBitmapContextCreateImage(context);
    const bitmap = getObject(get(getClass("NSBitmapImageRep"), selector("alloc")), selector("initWithCGImage:"), image);
    const props =
      format === "jpeg"
        ? getPair(
            getClass("NSDictionary"),
            selector("dictionaryWithObject:forKey:"),
            numberFrom(getClass("NSNumber"), selector("numberWithDouble:"), 0.9),
            nsString("NSImageCompressionFactor"),
          )
        : get(getClass("NSDictionary"), selector("dictionary"));
    const encoded = imageData(bitmap, selector("representationUsingType:properties:"), format === "jpeg" ? FILE_TYPE_JPEG : FILE_TYPE_PNG, props);
    const bytes = new Uint8Array(toArrayBuffer(get(encoded, selector("bytes")) as Pointer, 0, Number(getLength(encoded, selector("length")))).slice(0));
    get(bitmap, selector("autorelease"));
    graphics.CGImageRelease(image);
    releaseContext(context);
    return bytes;
  });
}

/** A picture of shapes as PNG bytes, without a window. */
export function shapesToPng(shapes: Shape[], size: Size, background: number): Uint8Array {
  return shapesToImage(shapes, size, background, "png");
}

/** Renders a sequence of frames headlessly into a looping animated GIF using native macOS ImageIO. */
export function framesToGif(frames: { shapes: Shape[]; background: number }[], size: Size, delaySeconds = 0.15): Uint8Array {
  if (frames.length === 0) throw new Error("At least one frame is required to create a GIF");
  const imageIO = getImageIO();
  const getPair = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "ptr" });
  const numberFrom = message({ args: ["ptr", "ptr", "f64"], returns: "ptr" });
  const runObj = message({ args: ["ptr", "ptr"], returns: "void" });
  return withAutoreleasePool(() => {
    const [width, height] = [Math.max(1, Math.ceil(size.width * SCREENSHOT_SCALE)), Math.max(1, Math.ceil(size.height * SCREENSHOT_SCALE))];
    const data = get(getClass("NSMutableData"), selector("data"))!;
    const dest = imageIO.CGImageDestinationCreateWithData(data, nsString("com.compuserve.gif"), BigInt(frames.length), null);
    if (!dest) throw new Error("macOS ImageIO could not create a GIF encoder");
    const dict = (key: string, value: ObjectPointer) =>
      getPair(getClass("NSDictionary"), selector("dictionaryWithObject:forKey:"), value, nsString(key))!;
    const gifHeader = dict("{GIF}", dict("LoopCount", numberFrom(getClass("NSNumber"), selector("numberWithDouble:"), 0)!));
    const frameProps = dict("{GIF}", dict("DelayTime", numberFrom(getClass("NSNumber"), selector("numberWithDouble:"), delaySeconds)!));
    imageIO.CGImageDestinationSetProperties(dest, gifHeader);

    const pixels = new Uint8Array(width * height * 4);
    const context = bitmapContext(pixels, width, height, width * 4, SCREENSHOT_SCALE);
    try {
      for (const frame of frames) {
        drawArea(context, frame.shapes, { x: 0, y: 0, ...size }, frame.background, SCREENSHOT_SCALE);
        const image = graphics.CGBitmapContextCreateImage(context);
        imageIO.CGImageDestinationAddImage(dest, image, frameProps);
        graphics.CGImageRelease(image);
      }
      if (!imageIO.CGImageDestinationFinalize(dest)) throw new Error("macOS ImageIO failed to finalize GIF");
    } finally {
      releaseContext(context);
      runObj(dest, selector("release"));
    }
    return new Uint8Array(toArrayBuffer(get(data, selector("bytes")) as Pointer, 0, Number(getLength(data, selector("length")))).slice(0));
  });
}
