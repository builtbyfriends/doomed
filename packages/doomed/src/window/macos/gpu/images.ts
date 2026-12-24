// Images as Metal textures. CoreGraphics draws each one once, as large as it shows, and the GPU copies it from there.
import { toArrayBuffer, type Pointer } from "bun:ffi";
import { bitmapContext, drawImage, releaseContext } from "../draw";
import { getClass, message, selector, type ObjectPointer, withAutoreleasePool } from "../../objc";
import type { ImageShape } from "../..";

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const run = message({ args: ["ptr", "ptr"], returns: "void" });
const setInteger = message({ args: ["ptr", "ptr", "u64"], returns: "void" });
const makeBuffer = message({ args: ["ptr", "ptr", "u64", "u64"], returns: "ptr" });
const describeTexture = message({ args: ["ptr", "ptr", "u64", "u64", "u64", "bool"], returns: "ptr" });
const makeLinearTexture = message({ args: ["ptr", "ptr", "ptr", "u64", "u64"], returns: "ptr" });

// Values from the Metal headers.
const BGRA8 = 80;
const USAGE_SHADER_READ = 1;
const STORAGE_SHARED = 0;
/** What a row of pixels must be a multiple of on all Macs. */
const ROW_ALIGN = 256;
/** The CPU draws images that are larger than this on a side. */
const MAX_SIDE = 8_192;
const MAX_BYTES = 64 * 1024 * 1024;

interface Entry {
  buffer: ObjectPointer;
  texture: ObjectPointer;
  bytes: number;
  usedIn: number;
}

export class ImageTextures {
  /** By source, and then by size and fit. */
  private readonly entries = new Map<string, Map<string, Entry>>();
  private bytes = 0;
  private frame = 0;

  constructor(private readonly device: ObjectPointer) {}

  /** Returns nothing for an image that is too large. */
  textureOf({ image, width, height, fit = "cover" }: ImageShape, scale: number): ObjectPointer | undefined {
    const [columns, rows] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
    if (columns > MAX_SIDE || rows > MAX_SIDE) return undefined;
    let sizes = this.entries.get(image);
    if (!sizes) this.entries.set(image, (sizes = new Map()));
    const key = `${columns}x${rows} ${fit}`;
    let entry = sizes.get(key);
    if (!entry) {
      sizes.set(key, (entry = this.make(image, columns, rows, fit)));
      this.bytes += entry.bytes;
    }
    entry.usedIn = this.frame;
    return entry.texture;
  }

  /** Before the first image of a frame. If there are too many images, the ones that the last frame didn't show go. */
  startFrame(): void {
    if (this.bytes > MAX_BYTES) this.drop(({ usedIn }) => usedIn !== this.frame);
    this.frame++;
  }

  release(): void {
    this.drop(() => true);
  }

  private drop(isOld: (entry: Entry) => boolean): void {
    for (const [image, sizes] of this.entries) {
      for (const [key, entry] of sizes) {
        if (!isOld(entry)) continue;
        run(entry.texture, selector("release"));
        run(entry.buffer, selector("release"));
        this.bytes -= entry.bytes;
        sizes.delete(key);
      }
      if (sizes.size === 0) this.entries.delete(image);
    }
  }

  private make(image: string, columns: number, rows: number, fit: ImageShape["fit"]): Entry {
    return withAutoreleasePool(() => {
      const bytesPerRow = Math.ceil((columns * 4) / ROW_ALIGN) * ROW_ALIGN;
      const bytes = bytesPerRow * rows;
      const buffer = makeBuffer(this.device, selector("newBufferWithLength:options:"), bytes, STORAGE_SHARED);
      if (!buffer) throw new Error(`Metal has no memory for ${bytes} bytes`);
      const pixels = get(buffer, selector("contents")) as Pointer;
      new Uint8Array(toArrayBuffer(pixels, 0, bytes)).fill(0);
      const context = bitmapContext(pixels, columns, rows, bytesPerRow, 1, true);
      drawImage(context, { x: 0, y: 0, width: columns, height: rows, image, fit });
      releaseContext(context);
      const make = selector("texture2DDescriptorWithPixelFormat:width:height:mipmapped:");
      const description = describeTexture(getClass("MTLTextureDescriptor"), make, BGRA8, columns, rows, false);
      setInteger(description, selector("setUsage:"), USAGE_SHADER_READ);
      setInteger(description, selector("setStorageMode:"), STORAGE_SHARED);
      const texture = makeLinearTexture(buffer, selector("newTextureWithDescriptor:offset:bytesPerRow:"), description, 0, bytesPerRow);
      if (!texture) throw new Error("Metal could not use the image");
      return { buffer, texture, bytes, usedIn: this.frame };
    });
  }
}
