// Draws text and boxes with AppKit.
import { dlopen, toArrayBuffer, type Pointer } from "bun:ffi";
import { reaches } from "./changes";
import { FONT_WEIGHT_SEMIBOLD } from "./macos-text";
import { getClass, kept, loadFramework, message, nsString, selector, type ObjectPointer, withAutoreleasePool } from "./objc";
import type { Area, Box, Shape, Size, TextLine } from ".";

loadFramework("AppKit", "NSBeep");

const { symbols: graphics } = dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", {
  CGContextSaveGState: { args: ["ptr"], returns: "void" },
  CGContextRestoreGState: { args: ["ptr"], returns: "void" },
  CGContextBeginPath: { args: ["ptr"], returns: "void" },
  CGContextMoveToPoint: { args: ["ptr", "f64", "f64"], returns: "void" },
  CGContextAddArcToPoint: { args: ["ptr", "f64", "f64", "f64", "f64", "f64"], returns: "void" },
  CGContextClosePath: { args: ["ptr"], returns: "void" },
  CGContextFillPath: { args: ["ptr"], returns: "void" },
  CGContextClip: { args: ["ptr"], returns: "void" },
  CGContextSetFillColorWithColor: { args: ["ptr", "ptr"], returns: "void" },
});

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getObject = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });
const getColor = message({ args: ["ptr", "ptr", "f64", "f64", "f64", "f64"], returns: "ptr" });
const getFont = message({ args: ["ptr", "ptr", "f64", "f64"], returns: "ptr" });
const setPair = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "void" });
const initSized = message({ args: ["ptr", "ptr", "f64", "f64"], returns: "ptr" });
const run = message({ args: ["ptr", "ptr"], returns: "void" });
const setFlag = message({ args: ["ptr", "ptr", "bool"], returns: "void" });
const getLength = message({ args: ["ptr", "ptr"], returns: "u64" });
const imageData = message({ args: ["ptr", "ptr", "u64", "ptr"], returns: "ptr" });
const drawAt = message({ args: ["ptr", "ptr", "f64", "f64", "ptr"], returns: "void" });

// Values from the AppKit headers.
const FONT_WEIGHT_REGULAR = 0;
const FILE_TYPE_PNG = 4n;

export const nsColor = kept((rgb: number) => {
  const channel = (shift: number) => ((rgb >> shift) & 0xff) / 255;
  return getColor(getClass("NSColor"), selector("colorWithSRGBRed:green:blue:alpha:"), channel(16), channel(8), channel(0), 1)!;
});

const fonts = kept((key: string) => {
  const [size, weight] = key.split(" ").map(Number) as [number, number];
  return getFont(getClass("NSFont"), selector("systemFontOfSize:weight:"), size, weight)!;
});
const fontOf = (size: number, bold: boolean) => fonts(`${size} ${bold ? FONT_WEIGHT_SEMIBOLD : FONT_WEIGHT_REGULAR}`);

const attributes = kept((key: string) => {
  const [size, bold, color] = key.split(" ").map(Number) as [number, number, number];
  const dictionary = get(getClass("NSMutableDictionary"), selector("dictionary"))!;
  // The values of NSFontAttributeName and NSForegroundColorAttributeName.
  setPair(dictionary, selector("setObject:forKey:"), fontOf(size, bold === 1), nsString("NSFont"));
  setPair(dictionary, selector("setObject:forKey:"), nsColor(color), nsString("NSColor"));
  return dictionary;
});
const attributesOf = (size: number, bold: boolean, color: number) => attributes(`${size} ${bold ? 1 : 0} ${color}`);

function addPath(context: ObjectPointer, x: number, y: number, width: number, height: number, radius: number): void {
  const [right, bottom] = [x + width, y + height];
  const corner = Math.max(0, Math.min(radius, width / 2, height / 2));
  graphics.CGContextBeginPath(context);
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

function drawBox(context: ObjectPointer, { x, y, width, height, color, radius = 0, border, borderWidth = 1 }: Box): void {
  if (border === undefined) return fill(context, x, y, width, height, radius, color);
  fill(context, x, y, width, height, radius, border);
  fill(context, x + borderWidth, y + borderWidth, width - 2 * borderWidth, height - 2 * borderWidth, radius - borderWidth, color);
}

function drawText(context: ObjectPointer, { x, y, text, size, bold, color, clip }: TextLine): void {
  graphics.CGContextSaveGState(context);
  if (clip) {
    addPath(context, clip.x, clip.y, clip.width, clip.height, 0);
    graphics.CGContextClip(context);
  }
  drawAt(nsString(text), selector("drawAtPoint:withAttributes:"), x, y, attributesOf(size, bold, color));
  graphics.CGContextRestoreGState(context);
}

/** Draws where AppKit is drawing now, or only what reaches into some areas. That must measure from the top left. */
export function drawShapes(shapes: Shape[], areas?: Area[]): void {
  const context = get(get(getClass("NSGraphicsContext"), selector("currentContext")), selector("CGContext"));
  if (!context) return;
  for (const shape of shapes) {
    if (areas && !areas.some((area) => reaches(shape, area))) continue;
    if ("text" in shape) drawText(context, shape);
    else drawBox(context, shape);
  }
}

/** A picture of shapes, without a window. */
export function shapesToPng(shapes: Shape[], { width, height }: Size, background: number): Uint8Array {
  return withAutoreleasePool(() => {
    const image = initSized(get(getClass("NSImage"), selector("alloc")), selector("initWithSize:"), width, height);
    setFlag(image, selector("lockFocusFlipped:"), true);
    drawShapes([{ x: 0, y: 0, width, height, color: background }, ...shapes]);
    run(image, selector("unlockFocus"));
    const bitmap = getObject(getClass("NSBitmapImageRep"), selector("imageRepWithData:"), get(image, selector("TIFFRepresentation")));
    const png = imageData(bitmap, selector("representationUsingType:properties:"), FILE_TYPE_PNG, get(getClass("NSDictionary"), selector("dictionary")));
    const bytes = new Uint8Array(toArrayBuffer(get(png, selector("bytes")) as Pointer, 0, Number(getLength(png, selector("length")))).slice(0));
    run(image, selector("release"));
    return bytes;
  });
}
