// @experiment-exempt: fixes the gray box that `Image` showed for web addresses, which its types already allowed
// Gets files from the web for the window, which can't wait for them while it draws.
import type { Shape } from ".";

const TIMEOUT_MS = 30_000;
const MAX_FILE = 64 * 1024 * 1024;
/** Images that don't show go when all together are larger than this. */
const MAX_BYTES = 64 * 1024 * 1024;
const RETRY_MS = 30_000;

/** An image that isn't there yet, or never will be. */
const MISSING = "remote:missing";

const isRemote = (url: string) => /^https?:/i.test(url);

export async function download(url: string): Promise<Uint8Array> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`The server answered with ${response.status}`);
  if (Number(response.headers.get("content-length")) > MAX_FILE) throw new Error("It's larger than 64 MB");
  const bytes = await response.bytes();
  if (bytes.byteLength > MAX_FILE) throw new Error("It's larger than 64 MB");
  return bytes;
}

interface RemoteImage {
  /** What stands for the image in a shape. It changes when the image arrives, so that the window draws it again. */
  name: string;
  bytes: number;
  failedAt?: number;
  usedIn: number;
}

const arrived = new Map<string, Uint8Array>();
/** The file that a shape from `RemoteImages` stands for. */
export const arrivedImage = (name: string): Uint8Array | undefined => arrived.get(name);
let count = 0;

export class RemoteImages {
  private readonly images = new Map<string, RemoteImage>();
  private bytes = 0;
  private frame = 0;

  constructor(
    /** Draws the window again. */
    private readonly onArrive: () => void,
    private readonly now: () => number = () => performance.now(),
    private readonly load: (url: string) => Promise<Uint8Array> = download,
  ) {}

  /** The shapes of a frame, with the images that have arrived. It asks for the others. */
  place(shapes: Shape[]): Shape[] {
    let placed: Shape[] | undefined;
    for (const [index, shape] of shapes.entries()) {
      if (!("image" in shape) || !isRemote(shape.image)) continue;
      if (!placed) {
        placed = shapes.slice();
        this.frame++;
      }
      placed[index] = { ...shape, image: this.nameOf(shape.image) };
    }
    if (placed && this.bytes > MAX_BYTES) this.tidy();
    return placed ?? shapes;
  }

  private nameOf(url: string): string {
    let image = this.images.get(url);
    if (!image || (image.failedAt !== undefined && this.now() - image.failedAt > RETRY_MS)) {
      this.images.set(url, (image = { name: MISSING, bytes: 0, usedIn: this.frame }));
      void this.get(url, image);
    }
    image.usedIn = this.frame;
    return image.name;
  }

  private async get(url: string, image: RemoteImage): Promise<void> {
    try {
      const bytes = await this.load(url);
      const name = `remote:${++count}`;
      arrived.set(name, bytes);
      this.bytes += bytes.byteLength;
      Object.assign(image, { name, bytes: bytes.byteLength });
      this.onArrive();
    } catch (error) {
      image.failedAt = this.now();
      console.error(`The image ${url.slice(0, 200)} can't be loaded.`, error);
    }
  }

  private tidy(): void {
    for (const [url, { name, bytes, usedIn }] of this.images) {
      if (usedIn === this.frame || bytes === 0) continue;
      this.images.delete(url);
      arrived.delete(name);
      this.bytes -= bytes;
    }
  }
}

/** The same shapes with the images from the web in them, for a picture that has no window to wait for them. */
export async function withRemoteImages(shapes: Shape[]): Promise<Shape[]> {
  const urls = new Set(shapes.flatMap((shape) => ("image" in shape && isRemote(shape.image) ? [shape.image] : [])));
  const files = new Map<string, string>();
  await Promise.all(
    [...urls].map(async (url) => {
      try {
        files.set(url, `data:;base64,${Buffer.from(await download(url)).toString("base64")}`);
      } catch {
        // It shows a gray box, as in the window.
      }
    }),
  );
  return files.size === 0 ? shapes : shapes.map((shape) => ("image" in shape ? { ...shape, image: files.get(shape.image) ?? shape.image } : shape));
}
