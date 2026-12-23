// Draws lines on the GPU, into the same pictures that the CPU draws in. It is much faster for thousands of lines, but
// Metal takes memory and time to start, so it only starts when there are that many.
import { dlopen, toArrayBuffer, type Pointer } from "bun:ffi";
import { getClass, message, nsString, selector, type ObjectPointer, withAutoreleasePool } from "./objc";
import type { Area, Line, Size } from ".";

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getObject = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });
const getAt = message({ args: ["ptr", "ptr", "u64"], returns: "ptr" });
const run = message({ args: ["ptr", "ptr"], returns: "void" });
const setObject = message({ args: ["ptr", "ptr", "ptr"], returns: "void" });
const setInteger = message({ args: ["ptr", "ptr", "u64"], returns: "void" });
const setBool = message({ args: ["ptr", "ptr", "bool"], returns: "void" });
const compile = message({ args: ["ptr", "ptr", "ptr", "ptr", "ptr"], returns: "ptr" });
const makeState = message({ args: ["ptr", "ptr", "ptr", "ptr"], returns: "ptr" });
const describeTexture = message({ args: ["ptr", "ptr", "u64", "u64", "u64", "bool"], returns: "ptr" });
const makeTexture = message({ args: ["ptr", "ptr", "ptr", "ptr", "u64"], returns: "ptr" });
const makeBuffer = message({ args: ["ptr", "ptr", "u64", "u64"], returns: "ptr" });
const setBuffer = message({ args: ["ptr", "ptr", "ptr", "u64", "u64"], returns: "void" });
const setBytes = message({ args: ["ptr", "ptr", "ptr", "u64", "u64"], returns: "void" });
const drawInstances = message({ args: ["ptr", "ptr", "u64", "u64", "u64", "u64"], returns: "void" });

// Values from the Metal headers.
const BGRA8 = 80;
const USAGE_RENDER_TARGET = 4;
const BLEND_ONE = 1;
const BLEND_ONE_MINUS_ALPHA = 5;
const LOAD = 1;
const STORE = 1;
const TRIANGLE_STRIP = 4;
const STORAGE_SHARED = 0;

/** With more points, the CPU draws it. The GPU looks at each of them for each pixel. */
const MAX_POINTS = 32;
/** How many 4-byte values a line has in the first buffer. The same as `Line` below. */
const LINE_WORDS = 16;
const SMALLEST_BUFFER = 64 * 1024;

/** Each line is a rectangle. Each of its pixels finds how much of it the line covers from the distance to the line. */
const SHADERS = `
#include <metal_stdlib>
using namespace metal;

struct Line {
  float4 room;
  float4 clip;
  uint first, count;
  float radius;
  uint color, fill, filled;
  uint2 unused;
};

struct Corner {
  float4 position [[position]];
  uint line [[flat]];
};

vertex Corner corner(uint index [[vertex_id]], uint line [[instance_id]], constant Line *lines [[buffer(0)]], constant float2 &size [[buffer(2)]]) {
  float4 room = lines[line].room;
  float2 at = float2(index & 1 ? room.z : room.x, index & 2 ? room.w : room.y);
  return { float4(at.x / size.x * 2 - 1, 1 - at.y / size.y * 2, 0, 1), line };
}

float3 rgb(uint color) {
  return float3((color >> 16) & 255, (color >> 8) & 255, color & 255) / 255;
}

fragment float4 pixel(Corner in [[stage_in]], constant Line *lines [[buffer(0)]], constant float2 *points [[buffer(1)]]) {
  constant Line &line = lines[in.line];
  float2 at = in.position.xy;
  float toLine = INFINITY, toEdge = INFINITY;
  int winding = 0;
  for (uint i = 0; i < line.count; i++) {
    bool closes = i + 1 == line.count;
    float2 a = points[line.first + i], b = points[line.first + (closes ? 0 : i + 1)];
    float2 along = b - a, from = at - a;
    float2 away = from - along * saturate(dot(from, along) / max(dot(along, along), 1e-6));
    float distance = dot(away, away);
    toEdge = min(toEdge, distance);
    // The edge back to the first point only encloses the filled area.
    if (!closes || line.count == 1) toLine = min(toLine, distance);
    float side = along.x * from.y - along.y * from.x;
    if (a.y <= at.y && b.y > at.y && side > 0) winding++;
    if (a.y > at.y && b.y <= at.y && side < 0) winding--;
  }
  float stroke = min(saturate(line.radius - sqrt(toLine) + 0.5), 2 * line.radius);
  float fill = line.filled ? saturate(0.5 + (winding ? 1 : -1) * sqrt(toEdge)) : 0;
  float2 cut = saturate(min(at - line.clip.xy, line.clip.zw - at) + 0.5);
  float4 color = float4(rgb(line.color), 1) * stroke + float4(rgb(line.fill), 1) * fill * (1 - stroke);
  return color * cut.x * cut.y;
}
`;

/** Something in memory that this process and the GPU both use. */
interface Shared {
  buffer: ObjectPointer;
  bytes: number;
  floats: Float32Array;
  integers: Uint32Array;
}

/** What takes long to make. Any thread can use it, and it stays for as long as the program runs. */
interface Prepared {
  device: ObjectPointer;
  state: ObjectPointer;
}

/** Returns nothing if this Mac has no GPU for this, such as some virtual machines. */
export function prepareGpu(): Prepared | undefined {
  const { symbols } = dlopen("/System/Library/Frameworks/Metal.framework/Metal", {
    MTLCreateSystemDefaultDevice: { args: [], returns: "ptr" },
  });
  const device = symbols.MTLCreateSystemDefaultDevice();
  if (!device) return undefined;
  return withAutoreleasePool(() => {
    const problem = new BigUint64Array(1);
    const library = compile(device, selector("newLibraryWithSource:options:error:"), nsString(SHADERS), null, problem);
    if (!library) throw new Error("Metal could not compile the shaders");
    const description = get(getClass("MTLRenderPipelineDescriptor"), selector("new"))!;
    const shader = (name: string) => getObject(library, selector("newFunctionWithName:"), nsString(name));
    setObject(description, selector("setVertexFunction:"), shader("corner"));
    setObject(description, selector("setFragmentFunction:"), shader("pixel"));
    const color = getAt(get(description, selector("colorAttachments")), selector("objectAtIndexedSubscript:"), 0);
    setInteger(color, selector("setPixelFormat:"), BGRA8);
    setBool(color, selector("setBlendingEnabled:"), true);
    for (const part of ["RGB", "Alpha"]) {
      setInteger(color, selector(`setSource${part}BlendFactor:`), BLEND_ONE);
      setInteger(color, selector(`setDestination${part}BlendFactor:`), BLEND_ONE_MINUS_ALPHA);
    }
    const state = makeState(device, selector("newRenderPipelineStateWithDescriptor:error:"), description, problem);
    run(description, selector("release"));
    run(library, selector("release"));
    if (!state) throw new Error("Metal could not prepare the shaders");
    return { device, state };
  });
}

/** Takes up to a tenth of a second, so it happens in another thread, where it can't hold up the window. */
export async function startGpu(): Promise<Gpu | undefined> {
  const worker = new Worker(new URL("./macos-gpu-worker.ts", import.meta.url).href);
  try {
    const prepared = await new Promise<Prepared | undefined>((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = ({ message }) => reject(new Error(message));
    });
    return prepared && new Gpu(prepared);
  } finally {
    worker.terminate();
  }
}

export class Gpu {
  private readonly device: ObjectPointer;
  private readonly state: ObjectPointer;
  private readonly queue: ObjectPointer;
  private lines: Shared | undefined;
  private points: Shared | undefined;

  constructor({ device, state }: Prepared) {
    this.device = device;
    this.state = state;
    this.queue = get(device, selector("newCommandQueue"))!;
  }

  static canDraw(line: Line): boolean {
    return line.points.length <= 2 * MAX_POINTS;
  }

  /** What the GPU draws in to change the pixels of an IOSurface. */
  textureOf(surface: ObjectPointer, width: number, height: number): ObjectPointer {
    return withAutoreleasePool(() => {
      const make = selector("texture2DDescriptorWithPixelFormat:width:height:mipmapped:");
      const description = describeTexture(getClass("MTLTextureDescriptor"), make, BGRA8, width, height, false);
      setInteger(description, selector("setUsage:"), USAGE_RENDER_TARGET);
      setInteger(description, selector("setStorageMode:"), STORAGE_SHARED);
      const texture = makeTexture(this.device, selector("newTextureWithDescriptor:iosurface:plane:"), description, surface, 0);
      if (!texture) throw new Error("Metal could not use the picture");
      return texture;
    });
  }

  /** Draws lines over what is there, only in an area, and waits until they are. `size` is that of the texture, in pixels of the display. */
  draw(texture: ObjectPointer, size: Size, lines: Line[], area: Area, scale: number): void {
    const { floats, integers } = (this.lines = this.withRoom(this.lines, lines.length * LINE_WORDS * 4));
    let numbers = 0;
    for (const line of lines) numbers += line.points.length;
    const points = (this.points = this.withRoom(this.points, numbers * 4)).floats;

    let word = 0;
    let number = 0;
    for (const line of lines) {
      const { x, y, clip = area } = line;
      const [left, top] = [Math.max(area.x, clip.x), Math.max(area.y, clip.y)];
      const [right, bottom] = [Math.min(area.x + area.width, clip.x + clip.width), Math.min(area.y + area.height, clip.y + clip.height)];
      // Whole pixels, with those that the line's smooth edge reaches.
      floats[word] = Math.floor(Math.max(left, x) * scale) - 1;
      floats[word + 1] = Math.floor(Math.max(top, y) * scale) - 1;
      floats[word + 2] = Math.max(floats[word]!, Math.ceil(Math.min(right, x + line.width) * scale) + 1);
      floats[word + 3] = Math.max(floats[word + 1]!, Math.ceil(Math.min(bottom, y + line.height) * scale) + 1);
      floats[word + 4] = left * scale;
      floats[word + 5] = top * scale;
      floats[word + 6] = right * scale;
      floats[word + 7] = bottom * scale;
      integers[word + 8] = number / 2;
      integers[word + 9] = line.points.length / 2;
      floats[word + 10] = (line.stroke / 2) * scale;
      integers[word + 11] = line.color;
      integers[word + 12] = line.fill ?? 0;
      integers[word + 13] = line.fill === undefined ? 0 : 1;
      word += LINE_WORDS;
      for (let index = 0; index < line.points.length; index += 2) {
        points[number++] = (x + line.points[index]!) * scale;
        points[number++] = (y + line.points[index + 1]!) * scale;
      }
    }

    withAutoreleasePool(() => {
      const pass = get(getClass("MTLRenderPassDescriptor"), selector("renderPassDescriptor"))!;
      const target = getAt(get(pass, selector("colorAttachments")), selector("objectAtIndexedSubscript:"), 0);
      setObject(target, selector("setTexture:"), texture);
      setInteger(target, selector("setLoadAction:"), LOAD);
      setInteger(target, selector("setStoreAction:"), STORE);
      const commands = get(this.queue, selector("commandBuffer"))!;
      const encoder = getObject(commands, selector("renderCommandEncoderWithDescriptor:"), pass);
      setObject(encoder, selector("setRenderPipelineState:"), this.state);
      for (const stage of ["Vertex", "Fragment"]) {
        setBuffer(encoder, selector(`set${stage}Buffer:offset:atIndex:`), this.lines!.buffer, 0, 0);
        setBuffer(encoder, selector(`set${stage}Buffer:offset:atIndex:`), this.points!.buffer, 0, 1);
      }
      setBytes(encoder, selector("setVertexBytes:length:atIndex:"), new Float32Array([size.width, size.height]), 8, 2);
      drawInstances(encoder, selector("drawPrimitives:vertexStart:vertexCount:instanceCount:"), TRIANGLE_STRIP, 0, 4, lines.length);
      run(encoder, selector("endEncoding"));
      run(commands, selector("commit"));
      // The CPU can have more to draw on top, and the window must not show half of it.
      run(commands, selector("waitUntilCompleted"));
    });
  }

  /** Gives back the memory that only many lines need. */
  rest(): void {
    for (const shared of [this.lines, this.points]) if (shared) run(shared.buffer, selector("release"));
    this.lines = this.points = undefined;
  }

  private withRoom(shared: Shared | undefined, bytes: number): Shared {
    if (shared && shared.bytes >= bytes) return shared;
    if (shared) run(shared.buffer, selector("release"));
    const size = Math.max(SMALLEST_BUFFER, 2 ** Math.ceil(Math.log2(bytes)));
    const buffer = makeBuffer(this.device, selector("newBufferWithLength:options:"), size, STORAGE_SHARED);
    if (!buffer) throw new Error(`Metal has no memory for ${size} bytes`);
    const memory = toArrayBuffer(get(buffer, selector("contents")) as Pointer, 0, size);
    return { buffer, bytes: size, floats: new Float32Array(memory), integers: new Uint32Array(memory) };
  }
}
