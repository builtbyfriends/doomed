/** @jsxImportSource doomed */
// macOS-only native FFI tests (AppKit NSAccessibility, CoreText Georgia serif metrics, CoreGraphics shadows & PNG rasterization).
// Pure cross-platform headless assertions live in a11y.test.tsx, visual-foundations.test.tsx, and wave2-ui-desktop.test.tsx.
import { describe, expect, test } from "bun:test";
import { CString, type Pointer } from "bun:ffi";
import { loadTextMetrics } from "@doomed/window/text";
import { Layout } from "@doomed/ui/layout";
import { lookOf } from "@doomed/protocol/tokens";
import type { A11yNode, TextLine } from "@doomed/window";
import { AccessibilityTree, attachAccessibility, doomedViewClass } from "@doomed/window/macos/a11y";
import { message, nsString, selector, withAutoreleasePool, type ObjectPointer } from "@doomed/window/objc";

describe("macOS native FFI (AppKit, CoreText, CoreGraphics)", () => {
  test.if(process.platform === "darwin")(
    "maps A11yNodes to live macOS NSAccessibilityElements with AppKit coordinates and press dispatch",
    () => {
      const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
      const getBool = message({ args: ["ptr", "ptr"], returns: "bool" });
      const getInt = message({ args: ["ptr", "ptr"], returns: "i64" });
      const getObj = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });
      const getAt = message({ args: ["ptr", "ptr", "u64"], returns: "ptr" });
      const copyVal = message({ args: ["ptr", "ptr", "ptr", "u64"], returns: "void" });
      const run = message({ args: ["ptr", "ptr"], returns: "void" });
      const strOf = (p: ObjectPointer | null) => (p ? new CString(get(p, selector("UTF8String")) as Pointer).toString() : null);

      const nodes: A11yNode[] = [
        { role: "heading", label: "Shop", x: 20, y: 10, width: 100, height: 30 },
        { role: "button", label: "Add Mug", group: "Catalog", x: 20, y: 50, width: 90, height: 32 },
        { role: "input", label: "Search", value: "lamp", x: 20, y: 100, width: 220, height: 32, focused: true },
        { role: "option", label: "Dark", group: "Theme", selected: true, x: 20, y: 150, width: 70, height: 32 },
      ];

      const pressed: string[] = [];
      withAutoreleasePool(() => {
        const view = get(get(doomedViewClass(), selector("alloc")), selector("init"))!;
        const tree = new AccessibilityTree(view);
        const detach = attachAccessibility(view, () => tree.children(nodes, 400, (node) => pressed.push(node.label)));

        const children = get(view, selector("accessibilityChildren"))!;
        expect(Number(getInt(children, selector("count")))).toBe(4);

        const heading = getAt(children, selector("objectAtIndex:"), 0n)!;
        expect(strOf(get(heading, selector("accessibilityRole")))).toBe("AXStaticText");
        expect(strOf(get(heading, selector("accessibilityRoleDescription")))).toBe("heading");
        expect(strOf(get(heading, selector("accessibilityLabel")))).toBe("Shop");

        const button = getAt(children, selector("objectAtIndex:"), 1n)!;
        expect(strOf(get(button, selector("accessibilityRole")))).toBe("AXButton");
        expect(strOf(get(button, selector("accessibilityLabel")))).toBe("Add Mug");
        expect(strOf(get(button, selector("accessibilityHelp")))).toBe("Catalog");
        expect(getBool(button, selector("isAccessibilityEnabled"))).toBe(true);

        // AppKit Y = viewHeight(400) - y(50) - height(32) = 318
        const rect = new Float64Array(4);
        copyVal(
          getObj(button, selector("valueForKey:"), nsString("accessibilityFrameInParentSpace")),
          selector("getValue:size:"),
          rect,
          BigInt(rect.byteLength),
        );
        expect([...rect]).toEqual([20, 318, 90, 32]);

        // VoiceOver press action routes straight back to Doomed's onPress callback.
        expect(getBool(button, selector("accessibilityPerformPress"))).toBe(true);
        expect(pressed).toEqual(["Add Mug"]);

        const input = getAt(children, selector("objectAtIndex:"), 2n)!;
        expect(strOf(get(input, selector("accessibilityRole")))).toBe("AXTextField");
        expect(strOf(get(input, selector("accessibilityValue")))).toBe("lamp");
        expect(getBool(input, selector("isAccessibilityFocused"))).toBe(true);

        const option = getAt(children, selector("objectAtIndex:"), 3n)!;
        expect(strOf(get(option, selector("accessibilityRole")))).toBe("AXRadioButton");
        expect(getBool(option, selector("isAccessibilitySelected"))).toBe(true);

        detach();
        tree.destroy();
        run(view, selector("release"));
      });
    },
  );

  test.if(process.platform === "darwin")("CoreText loads genuine Georgia serif metrics for Text serif", async () => {
    const metrics = await loadTextMetrics();
    const layout = new Layout(metrics, { anchor: 0, caret: 0 }, lookOf());
    const el = { type: "Text", props: { size: "xl", serif: true, children: [{ type: "text", props: { value: "Saltwater Hymns" } }] } };
    const block = layout.screen([el], 600);
    const drawn = layout.draw(block, 0, 0, 0, 200);
    const line = drawn.find((s): s is TextLine => "text" in s && s.text === "Saltwater Hymns")!;
    expect(line.serif).toBe(true);
    expect(line.width).toBeCloseTo(metrics.width("Saltwater Hymns", lookOf().textSize.xl, false, false, true), 2);
  });

  test.if(process.platform === "darwin")("CoreGraphics draws downward shadow pixels below elevated Surface", async () => {
    const { bitmapContext, drawArea, releaseContext } = await import("@doomed/window/macos/draw");
    const w = 160;
    const hPx = 160;
    const pixels = new Uint8Array(w * hPx * 4);
    const ctx = bitmapContext(pixels, w, hPx, w * 4, 1);
    try {
      drawArea(
        ctx,
        [{ x: 40, y: 40, width: 80, height: 60, color: 0xffffff, radius: 12, shadow: "lg" }],
        { x: 0, y: 0, width: w, height: hPx },
        0xffffff,
        1,
      );
    } finally {
      releaseContext(ctx);
    }
    const belowIdx = (106 * w + 80) * 4;
    const belowMin = Math.min(pixels[belowIdx]!, pixels[belowIdx + 1]!, pixels[belowIdx + 2]!);
    const cornerIdx = (5 * w + 5) * 4;
    const cornerMin = Math.min(pixels[cornerIdx]!, pixels[cornerIdx + 1]!, pixels[cornerIdx + 2]!);
    expect(cornerMin).toBe(255);
    expect(belowMin).toBeLessThan(245);
  });

  test.if(process.platform === "darwin")("CoreGraphics shapesToPng rasterizes ImageShape, broken-image fallback, and mono text", async () => {
    const { shapesToPng } = await import("@doomed/window/macos/draw");
    const png1x1 =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
    const bytes = shapesToPng(
      [
        { x: 10, y: 10, width: 32, height: 32, image: png1x1, fit: "cover", radius: 8 },
        { x: 50, y: 10, width: 32, height: 32, image: "https://offline.invalid/missing.png", fit: "contain" },
        { x: 10, y: 50, width: 120, height: 18, text: "mono_code()", size: 14, bold: false, mono: true, color: 0x111111 },
      ],
      { width: 200, height: 100 },
      0xffffff,
    );
    expect(bytes.byteLength).toBeGreaterThan(100);
    expect(bytes[0]).toBe(0x89);
    expect(bytes[1]).toBe(0x50);
  });

  test.if(process.platform === "darwin")("AVAudioPlayer plays a file, goes to another time and says when it ends", async () => {
    const { openSound } = await import("@doomed/window/macos/sound");
    // Half a second of silence, as a WAV file.
    const samples = 4_000;
    const wav = Buffer.alloc(44 + samples * 2);
    wav.write("RIFF", 0);
    wav.writeUInt32LE(36 + samples * 2, 4);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8_000, 24);
    wav.writeUInt32LE(16_000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(samples * 2, 40);
    const player = openSound(wav);
    expect(player.duration).toBeCloseTo(0.5);
    player.set(1.5, 0.5);
    player.time = 0.2;
    expect(player.time).toBeCloseTo(0.2);
    player.play();
    expect(player.isPlaying).toBe(true);
    await Bun.sleep(800);
    expect(player.isPlaying).toBe(false);
    player.close();
    expect(() => openSound(Buffer.from("no sound"))).toThrow("macOS doesn't know this kind of sound file");
  });

  test.if(process.platform === "darwin")("an image from the web is drawn after it arrives", async () => {
    const { shapesToImage } = await import("@doomed/window/macos/draw");
    const { RemoteImages } = await import("@doomed/window/remote");
    const size = { width: 20, height: 20 };
    const red = shapesToImage([{ x: 0, y: 0, ...size, color: 0xff0000 }], size, 0xffffff);
    const arrived = Promise.withResolvers<void>();
    const images = new RemoteImages(arrived.resolve, undefined, async () => red);
    const shapes = [{ x: 0, y: 0, ...size, image: "https://example.com/red.png", fit: "cover" as const }];
    const draw = () => Buffer.from(shapesToImage(images.place(shapes), size, 0xffffff));
    const waiting = draw();
    await arrived.promise;
    const shown = draw();
    expect(shown.equals(waiting)).toBe(false);
    const inside = shapesToImage([{ ...shapes[0]!, image: `data:image/png;base64,${Buffer.from(red).toString("base64")}` }], size, 0xffffff);
    expect(shown.equals(Buffer.from(inside))).toBe(true);
  });
});
