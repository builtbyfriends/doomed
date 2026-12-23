// Measures and draws text with CoreText, because loading AppKit would make the app's process slower to start.
import { dlopen } from "bun:ffi";
import { getClass, kept, message, nsString, type ObjectPointer, selector, withAutoreleasePool } from "./objc";

const { symbols: coreText } = dlopen("/System/Library/Frameworks/CoreText.framework/CoreText", {
  CTFontCreateUIFontForLanguage: { args: ["u32", "f64", "ptr"], returns: "ptr" },
  CTFontCopyFontDescriptor: { args: ["ptr"], returns: "ptr" },
  CTFontDescriptorCreateCopyWithAttributes: { args: ["ptr", "ptr"], returns: "ptr" },
  CTFontCreateWithFontDescriptor: { args: ["ptr", "f64", "ptr"], returns: "ptr" },
  CTFontGetAscent: { args: ["ptr"], returns: "f64" },
  CTFontGetDescent: { args: ["ptr"], returns: "f64" },
  CTFontGetLeading: { args: ["ptr"], returns: "f64" },
  CTLineDraw: { args: ["ptr", "ptr"], returns: "void" },
  CTLineCreateWithAttributedString: { args: ["ptr"], returns: "ptr" },
  CTLineGetOffsetForStringIndex: { args: ["ptr", "i64", "ptr"], returns: "f64" },
  CTLineGetTypographicBounds: { args: ["ptr", "ptr", "ptr", "ptr"], returns: "f64" },
});

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getPair = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "ptr" });
const setPair = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "void" });
const run = message({ args: ["ptr", "ptr"], returns: "void" });
const numberFrom = message({ args: ["ptr", "ptr", "f64"], returns: "ptr" });

// Values from the CoreText and AppKit headers.
const SYSTEM_FONT = 2;
const FIXED_PITCH_FONT = 15;
export const FONT_WEIGHT_SEMIBOLD = 0.3;
/** Where macOS starts another line. "\r\n" gives an empty line too, which doesn't make the text wider. */
const LINE_BREAK = /[\n\f\r\u0085\u2028\u2029]/;

/** For an object that the caller has to release: the autorelease pool does it. */
const released = (object: ObjectPointer | null): ObjectPointer => get(object, selector("autorelease"))!;

const dictionary = (key: string, value: ObjectPointer) => getPair(getClass("NSDictionary"), selector("dictionaryWithObject:forKey:"), value, nsString(key))!;

const fonts = kept((key: string) => {
  const [size, bold, mono] = key.split(" ").map(Number) as [number, number, number];
  const regular = released(coreText.CTFontCreateUIFontForLanguage(mono ? FIXED_PITCH_FONT : SYSTEM_FONT, size, null));
  if (!bold) return regular;
  const weight = numberFrom(getClass("NSNumber"), selector("numberWithDouble:"), FONT_WEIGHT_SEMIBOLD)!;
  // The values of kCTFontTraitsAttribute and kCTFontWeightTrait.
  const traits = dictionary("NSCTFontTraitsAttribute", dictionary("NSCTFontWeightTrait", weight));
  const descriptor = released(coreText.CTFontDescriptorCreateCopyWithAttributes(released(coreText.CTFontCopyFontDescriptor(regular)), traits));
  return released(coreText.CTFontCreateWithFontDescriptor(descriptor, size, null));
});
const keyOf = (size: number, bold: boolean, mono = false) => `${size} ${bold ? 1 : 0} ${mono ? 1 : 0}`;

const attributes = kept((key: string) => {
  const both = get(getClass("NSMutableDictionary"), selector("dictionary"))!;
  // The values of kCTFontAttributeName and kCTForegroundColorFromContextAttributeName.
  setPair(both, selector("setObject:forKey:"), fonts(key), nsString("NSFont"));
  setPair(both, selector("setObject:forKey:"), numberFrom(getClass("NSNumber"), selector("numberWithDouble:"), 1), nsString("CTForegroundColorFromContext"));
  return both;
});

/** The caller has to release it. */
function createLine(line: string, attributes: ObjectPointer): ObjectPointer {
  const string = getPair(get(getClass("NSAttributedString"), selector("alloc")), selector("initWithString:attributes:"), nsString(line), attributes);
  return coreText.CTLineCreateWithAttributedString(released(string))!;
}

const lineWidth = (line: string, attributes: ObjectPointer): number =>
  coreText.CTLineGetTypographicBounds(released(createLine(line, attributes)), null, null, null);

/** The width of the widest line. */
export const textWidth = (text: string, size: number, bold: boolean, mono = false): number =>
  withAutoreleasePool(() => Math.max(...text.split(LINE_BREAK).map((line) => lineWidth(line, attributes(keyOf(size, bold, mono))))));

export function textHeight(size: number, bold: boolean, mono = false): number {
  const font = fonts(keyOf(size, bold, mono));
  return coreText.CTFontGetAscent(font) + coreText.CTFontGetDescent(font) + coreText.CTFontGetLeading(font);
}

/** AppKit rounds it too, so text is sharp. */
export const textAscent = (size: number, bold: boolean, mono = false): number => Math.round(coreText.CTFontGetAscent(fonts(keyOf(size, bold, mono))));

/** More than one window shows. */
const MAX_LINES = 2_000;
let lines = new Map<string, ObjectPointer[]>();
let older = new Map<string, ObjectPointer[]>();

/** The same text mostly shows again in the next picture, and finding its letters takes longer than drawing them. */
export function linesOf(text: string, size: number, bold: boolean, mono = false): ObjectPointer[] {
  const font = keyOf(size, bold, mono);
  const key = `${font} ${text}`;
  let found = lines.get(key);
  if (found) return found;
  if (lines.size >= MAX_LINES) {
    for (const line of [...older.values()].flat()) run(line, selector("release"));
    [older, lines] = [lines, new Map()];
  }
  found = older.get(key) ?? text.split(LINE_BREAK).map((line) => createLine(line, attributes(font)));
  older.delete(key);
  lines.set(key, found);
  return found;
}

/** Releases cached CoreText lines to lower idle memory. Pass `all = true` when resting to drop every cached line. */
export function trimTextCache(all = false): void {
  for (const line of [...older.values()].flat()) run(line, selector("release"));
  older.clear();
  if (all) {
    for (const line of [...lines.values()].flat()) run(line, selector("release"));
    lines.clear();
  }
}

/** The line-to-line step used when drawing multiline text. */
export function textLineHeight(size: number, bold: boolean, mono = false): number {
  const font = fonts(keyOf(size, bold, mono));
  return textAscent(size, bold, mono) + Math.round(coreText.CTFontGetDescent(font)) + Math.round(coreText.CTFontGetLeading(font));
}

/** Where a position in a text is, from the start of its line. */
export function widthBefore(text: string, index: number, size: number, bold: boolean, mono = false): number {
  return withAutoreleasePool(() => {
    const before = text.slice(0, index).split(LINE_BREAK);
    const line = linesOf(text, size, bold, mono)[before.length - 1]!;
    return coreText.CTLineGetOffsetForStringIndex(line, before.at(-1)!.length, null);
  });
}

/** Draws text in the context's color, below each other if it has several lines. `moveTo` puts the start of a line at 0, 0. */
export function drawLines(context: ObjectPointer, text: string, size: number, bold: boolean, moveTo: (down: number, draw: () => void) => void, mono = false): void {
  const ascent = textAscent(size, bold, mono);
  const height = textLineHeight(size, bold, mono);
  linesOf(text, size, bold, mono).forEach((line, index) => {
    moveTo(ascent + index * height, () => coreText.CTLineDraw(line, context));
  });
}
