// CoreText -> Metal R8Unorm glyph atlas. Rasterizes each unique (font, glyph, scale) once
// into a linear MTLBuffer-backed R8Unorm texture so Metal draws all UI text in one instanced pass.
import { dlopen, toArrayBuffer, type Pointer } from "bun:ffi";
import { srgb } from "./draw";
import { boldKey, type Bold } from "../../text";
import { currentFonts, linesOf, textAscent, textLineHeight } from "./text";
import { getClass, message, nsString, selector, type ObjectPointer, withAutoreleasePool } from "../objc";
import type { TextLine } from "..";

const { symbols: ct } = dlopen("/System/Library/Frameworks/CoreText.framework/CoreText", {
  CTLineGetGlyphRuns: { args: ["ptr"], returns: "ptr" },
  CTRunGetGlyphCount: { args: ["ptr"], returns: "i64" },
  CTRunGetAttributes: { args: ["ptr"], returns: "ptr" },
  CTRunGetGlyphs: { args: ["ptr", "i64", "i64", "ptr"], returns: "void" },
  CTRunGetPositions: { args: ["ptr", "i64", "i64", "ptr"], returns: "void" },
  CTFontGetBoundingRectsForGlyphs: { args: ["ptr", "u32", "ptr", "ptr", "i64"], returns: "void" },
  CTFontDrawGlyphs: { args: ["ptr", "ptr", "ptr", "u64", "ptr"], returns: "void" },
  CTFontGetSymbolicTraits: { args: ["ptr"], returns: "u32" },
});
const { symbols: cg } = dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", {
  CGBitmapContextCreate: { args: ["ptr", "u64", "u64", "u64", "u64", "ptr", "u32"], returns: "ptr" },
  CGContextScaleCTM: { args: ["ptr", "f64", "f64"], returns: "void" },
  CGContextSaveGState: { args: ["ptr"], returns: "void" },
  CGContextRestoreGState: { args: ["ptr"], returns: "void" },
  CGContextSetRGBFillColor: { args: ["ptr", "f64", "f64", "f64", "f64"], returns: "void" },
  CGContextRelease: { args: ["ptr"], returns: "void" },
});
const { symbols: cf } = dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", {
  CFArrayGetCount: { args: ["ptr"], returns: "i64" },
  CFArrayGetValueAtIndex: { args: ["ptr", "i64"], returns: "ptr" },
});

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getObject = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });
const setInteger = message({ args: ["ptr", "ptr", "u64"], returns: "void" });
const run = message({ args: ["ptr", "ptr"], returns: "void" });
const makeBuffer = message({ args: ["ptr", "ptr", "u64", "u64"], returns: "ptr" });
const describeTexture = message({ args: ["ptr", "ptr", "u64", "u64", "u64", "bool"], returns: "ptr" });
const makeLinearTex = message({ args: ["ptr", "ptr", "ptr", "u64", "u64"], returns: "ptr" });

// Metal & CoreText constants.
const R8_UNORM = 10;
const USAGE_SHADER_READ = 1;
const STORAGE_SHARED = 0;
const ALPHA_NONE_SKIP_FIRST = 6;
const BYTE_ORDER_32_LITTLE = 2 << 12;
const COLOR_GLYPHS_TRAIT = 1 << 13;
const ATLAS_SIZE = 1024;
/** Largest single glyph we rasterize into the atlas (in physical pixels). */
const SCRATCH_SIZE = 160;
const MAX_CACHED_LINES = 2_000;

export interface AtlasGlyph {
  ax: number;
  ay: number;
  w: number;
  h: number;
  /** Offset from penX (rightward) in physical pixels. */
  ox: number;
  /** Top edge above baseline (upward in CG coords) in physical pixels, so screen top = baselineY - top. */
  top: number;
}

export interface ShapedGlyph {
  glyph: AtlasGlyph;
  /** Integer physical-pixel x offset from line origin (subpixel phase baked into glyph). */
  px: number;
  /** Baseline y offset from top of TextLine in logical points. */
  baseline: number;
}

interface LineLayout {
  glyphs: ShapedGlyph[];
}

export class GlyphAtlas {
  readonly texture: ObjectPointer;
  private readonly buffer: ObjectPointer;
  private readonly pixels: Uint8Array;
  private readonly entries = new Map<string, AtlasGlyph | null>();
  private layouts = new Map<string, LineLayout | null>();
  private olderLayouts = new Map<string, LineLayout | null>();
  private scale = 0;
  private dark = true;
  private fonts = 0;
  private cursorX = 1;
  private cursorY = 1;
  private rowHeight = 0;

  // Scratch buffers and persistent sRGB BGRA CGBitmapContext matching CoreGraphics font smoothing.
  private readonly oneGlyph = new Uint16Array(1);
  private readonly onePos = new Float64Array(2);
  private readonly oneBox = new Float64Array(4);
  private readonly scratch = new Uint8Array(SCRATCH_SIZE * SCRATCH_SIZE * 4);
  private readonly scratchCtx: ObjectPointer;
  private runGlyphs = new Uint16Array(128);
  private runPositions = new Float64Array(256);
  private needsClear = false;

  constructor(device: ObjectPointer) {
    this.buffer = makeBuffer(device, selector("newBufferWithLength:options:"), ATLAS_SIZE * ATLAS_SIZE, STORAGE_SHARED)!;
    this.pixels = new Uint8Array(toArrayBuffer(get(this.buffer, selector("contents")) as Pointer, 0, ATLAS_SIZE * ATLAS_SIZE));
    this.scratchCtx = cg.CGBitmapContextCreate(
      this.scratch,
      BigInt(SCRATCH_SIZE),
      BigInt(SCRATCH_SIZE),
      8n,
      BigInt(SCRATCH_SIZE * 4),
      srgb(),
      ALPHA_NONE_SKIP_FIRST | BYTE_ORDER_32_LITTLE,
    )!;
    this.texture = withAutoreleasePool(() => {
      const desc = describeTexture(getClass("MTLTextureDescriptor"), selector("texture2DDescriptorWithPixelFormat:width:height:mipmapped:"), R8_UNORM, ATLAS_SIZE, ATLAS_SIZE, false)!;
      setInteger(desc, selector("setUsage:"), USAGE_SHADER_READ);
      setInteger(desc, selector("setStorageMode:"), STORAGE_SHARED);
      return makeLinearTex(this.buffer, selector("newTextureWithDescriptor:offset:bytesPerRow:"), desc, 0n, BigInt(ATLAS_SIZE))!;
    });
  }

  /** Resets the atlas if display scale, light/dark theme polarity or the app's fonts changed, or if a previous frame filled it up. */
  prepare(scale: number, dark: boolean): void {
    if (this.scale === scale && this.dark === dark && this.fonts === currentFonts() && !this.needsClear) return;
    this.scale = scale;
    this.dark = dark;
    this.fonts = currentFonts();
    this.clear();
  }

  clear(): void {
    this.entries.clear();
    this.layouts.clear();
    this.olderLayouts.clear();
    this.pixels.fill(0);
    this.cursorX = 1;
    this.cursorY = 1;
    this.rowHeight = 0;
    this.needsClear = false;
  }

  trim(): void {
    this.olderLayouts.clear();
  }

  /** Returns the shaped atlas glyphs for a TextLine, or null if it needs CoreGraphics (e.g. color emoji or huge glyph). */
  layout(shape: TextLine, scale: number, dark: boolean): ShapedGlyph[] | null {
    this.prepare(scale, dark);
    const mono = Boolean(shape.mono);
    const serif = Boolean(shape.serif);
    const italic = Boolean(shape.italic);
    const key = `${shape.size} ${boldKey(shape.bold)} ${mono ? 1 : 0} ${serif ? 1 : 0} ${italic ? 1 : 0} ${shape.text}`;
    let found = this.layouts.get(key);
    if (found !== undefined) return found ? found.glyphs : null;
    found = this.olderLayouts.get(key);
    if (found !== undefined) {
      this.olderLayouts.delete(key);
      this.layouts.set(key, found);
      return found ? found.glyphs : null;
    }
    if (this.layouts.size >= MAX_CACHED_LINES) {
      this.olderLayouts = this.layouts;
      this.layouts = new Map();
    }
    const built = this.shapeText(shape.text, shape.size, shape.bold, mono, serif, italic, scale);
    this.layouts.set(key, built);
    return built ? built.glyphs : null;
  }

  private shapeText(text: string, size: number, bold: Bold, mono: boolean, serif: boolean, italic: boolean, scale: number): LineLayout | null {
    return withAutoreleasePool(() => {
      const ctLines = linesOf(text, size, bold, mono, serif, italic);
      const ascent = textAscent(size, bold, mono, serif, italic);
      const height = textLineHeight(size, bold, mono, serif, italic);
      const result: ShapedGlyph[] = [];
      const fontKey = nsString("NSFont");

      for (let lineIndex = 0; lineIndex < ctLines.length; lineIndex++) {
        const baseline = ascent + lineIndex * height;
        const runs = ct.CTLineGetGlyphRuns(ctLines[lineIndex]!)!;
        const runCount = Number(cf.CFArrayGetCount(runs));
        for (let r = 0; r < runCount; r++) {
          const ctRun = cf.CFArrayGetValueAtIndex(runs, BigInt(r))!;
          const count = Number(ct.CTRunGetGlyphCount(ctRun));
          if (count <= 0) continue;
          const attrs = ct.CTRunGetAttributes(ctRun)!;
          const font = getObject(attrs, selector("objectForKey:"), fontKey);
          if (!font) return null;
          // Color bitmap fonts (e.g. Apple Color Emoji) fall back to CoreGraphics.
          if ((ct.CTFontGetSymbolicTraits(font) & COLOR_GLYPHS_TRAIT) !== 0) return null;

          if (count > this.runGlyphs.length) {
            this.runGlyphs = new Uint16Array(count);
            this.runPositions = new Float64Array(count * 2);
          }
          ct.CTRunGetGlyphs(ctRun, 0n, 0n, this.runGlyphs);
          ct.CTRunGetPositions(ctRun, 0n, 0n, this.runPositions);

          for (let i = 0; i < count; i++) {
            // Quantize horizontal subpixel position to 4 phases (0, 0.25, 0.5, 0.75 px) for exact kerning.
            const q = Math.round(this.runPositions[i * 2]! * scale * 4);
            const px = Math.floor(q / 4);
            const phase = q - px * 4;
            const entry = this.rasterize(font, this.runGlyphs[i]!, phase, scale);
            if (entry === null) return null;
            if (entry.w > 0 && entry.h > 0) {
              result.push({ glyph: entry, px, baseline: baseline - this.runPositions[i * 2 + 1]! });
            }
          }
        }
      }
      return { glyphs: result };
    });
  }

  private rasterize(font: ObjectPointer, glyphId: number, phase: number, scale: number): AtlasGlyph | null {
    const key = `${font}:${glyphId}:${phase}`;
    const known = this.entries.get(key);
    if (known !== undefined) return known;

    this.oneGlyph[0] = glyphId;
    ct.CTFontGetBoundingRectsForGlyphs(font, 0, this.oneGlyph, this.oneBox, 1n);
    const ox = this.oneBox[0]!;
    const oy = this.oneBox[1]!;
    const bw = this.oneBox[2]!;
    const bh = this.oneBox[3]!;
    if (bw <= 0 || bh <= 0) {
      const empty: AtlasGlyph = { ax: 0, ay: 0, w: 0, h: 0, ox: 0, top: 0 };
      this.entries.set(key, empty);
      return empty;
    }
    const subX = phase * 0.25;
    const px0 = Math.floor(ox * scale + subX) - 1;
    const py0 = Math.floor(oy * scale) - 1;
    const px1 = Math.ceil((ox + bw) * scale + subX) + 1;
    const py1 = Math.ceil((oy + bh) * scale) + 1;
    const w = px1 - px0;
    const h = py1 - py0;
    if (w > SCRATCH_SIZE || h > SCRATCH_SIZE) {
      this.entries.set(key, null);
      return null;
    }

    // Shelf-pack into the 1024x1024 atlas with 1px gutter.
    if (this.cursorX + w + 1 > ATLAS_SIZE) {
      this.cursorX = 1;
      this.cursorY += this.rowHeight + 1;
      this.rowHeight = 0;
    }
    if (this.cursorY + h + 1 > ATLAS_SIZE) {
      // Atlas full: mark for reset at the start of the next frame and fall back to CoreGraphics for this frame.
      this.needsClear = true;
      return null;
    }
    const ax = this.cursorX;
    const ay = this.cursorY;
    this.cursorX += w + 1;
    if (h > this.rowHeight) this.rowHeight = h;

    // Clear only the top-left w×h region of the reusable sRGB scratch bitmap (black for dark theme, white for light theme).
    const bgByte = this.dark ? 0 : 255;
    for (let row = 0; row < h; row++) {
      const base = row * SCRATCH_SIZE * 4;
      this.scratch.fill(bgByte, base, base + w * 4);
    }
    cg.CGContextSaveGState(this.scratchCtx);
    cg.CGContextScaleCTM(this.scratchCtx, scale, scale);
    const fg = this.dark ? 1 : 0;
    cg.CGContextSetRGBFillColor(this.scratchCtx, fg, fg, fg, 1);
    this.onePos[0] = (subX - px0) / scale;
    this.onePos[1] = (SCRATCH_SIZE - h - py0) / scale;
    ct.CTFontDrawGlyphs(font, this.oneGlyph, this.onePos, 1n, this.scratchCtx);
    cg.CGContextRestoreGState(this.scratchCtx);

    // Extract smoothed coverage from the green channel directly into the linear MTLBuffer-backed R8Unorm texture.
    if (this.dark) {
      for (let row = 0; row < h; row++) {
        const srcRow = row * SCRATCH_SIZE * 4 + 1;
        const dstRow = (ay + row) * ATLAS_SIZE + ax;
        for (let col = 0; col < w; col++) this.pixels[dstRow + col] = this.scratch[srcRow + col * 4]!;
      }
    } else {
      for (let row = 0; row < h; row++) {
        const srcRow = row * SCRATCH_SIZE * 4 + 1;
        const dstRow = (ay + row) * ATLAS_SIZE + ax;
        for (let col = 0; col < w; col++) this.pixels[dstRow + col] = 255 - this.scratch[srcRow + col * 4]!;
      }
    }

    const entry: AtlasGlyph = { ax, ay, w, h, ox: px0, top: py1 };
    this.entries.set(key, entry);
    return entry;
  }

  release(): void {
    cg.CGContextRelease(this.scratchCtx);
    run(this.texture, selector("release"));
    run(this.buffer, selector("release"));
  }
}
