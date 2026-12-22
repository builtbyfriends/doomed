// Measures text with CoreText, because loading AppKit would make the app's process slower to start. AppKit draws with
// CoreText too, so the sizes are the same.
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
  CTLineCreateWithAttributedString: { args: ["ptr"], returns: "ptr" },
  CTLineGetTypographicBounds: { args: ["ptr", "ptr", "ptr", "ptr"], returns: "f64" },
});

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getPair = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "ptr" });
const numberFrom = message({ args: ["ptr", "ptr", "f64"], returns: "ptr" });

// Values from the CoreText and AppKit headers.
const SYSTEM_FONT = 2;
export const FONT_WEIGHT_SEMIBOLD = 0.3;
/** Where macOS starts another line. "\r\n" gives an empty line too, which doesn't make the text wider. */
const LINE_BREAK = /[\n\f\r\u0085\u2028\u2029]/;

/** For an object that the caller has to release: the autorelease pool does it. */
const released = (object: ObjectPointer | null): ObjectPointer => get(object, selector("autorelease"))!;

const dictionary = (key: string, value: ObjectPointer) => getPair(getClass("NSDictionary"), selector("dictionaryWithObject:forKey:"), value, nsString(key))!;

const fonts = kept((key: string) => {
  const [size, bold] = key.split(" ").map(Number) as [number, number];
  const regular = released(coreText.CTFontCreateUIFontForLanguage(SYSTEM_FONT, size, null));
  if (!bold) return regular;
  const weight = numberFrom(getClass("NSNumber"), selector("numberWithDouble:"), FONT_WEIGHT_SEMIBOLD)!;
  // The values of kCTFontTraitsAttribute and kCTFontWeightTrait.
  const traits = dictionary("NSCTFontTraitsAttribute", dictionary("NSCTFontWeightTrait", weight));
  const descriptor = released(coreText.CTFontDescriptorCreateCopyWithAttributes(released(coreText.CTFontCopyFontDescriptor(regular)), traits));
  return released(coreText.CTFontCreateWithFontDescriptor(descriptor, size, null));
});
const keyOf = (size: number, bold: boolean) => `${size} ${bold ? 1 : 0}`;

/** The value of kCTFontAttributeName. */
const attributes = kept((key: string) => dictionary("NSFont", fonts(key)));

function lineWidth(line: string, font: ObjectPointer): number {
  const string = getPair(get(getClass("NSAttributedString"), selector("alloc")), selector("initWithString:attributes:"), nsString(line), font);
  return coreText.CTLineGetTypographicBounds(released(coreText.CTLineCreateWithAttributedString(released(string))), null, null, null);
}

/** The width of the widest line. */
export const textWidth = (text: string, size: number, bold: boolean): number =>
  withAutoreleasePool(() => Math.max(...text.split(LINE_BREAK).map((line) => lineWidth(line, attributes(keyOf(size, bold))))));

export function textHeight(size: number, bold: boolean): number {
  const font = fonts(keyOf(size, bold));
  return coreText.CTFontGetAscent(font) + coreText.CTFontGetDescent(font) + coreText.CTFontGetLeading(font);
}
