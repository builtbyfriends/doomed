import { expect, test } from "bun:test";
import { lookOf } from "../src/ui/tokens";

const TEXTS = [
  ...["", " ", "a ", "Hello", "AVATAR Type Wave To. LTA", "office ffi fjord", "“1,234.56” — it's 100%", "a\tb"],
  ...["crème brûlée", "Łódź Ørsted İstanbul", "e\u0301 o\u0308 a\u0323", "Việt Nam", "Привет Ελλάδα", "مرحبا שלום", "हिन्दी ไทย"],
  ...["😀 👩‍👩‍👧‍👦 🇨🇦 👍🏽", "❤️ ⚠️ 1️⃣", "日本語 こんにちは カタカナ", "、。「」漢字", "한국어 中文"],
  ...["short\na longer line\nb", "\n", "a\n", "\n\nb", "one\r\ntwo two", "a\rbb", "a\fbb", "a\u0085bb", "a\u2028bb", "a\u2029bb"],
  "A long line. ".repeat(50),
];

test.if(process.platform === "darwin")("text gets the sizes that AppKit gives it", async () => {
  const { textHeight, textWidth } = await import("../src/window/macos-text");
  const { getClass, loadFramework, message, nsString, selector, withAutoreleasePool } = await import("../src/window/objc");
  loadFramework("AppKit", "NSBeep");
  const getFont = message({ args: ["ptr", "ptr", "f64", "f64"], returns: "ptr" });
  const getPair = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "ptr" });
  const getNumber = message({ args: ["ptr", "ptr"], returns: "f64" });
  /** The method returns an NSSize. This is its width. */
  const getWidth = message({ args: ["ptr", "ptr", "ptr"], returns: "f64" });

  withAutoreleasePool(() => {
    for (const size of Object.values(lookOf().textSize)) {
      for (const bold of [false, true]) {
        const font = getFont(getClass("NSFont"), selector("systemFontOfSize:weight:"), size, bold ? 0.3 : 0)!;
        const attributes = getPair(getClass("NSDictionary"), selector("dictionaryWithObject:forKey:"), font, nsString("NSFont"));
        const [ascender, descender, leading] = ["ascender", "descender", "leading"].map((name) => getNumber(font, selector(name))) as [number, number, number];
        expect(textHeight(size, bold)).toBe(ascender - descender + leading);
        const wrong = TEXTS.flatMap((text) => {
          const [got, expected] = [textWidth(text, size, bold), getWidth(nsString(text), selector("sizeWithAttributes:"), attributes)];
          return Math.abs(got - expected) <= 0.001 ? [] : [{ text, size, bold, got, expected }];
        });
        expect(wrong).toEqual([]);
      }
    }
  });
});

test.if(process.platform === "darwin")("a position in a text is where its letter is drawn", async () => {
  const { textWidth, widthBefore } = await import("../src/window/macos-text");
  const text = "AVATAR To. Wave";
  const places = Array.from({ length: text.length + 1 }, (_, index) => widthBefore(text, index, lookOf().textSize.md, false));
  expect(places[0]).toBe(0);
  expect(places.at(-1)).toBeCloseTo(textWidth(text, lookOf().textSize.md, false), 3);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
  // The V moves under the A.
  expect(places[1]).toBeLessThan(textWidth("A", lookOf().textSize.md, false));
  expect(widthBefore("one\ntwo", 4, lookOf().textSize.md, false)).toBe(0);
});
