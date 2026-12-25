// Measures and draws text with CoreText, because loading AppKit would make the app's process slower to start.
import { dlopen } from "bun:ffi";
import type { FontFiles, Fonts } from "@doomed/protocol/tokens";
import { getClass, kept, message, nsString, type ObjectPointer, selector, withAutoreleasePool } from "../objc";

const { symbols: coreText } = dlopen("/System/Library/Frameworks/CoreText.framework/CoreText", {
  CTFontCreateUIFontForLanguage: { args: ["u32", "f64", "ptr"], returns: "ptr" },
  CTFontCreateWithName: { args: ["ptr", "f64", "ptr"], returns: "ptr" },
  CTFontCopyFontDescriptor: { args: ["ptr"], returns: "ptr" },
  CTFontDescriptorCreateCopyWithAttributes: { args: ["ptr", "ptr"], returns: "ptr" },
  CTFontCreateWithFontDescriptor: { args: ["ptr", "f64", "ptr"], returns: "ptr" },
  CTFontCreateCopyWithSymbolicTraits: { args: ["ptr", "f64", "ptr", "u32", "u32"], returns: "ptr" },
  CTFontCreateCopyWithAttributes: { args: ["ptr", "f64", "ptr", "ptr"], returns: "ptr" },
  CTFontManagerCreateFontDescriptorFromData: { args: ["ptr"], returns: "ptr" },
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
const dataFrom = message({ args: ["ptr", "ptr", "ptr", "u64"], returns: "ptr" });
const numberFrom = message({ args: ["ptr", "ptr", "f64"], returns: "ptr" });

// Values from the CoreText and AppKit headers (CTFontUIFontType).
const SYSTEM_FONT = 2; // kCTFontUIFontSystem
const FIXED_PITCH_FONT = 1; // kCTFontUIFontUserFixedPitch
export const FONT_WEIGHT_SEMIBOLD = 0.3;
const ITALIC = 1; // kCTFontTraitItalic
/** Leans a font to the right that has no italic of its own. The six numbers of a CGAffineTransform. */
const SLANT = new Float64Array([1, 0, 0.21, 1, 0, 0]);
/** Where macOS starts another line. "\r\n" gives an empty line too, which doesn't make the text wider. */
const LINE_BREAK = /[\n\f\r\u0085\u2028\u2029]/;

/** For an object that the caller has to release: the autorelease pool does it. */
const released = (object: ObjectPointer | null): ObjectPointer => get(object, selector("autorelease"))!;

const dictionary = (key: string, value: ObjectPointer) => getPair(getClass("NSDictionary"), selector("dictionaryWithObject:forKey:"), value, nsString(key))!;

let appFonts: Fonts = {};
let appFontsKey = "";
/** Another number for each set of fonts, so that nothing uses what was kept for the ones before. */
let fontsVersion = 0;
export const currentFonts = (): number => fontsVersion;

/** The app's own fonts, as `data:` URLs. Returns whether they are others than before. */
export function useFonts(fonts: Fonts = {}): boolean {
  const key = JSON.stringify(fonts);
  if (key === appFontsKey || (key === "{}" && appFontsKey === "")) return false;
  [appFonts, appFontsKey] = [fonts, key];
  fontsVersion++;
  return true;
}

const descriptors = kept((url: string) => {
  const bytes = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  const data = dataFrom(getClass("NSData"), selector("dataWithBytes:length:"), bytes, bytes.byteLength)!;
  const descriptor = coreText.CTFontManagerCreateFontDescriptorFromData(data);
  if (!descriptor) throw new Error("macOS can't read a font of design.fonts");
  return released(descriptor);
});

const slanted = (font: ObjectPointer, size: number) => released(coreText.CTFontCreateCopyWithAttributes(font, size, SLANT, null));

function appFont(files: FontFiles, size: number, bold: boolean, italic: boolean): ObjectPointer {
  const own = italic ? (bold ? files.boldItalic : files.italic) : undefined;
  const font = released(coreText.CTFontCreateWithFontDescriptor(descriptors(own ?? (bold && files.bold ? files.bold : files.regular)), size, null));
  return italic && !own ? slanted(font, size) : font;
}

const fonts = kept((key: string) => {
  const [size, bold, mono, serif, italic] = key.split(" ").map(Number) as [number, number, number, number, number];
  const files = appFonts[serif ? "serif" : mono ? "mono" : "sans"];
  if (files) return appFont(files, size, bold === 1, italic === 1);
  const font = systemFont(size, bold, mono, serif);
  if (!italic) return font;
  const own = coreText.CTFontCreateCopyWithSymbolicTraits(font, size, null, ITALIC, ITALIC);
  return own ? released(own) : slanted(font, size);
});

function systemFont(size: number, bold: number, mono: number, serif: number): ObjectPointer {
  if (serif) {
    const named = coreText.CTFontCreateWithName(nsString(bold ? "Georgia-Bold" : "Georgia"), size, null);
    if (named) return released(named);
  }
  const regular = released(coreText.CTFontCreateUIFontForLanguage(mono ? FIXED_PITCH_FONT : SYSTEM_FONT, size, null));
  if (!bold) return regular;
  const weight = numberFrom(getClass("NSNumber"), selector("numberWithDouble:"), FONT_WEIGHT_SEMIBOLD)!;
  // The values of kCTFontTraitsAttribute and kCTFontWeightTrait.
  const traits = dictionary("NSCTFontTraitsAttribute", dictionary("NSCTFontWeightTrait", weight));
  const descriptor = released(coreText.CTFontDescriptorCreateCopyWithAttributes(released(coreText.CTFontCopyFontDescriptor(regular)), traits));
  return released(coreText.CTFontCreateWithFontDescriptor(descriptor, size, null));
}
const keyOf = (size: number, bold: boolean, mono = false, serif = false, italic = false) => `${size} ${bold ? 1 : 0} ${mono ? 1 : 0} ${serif ? 1 : 0} ${italic ? 1 : 0} ${fontsVersion}`;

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
export const textWidth = (text: string, size: number, bold: boolean, mono = false, serif = false, italic = false): number =>
  withAutoreleasePool(() => Math.max(...text.split(LINE_BREAK).map((line) => lineWidth(line, attributes(keyOf(size, bold, mono, serif, italic))))));

export function textHeight(size: number, bold: boolean, mono = false, serif = false, italic = false): number {
  const font = fonts(keyOf(size, bold, mono, serif, italic));
  return coreText.CTFontGetAscent(font) + coreText.CTFontGetDescent(font) + coreText.CTFontGetLeading(font);
}

/** AppKit rounds it too, so text is sharp. */
export const textAscent = (size: number, bold: boolean, mono = false, serif = false, italic = false): number => Math.round(coreText.CTFontGetAscent(fonts(keyOf(size, bold, mono, serif, italic))));

/** More than one window shows. */
const MAX_LINES = 2_000;
let lines = new Map<string, ObjectPointer[]>();
let older = new Map<string, ObjectPointer[]>();

/** The same text mostly shows again in the next picture, and finding its letters takes longer than drawing them. */
export function linesOf(text: string, size: number, bold: boolean, mono = false, serif = false, italic = false): ObjectPointer[] {
  const font = keyOf(size, bold, mono, serif, italic);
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
export function textLineHeight(size: number, bold: boolean, mono = false, serif = false, italic = false): number {
  const font = fonts(keyOf(size, bold, mono, serif, italic));
  return textAscent(size, bold, mono, serif, italic) + Math.round(coreText.CTFontGetDescent(font)) + Math.round(coreText.CTFontGetLeading(font));
}

/** Where a position in a text is, from the start of its line. */
export function widthBefore(text: string, index: number, size: number, bold: boolean, mono = false, serif = false, italic = false): number {
  return withAutoreleasePool(() => {
    const before = text.slice(0, index).split(LINE_BREAK);
    const line = linesOf(text, size, bold, mono, serif, italic)[before.length - 1]!;
    return coreText.CTLineGetOffsetForStringIndex(line, before.at(-1)!.length, null);
  });
}

/** Draws text in the context's color, below each other if it has several lines. `moveTo` puts the start of a line at 0, 0. */
export function drawLines(context: ObjectPointer, text: string, size: number, bold: boolean, moveTo: (down: number, draw: () => void) => void, mono = false, serif = false, italic = false): void {
  const ascent = textAscent(size, bold, mono, serif, italic);
  const height = textLineHeight(size, bold, mono, serif, italic);
  linesOf(text, size, bold, mono, serif, italic).forEach((line, index) => {
    moveTo(ascent + index * height, () => coreText.CTLineDraw(line, context));
  });
}
