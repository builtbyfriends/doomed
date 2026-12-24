// Draws the window's content into IOSurface-backed pictures and presents them via CALayer.
// First launch frame uses CoreGraphics for instant cold start and low idle RAM; once interactive,
// Metal warms up in a worker and handles boxes, glyph-atlas text, scroll blits, and packed batches.
import { dlopen, type Pointer } from "bun:ffi";
import { reaches, repaint } from "../changes";
import { bitmapContext, drawArea, releaseContext, srgb } from "./draw";
import { Gpu, startGpu } from "./gpu";
import { trimTextCache } from "./text";
import { getClass, message, nsString, selector, type ObjectPointer, withAutoreleasePool } from "../objc";
import type { ShmHost } from "../shm";
import type { Area, BatchShape, Line, Shape, Size } from "..";

const { symbols: surfaces } = dlopen("/System/Library/Frameworks/IOSurface.framework/IOSurface", {
  IOSurfaceCreate: { args: ["ptr"], returns: "ptr" },
  IOSurfaceGetBaseAddress: { args: ["ptr"], returns: "ptr" },
  IOSurfaceGetBytesPerRow: { args: ["ptr"], returns: "u64" },
  IOSurfaceIsInUse: { args: ["ptr"], returns: "bool" },
  IOSurfaceLock: { args: ["ptr", "u32", "ptr"], returns: "i32" },
  IOSurfaceUnlock: { args: ["ptr", "u32", "ptr"], returns: "i32" },
  IOSurfaceSetValue: { args: ["ptr", "ptr", "ptr"], returns: "void" },
});
const { symbols: colors } = dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", {
  CGColorSpaceCopyPropertyList: { args: ["ptr"], returns: "ptr" },
});
const { symbols: memory } = dlopen("/usr/lib/libSystem.B.dylib", {
  memmove: { args: ["ptr", "ptr", "u64"], returns: "ptr" },
});

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const setObject = message({ args: ["ptr", "ptr", "ptr"], returns: "void" });
const setPair = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "void" });
const setFlag = message({ args: ["ptr", "ptr", "bool"], returns: "void" });
const setNumber = message({ args: ["ptr", "ptr", "f64"], returns: "void" });
const numberFrom = message({ args: ["ptr", "ptr", "i64"], returns: "ptr" });
const run = message({ args: ["ptr", "ptr"], returns: "void" });

/** "BGRA", 8 bits for each. */
const PIXEL_FORMAT = 0x42475241;
const BYTES_PER_PIXEL = 4;
/** One that shows, two that macOS may still be reading, and one to draw in. It only makes as many as it needs. */
const MAX_PICTURES = 4;
const MANY_LINES = 300;
const MANY_RECTS = 64;

interface Picture {
  surface: ObjectPointer;
  context: ObjectPointer;
  pixels: Pointer;
  bytesPerRow: number;
  rows: number;
  texture?: ObjectPointer;
  shapes?: Shape[];
}

export class Pictures {
  private all: Picture[] = [];
  private shown: Picture | undefined;
  private size: Size & { scale: number } = { width: 0, height: 0, scale: 0 };
  private gpu: Gpu | undefined;
  private starting: Promise<void> | undefined;
  private framesShown = 0;

  constructor(
    private readonly layer: ObjectPointer,
    private background: number,
    private readonly manyLines = MANY_LINES,
    private readonly manyRects = MANY_RECTS,
    private readonly shm?: ShmHost,
    /** What is behind the window shows where nothing is drawn. */
    private readonly isClear = false,
  ) {
    withAutoreleasePool(() => setObject(layer, selector("setContentsGravity:"), nsString("topLeft")));
  }

  private get gpuAllowed(): boolean {
    return Number.isFinite(this.manyLines) || Number.isFinite(this.manyRects);
  }

  /** The next picture has another color behind its shapes. */
  setBackground(color: number): void {
    if (color === this.background) return;
    this.background = color;
    for (const picture of this.all) picture.shapes = undefined;
  }

  /** Shows shapes. Returns false if the display still uses every picture. */
  show(shapes: Shape[], size: Size, scale: number): boolean {
    if (size.width !== this.size.width || size.height !== this.size.height || scale !== this.size.scale) {
      this.gpu?.finish();
      this.all.forEach(release);
      this.all = [];
      this.shown = undefined;
      this.size = { ...size, scale };
    }
    if (size.width <= 0 || size.height <= 0) return true;
    const picture = this.free();
    if (!picture) return false;

    const pixelSize = { width: Math.ceil(size.width * scale), height: Math.ceil(size.height * scale) };
    const ownDiff = picture.shapes ? repaint(picture.shapes, shapes, size, scale) : undefined;
    // Warm up Metal in a background worker once the app becomes interactive (keeping cold launch & idle RAM untouched).
    if (this.gpuAllowed && !this.starting && (this.framesShown > 0 || this.hasHeavyShapes(shapes))) void this.prepareGpu();
    this.framesShown++;

    withAutoreleasePool(() => {
      let locked = false;
      const lock = () => {
        if (locked) return;
        this.gpu?.finish();
        surfaces.IOSurfaceLock(picture.surface, 0, null);
        locked = true;
      };
      const unlock = () => {
        if (!locked) return;
        surfaces.IOSurfaceUnlock(picture.surface, 0, null);
        locked = false;
      };

      // Try unified single-pass Metal rendering first (boxes, glyph-atlas text, batches, polylines, plus scroll blit).
      let paintedOnGpu = false;
      if (this.gpu && this.gpuAllowed) {
        const shown = this.shown;
        if (ownDiff && ownDiff.moved === 0) {
          paintedOnGpu = this.drawFrameGpu(picture, pixelSize, shapes, ownDiff.areas, scale);
        } else if (shown?.shapes) {
          // Scrolling or fresh picture after rest: diff against the 1-frame-ago shown picture and GPU-blit unchanged pixels.
          const shownDiff = repaint(shown.shapes, shapes, size, scale);
          shown.texture ??= this.gpu.textureOf(shown.surface, pixelSize.width, pixelSize.height);
          const scrollCopy = { source: shown.texture, shiftY: Math.round(shownDiff.moved * scale) };
          paintedOnGpu = this.drawFrameGpu(picture, pixelSize, shapes, shownDiff.areas, scale, scrollCopy);
        } else {
          paintedOnGpu = this.drawFrameGpu(picture, pixelSize, shapes, [{ x: 0, y: 0, ...size }], scale);
        }
      }

      if (!paintedOnGpu) {
        const { moved, areas } = ownDiff ?? { moved: 0, areas: [{ x: 0, y: 0, ...size }] };
        if (moved !== 0) {
          lock();
          move(picture, Math.round(moved * scale));
        }
        for (const area of areas) {
          const [x, y] = [Math.floor(area.x), Math.floor(area.y)];
          const whole = { x, y, width: Math.ceil(area.x + area.width) - x, height: Math.ceil(area.y + area.height) - y };
          lock();
          drawArea(
            picture.context,
            shapes,
            whole,
            this.isClear ? undefined : this.background,
            scale,
            {
              lines: (lines, within) => this.drawManyLines(picture, pixelSize, lines, within, unlock, lock),
              batch: (batch, within) => this.drawManyBatch(picture, pixelSize, batch, within, unlock, lock),
            },
            this.shm,
          );
        }
      }
      unlock();
      picture.shapes = shapes;
      this.shown = picture;

      const transaction = getClass("CATransaction");
      run(transaction, selector("begin"));
      setFlag(transaction, selector("setDisableActions:"), true);
      setNumber(this.layer, selector("setContentsScale:"), scale);
      setObject(this.layer, selector("setContents:"), picture.surface);
      run(transaction, selector("commit"));
      run(transaction, selector("flush"));
    });
    return true;
  }

  prepareGpu(): Promise<void> {
    return (this.starting ??= startGpu(this.shm).then((gpu) => void (this.gpu = gpu), console.error));
  }

  /** Waits until any scheduled GPU work has finished, so CPU readers see the final pixels. */
  finish(): void {
    this.gpu?.finish();
  }

  private hasHeavyShapes(shapes: Shape[]): boolean {
    let lineRun = 0;
    for (const shape of shapes) {
      if ("batch" in shape && shape.count >= this.manyRects) return true;
      if ("points" in shape) {
        if (++lineRun >= this.manyLines) return true;
      } else lineRun = 0;
    }
    return false;
  }

  /** Draws all dirty areas of a frame (plus optional scroll blit) on Metal in a single command buffer. */
  private drawFrameGpu(
    picture: Picture,
    pixelSize: Size,
    shapes: Shape[],
    areas: Area[],
    scale: number,
    scrollCopy?: { source: ObjectPointer; shiftY: number },
  ): boolean {
    if (!this.gpu || !this.gpuAllowed) return false;
    const batches: { area: Area; shapes: Shape[] }[] = [];
    for (const area of areas) {
      const [x, y] = [Math.floor(area.x), Math.floor(area.y)];
      const whole = { x, y, width: Math.ceil(area.x + area.width) - x, height: Math.ceil(area.y + area.height) - y };
      const visible: Shape[] = [];
      for (const shape of shapes) if (reaches(shape, whole)) visible.push(shape);
      batches.push({ area: whole, shapes: visible });
    }
    if (batches.length === 0 && !scrollCopy) return true;
    picture.texture ??= this.gpu.textureOf(picture.surface, pixelSize.width, pixelSize.height);
    return this.gpu.drawFrame(picture.texture, pixelSize, batches, this.background, scale, scrollCopy, this.isClear);
  }

  private drawManyLines(picture: Picture, pixelSize: Size, lines: Line[], area: Area, unlock: () => void, lock: () => void): boolean {
    if (lines.length < this.manyLines || !lines.every(Gpu.canDraw)) return false;
    void this.prepareGpu();
    if (!this.gpu) return false;
    picture.texture ??= this.gpu.textureOf(picture.surface, pixelSize.width, pixelSize.height);
    unlock();
    this.gpu.draw(picture.texture, pixelSize, lines, area, this.size.scale);
    lock();
    return true;
  }

  private drawManyBatch(picture: Picture, pixelSize: Size, shape: BatchShape, area: Area, unlock: () => void, lock: () => void): boolean {
    if (shape.count < this.manyRects) return false;
    void this.prepareGpu();
    if (!this.gpu) return false;
    picture.texture ??= this.gpu.textureOf(picture.surface, pixelSize.width, pixelSize.height);
    unlock();
    this.gpu.drawBatch(picture.texture, pixelSize, shape, area, this.size.scale);
    lock();
    return true;
  }

  /** Gives back memory that only fast changes need: GPU buffers & queue, shm pages, extra IOSurfaces, and CTLine cache. */
  rest(): void {
    withAutoreleasePool(() => {
      this.gpu?.rest();
      trimTextCache(true);
      const hasShmShown = this.shown?.shapes?.some((shape) => "batch" in shape && shape.shm !== undefined) ?? false;
      if (!hasShmShown) this.shm?.adviseFree();
      for (const picture of this.all.filter((picture) => picture !== this.shown)) {
        release(picture);
        this.all.splice(this.all.indexOf(picture), 1);
      }
    });
  }

  private free(): Picture | undefined {
    const found = this.all.find((picture) => picture !== this.shown && !surfaces.IOSurfaceIsInUse(picture.surface));
    if (found || this.all.length === MAX_PICTURES) return found;
    const made = create(Math.ceil(this.size.width * this.size.scale), Math.ceil(this.size.height * this.size.scale), this.size.scale, this.isClear);
    this.all.push(made);
    return made;
  }
}

function create(width: number, height: number, scale: number, isClear: boolean): Picture {
  return withAutoreleasePool(() => {
    const properties = get(getClass("NSMutableDictionary"), selector("dictionary"))!;
    const set = (key: string, value: number) =>
      setPair(properties, selector("setObject:forKey:"), numberFrom(getClass("NSNumber"), selector("numberWithLongLong:"), value), nsString(key));
    set("IOSurfaceWidth", width);
    set("IOSurfaceHeight", height);
    set("IOSurfaceBytesPerElement", BYTES_PER_PIXEL);
    set("IOSurfacePixelFormat", PIXEL_FORMAT);
    const surface = surfaces.IOSurfaceCreate(properties);
    if (!surface) throw new Error(`macOS has no memory for a picture of ${width} by ${height}`);
    const space = colors.CGColorSpaceCopyPropertyList(srgb());
    surfaces.IOSurfaceSetValue(surface, nsString("IOSurfaceColorSpace"), space);
    get(space, selector("autorelease"));
    const pixels = surfaces.IOSurfaceGetBaseAddress(surface) as Pointer;
    const bytesPerRow = Number(surfaces.IOSurfaceGetBytesPerRow(surface));
    return { surface, pixels, bytesPerRow, rows: height, context: bitmapContext(pixels, width, height, bytesPerRow, scale, isClear) };
  });
}

/** Moves all pixels down, or up. The rows that nothing moves to keep what they have. */
function move({ pixels, bytesPerRow, rows }: Picture, by: number): void {
  const at = (row: number) => (pixels + row * bytesPerRow) as Pointer;
  memory.memmove(at(Math.max(0, by)), at(Math.max(0, -by)), (rows - Math.abs(by)) * bytesPerRow);
}

function release({ surface, context, texture }: Picture): void {
  if (texture) run(texture, selector("release"));
  releaseContext(context);
  run(surface, selector("release"));
}
