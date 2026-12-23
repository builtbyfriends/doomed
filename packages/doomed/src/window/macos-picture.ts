// Draws the window's content into pictures of our own, and gives them to macOS. When a view draws itself, macOS keeps
// about 100 MB of pictures for it while it changes.
import { dlopen, type Pointer } from "bun:ffi";
import { repaint } from "./changes";
import { bitmapContext, drawArea, releaseContext, srgb } from "./macos-draw";
import { Gpu, startGpu } from "./macos-gpu";
import { getClass, message, nsString, selector, type ObjectPointer, withAutoreleasePool } from "./objc";
import type { Area, Line, Shape, Size } from ".";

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
/** With fewer lines, the CPU is about as fast, and the GPU would take memory for nothing. */
const MANY_LINES = 300;

interface Picture {
  surface: ObjectPointer;
  context: ObjectPointer;
  /** The first of its pixels. It stays there for as long as the picture exists. */
  pixels: Pointer;
  bytesPerRow: number;
  rows: number;
  /** For the GPU, once it drew in this picture. */
  texture?: ObjectPointer;
  /** What it has now. Nothing in a new one. */
  shapes?: Shape[];
}

export class Pictures {
  private all: Picture[] = [];
  private shown: Picture | undefined;
  private size: Size & { scale: number } = { width: 0, height: 0, scale: 0 };
  /** Nothing until it is ready, or if this Mac can't. */
  private gpu: Gpu | undefined;
  private starting: Promise<void> | undefined;

  constructor(
    private readonly layer: ObjectPointer,
    private background: number,
    private readonly manyLines = MANY_LINES,
  ) {
    // While someone resizes the window, the picture stays where it is instead of stretching.
    withAutoreleasePool(() => setObject(layer, selector("setContentsGravity:"), nsString("topLeft")));
  }

  /** The next picture has another color behind its shapes. */
  setBackground(color: number): void {
    if (color === this.background) return;
    this.background = color;
    // No shape says that everything has to be drawn again.
    for (const picture of this.all) picture.shapes = undefined;
  }

  /** Shows shapes. Returns false if the display still uses every picture. */
  show(shapes: Shape[], size: Size, scale: number): boolean {
    if (size.width !== this.size.width || size.height !== this.size.height || scale !== this.size.scale) {
      this.all.forEach(release);
      this.all = [];
      this.shown = undefined;
      this.size = { ...size, scale };
    }
    if (size.width <= 0 || size.height <= 0) return true;
    const picture = this.free();
    if (!picture) return false;

    // Each picture has what it had when it last showed, which isn't always what shows now.
    const { moved, areas } = picture.shapes ? repaint(picture.shapes, shapes, size, scale) : { moved: 0, areas: [{ x: 0, y: 0, ...size }] };
    withAutoreleasePool(() => {
      surfaces.IOSurfaceLock(picture.surface, 0, null);
      if (moved !== 0) move(picture, Math.round(moved * scale));
      for (const area of areas) drawArea(picture.context, shapes, area, this.background, scale, (lines, within) => this.drawMany(picture, lines, within));
      surfaces.IOSurfaceUnlock(picture.surface, 0, null);
      picture.shapes = shapes;
      this.shown = picture;

      const transaction = getClass("CATransaction");
      run(transaction, selector("begin"));
      // Otherwise the old picture fades into the new one.
      setFlag(transaction, selector("setDisableActions:"), true);
      setNumber(this.layer, selector("setContentsScale:"), scale);
      setObject(this.layer, selector("setContents:"), picture.surface);
      run(transaction, selector("commit"));
      // Otherwise macOS only gets the new picture when the window looks for events again.
      run(transaction, selector("flush"));
    });
    return true;
  }

  prepareGpu(): Promise<void> {
    return (this.starting ??= startGpu().then((gpu) => void (this.gpu = gpu), console.error));
  }

  /** Draws lines on the GPU if there are many. */
  private drawMany(picture: Picture, lines: Line[], area: Area): boolean {
    if (lines.length < this.manyLines || !lines.every(Gpu.canDraw)) return false;
    void this.prepareGpu();
    // Until then, the CPU does it.
    if (!this.gpu) return false;
    const { scale } = this.size;
    const size = { width: Math.ceil(this.size.width * scale), height: Math.ceil(this.size.height * scale) };
    picture.texture ??= this.gpu.textureOf(picture.surface, size.width, size.height);
    // Only one of the two can use the pixels at a time.
    surfaces.IOSurfaceUnlock(picture.surface, 0, null);
    this.gpu.draw(picture.texture, size, lines, area, scale);
    surfaces.IOSurfaceLock(picture.surface, 0, null);
    return true;
  }

  /** Gives back the memory that only fast changes need. One picture besides the one that shows is enough for the next change. */
  rest(): void {
    this.gpu?.rest();
    for (const picture of this.all.filter((picture) => picture !== this.shown).slice(1)) {
      release(picture);
      this.all.splice(this.all.indexOf(picture), 1);
    }
  }

  private free(): Picture | undefined {
    const found = this.all.find((picture) => picture !== this.shown && !surfaces.IOSurfaceIsInUse(picture.surface));
    if (found || this.all.length === MAX_PICTURES) return found;
    const made = create(Math.ceil(this.size.width * this.size.scale), Math.ceil(this.size.height * this.size.scale), this.size.scale);
    this.all.push(made);
    return made;
  }
}

function create(width: number, height: number, scale: number): Picture {
  return withAutoreleasePool(() => {
    const properties = get(getClass("NSMutableDictionary"), selector("dictionary"))!;
    const set = (key: string, value: number) =>
      setPair(properties, selector("setObject:forKey:"), numberFrom(getClass("NSNumber"), selector("numberWithLongLong:"), value), nsString(key));
    // The values of kIOSurfaceWidth and so on.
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
    return { surface, pixels, bytesPerRow, rows: height, context: bitmapContext(pixels, width, height, bytesPerRow, scale) };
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
  // The display keeps it for as long as it needs it.
  run(surface, selector("release"));
}
