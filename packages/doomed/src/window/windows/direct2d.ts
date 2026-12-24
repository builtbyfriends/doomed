// Draws shapes with Direct2D and DirectWrite, which use the graphics card on Windows.
import { dlopen, type Pointer } from "bun:ffi";
import { decodeBatch, rgbFloat } from "../batch";
import type { ShmHost } from "../shm";
import { comMethod, make, release, textFormat } from "./text";
import { isBox, type BatchShape, type Box, type BoxGradient, type Clip, type Line, type Shape, type ShadowSize, type TextLine } from "..";

// Values from the Direct2D headers.
const IID_ID2D1Factory = new Uint8Array([0x47, 0x22, 0x15, 0x06, 0x50, 0x6f, 0x5a, 0x46, 0x92, 0x45, 0x11, 0x8b, 0xfd, 0x3b, 0x60, 0x07]);
const D2DERR_RECREATE_TARGET = 0x8899000c;
const DPI = 96; // One unit is one pixel.
const ROUND = 2; // D2D1_CAP_STYLE_ROUND and D2D1_LINE_JOIN_ROUND
const [FILLED, HOLLOW] = [0, 1];
const [OPEN, CLOSED] = [0, 1];
const COLOR_FONT = 4; // D2D1_DRAW_TEXT_OPTIONS_ENABLE_COLOR_FONT
const LAYER_BYTES = 72;

const SHADOWS: Record<ShadowSize, { dy: number; blur: number; alpha: number }> = {
  sm: { dy: 1, blur: 3, alpha: 0.09 },
  md: { dy: 4, blur: 12, alpha: 0.12 },
  lg: { dy: 10, blur: 26, alpha: 0.18 },
};

const pair = new Float32Array(2);
const pairBits = new BigUint64Array(pair.buffer);

/** Direct2D takes a point as one value of 8 bytes. */
function point(x: number, y: number): bigint {
  pair[0] = x;
  pair[1] = y;
  return pairBits[0]!;
}

/** The methods of a render target that every frame calls. */
const methodsOf = (target: Pointer) => ({
  drawLine: comMethod(target, 15, ["u64", "u64", "ptr", "f32", "ptr"], "void").call,
  fillRect: comMethod(target, 17, ["ptr", "ptr"], "void").call,
  drawRound: comMethod(target, 18, ["ptr", "ptr", "f32", "ptr"], "void").call,
  fillRound: comMethod(target, 19, ["ptr", "ptr"], "void").call,
  fillEllipse: comMethod(target, 21, ["ptr", "ptr"], "void").call,
  drawGeometry: comMethod(target, 22, ["ptr", "ptr", "f32", "ptr"], "void").call,
  fillGeometry: comMethod(target, 23, ["ptr", "ptr", "ptr"], "void").call,
  drawText: comMethod(target, 27, ["ptr", "u32", "ptr", "ptr", "ptr", "u32", "u32"], "void").call,
  pushLayer: comMethod(target, 40, ["ptr", "ptr"], "void").call,
  popLayer: comMethod(target, 41, [], "void").call,
  pushClip: comMethod(target, 45, ["ptr", "u32"], "void").call,
  popClip: comMethod(target, 46, [], "void").call,
  clear: comMethod(target, 47, ["ptr"], "void").call,
  beginDraw: comMethod(target, 48, [], "void").call,
  endDraw: comMethod(target, 49, ["ptr", "ptr"], "u32").call,
  resize: comMethod(target, 58, ["ptr"], "u32").call,
});

/** What belongs to the graphics card. It's made again when the card is lost. */
interface Device {
  target: Pointer;
  brush: Pointer;
  setColor: (brush: Pointer, color: Float32Array) => void;
  on: ReturnType<typeof methodsOf>;
  /** Only a round clip needs it. */
  layer?: Pointer;
}

export class Direct2DRenderer {
  private device: Device | undefined;
  private readonly roundStroke: Pointer;
  private readonly colorBuf = new Float32Array(4);
  private readonly rectBuf = new Float32Array(4);
  private readonly roundedBuf = new Float32Array(6);

  private constructor(
    private readonly factory: Pointer,
    private readonly hwnd: Pointer,
  ) {
    // D2D1_STROKE_STYLE_PROPERTIES: the two ends, dashes, corners, miter limit, dash style and offset.
    const style = new Uint32Array([ROUND, ROUND, ROUND, ROUND, 0, 0, 0]);
    new Float32Array(style.buffer)[4] = 10;
    this.roundStroke = make(factory, 11, ["ptr", "ptr", "u32"], style, null, 0);
  }

  /** Nothing, if this computer has no Direct2D. */
  static create(hwnd: Pointer, width: number, height: number): Direct2DRenderer | undefined {
    try {
      const { symbols } = dlopen("d2d1.dll", { D2D1CreateFactory: { args: ["u32", "ptr", "ptr", "ptr"], returns: "u32" } });
      const out = new BigUint64Array(1);
      if (symbols.D2D1CreateFactory(0, IID_ID2D1Factory, null, out) !== 0 || !out[0]) return undefined;
      const renderer = new Direct2DRenderer(Number(out[0]) as Pointer, hwnd);
      renderer.device = renderer.openDevice(width, height);
      return renderer;
    } catch {
      return undefined;
    }
  }

  private openDevice(width: number, height: number): Device {
    // D2D1_RENDER_TARGET_PROPERTIES: type, pixel format (2), DPI (2), usage and feature level.
    const properties = new Uint32Array(7);
    new Float32Array(properties.buffer).fill(DPI, 3, 5);
    // D2D1_HWND_RENDER_TARGET_PROPERTIES: the window, its width and height, and how to present.
    const windowProperties = new Uint32Array(6);
    new BigUint64Array(windowProperties.buffer, 0, 1)[0] = BigInt(this.hwnd);
    windowProperties[2] = Math.max(1, width);
    windowProperties[3] = Math.max(1, height);
    const target = make(this.factory, 14, ["ptr", "ptr"], properties, windowProperties);
    const brush = make(target, 8, ["ptr", "ptr"], new Float32Array(4), null);
    return { target, brush, setColor: comMethod(brush, 8, ["ptr"], "void").call, on: methodsOf(target) };
  }

  private closeDevice(): void {
    if (!this.device) return;
    const { target, brush, layer } = this.device;
    if (layer) release(layer);
    release(brush);
    release(target);
    this.device = undefined;
  }

  resize(width: number, height: number): void {
    this.device?.on.resize(this.device.target, new Uint32Array([Math.max(1, width), Math.max(1, height)]));
  }

  private color(rgb: number, alpha = 1): Float32Array {
    this.colorBuf.set(rgbFloat(rgb));
    this.colorBuf[3] = alpha;
    return this.colorBuf;
  }

  private rect(x: number, y: number, width: number, height: number): Float32Array {
    this.rectBuf[0] = x;
    this.rectBuf[1] = y;
    this.rectBuf[2] = x + width;
    this.rectBuf[3] = y + height;
    return this.rectBuf;
  }

  private rounded(x: number, y: number, width: number, height: number, radius: number): Float32Array {
    this.roundedBuf.set(this.rect(x, y, width, height));
    this.roundedBuf.fill(Math.max(0, Math.min(radius, width / 2, height / 2)), 4);
    return this.roundedBuf;
  }

  /** Returns false if the window has to be drawn in another way. */
  render(shapes: Shape[], width: number, height: number, background: number, shm?: ShmHost): boolean {
    try {
      const device = (this.device ??= this.openDevice(width, height));
      const { target, on } = device;
      on.beginDraw(target);
      on.clear(target, this.color(background));
      for (const shape of shapes) this.withClip(device, shape.clip, () => this.draw(device, shape, shm));
      const result = on.endDraw(target, null, null) >>> 0;
      if (result === D2DERR_RECREATE_TARGET) this.closeDevice();
      return result === 0;
    } catch {
      this.closeDevice();
      return false;
    }
  }

  private withClip(device: Device, clip: Clip | undefined, draw: () => void): void {
    if (!clip) return draw();
    const { target, on } = device;
    on.pushClip(target, this.rect(clip.x, clip.y, clip.width, clip.height), 0);
    if (clip.round) {
      const { x, y, width, height, radius } = clip.round;
      const mask = make(this.factory, 6, ["ptr"], this.rounded(x, y, width, height, radius));
      // D2D1_LAYER_PARAMETERS: bounds, mask, its edges, its transform, opacity, opacity brush and options.
      const layer = Buffer.alloc(LAYER_BYTES);
      Array.from(this.rect(clip.x, clip.y, clip.width, clip.height)).forEach((side, i) => layer.writeFloatLE(side, 4 * i));
      layer.writeBigUInt64LE(BigInt(mask), 16);
      layer.writeFloatLE(1, 28);
      layer.writeFloatLE(1, 40);
      layer.writeFloatLE(1, 52);
      device.layer ??= make(target, 13, ["ptr"], null);
      on.pushLayer(target, layer, device.layer);
      draw();
      on.popLayer(target);
      release(mask);
    } else draw();
    on.popClip(target);
  }

  private draw(device: Device, shape: Shape, shm?: ShmHost): void {
    if ("batch" in shape) this.drawBatch(device, shape, shm);
    else if ("text" in shape) this.drawText(device, shape);
    else if ("points" in shape) this.drawPath(device, shape);
    else if ("image" in shape) this.drawBox(device, { ...shape, color: 0xe5e7eb });
    else if (isBox(shape)) this.drawBox(device, shape);
  }

  private drawBatch({ target, brush, setColor, on }: Device, shape: BatchShape, shm?: ShmHost): void {
    const batch = decodeBatch(shape, shm);
    if (!batch) return;
    const { kind, floats, uints, stride, count, palette } = batch;
    const colorAt = kind === "rects" ? 4 : kind === "circles" ? 3 : 5;
    let last = -1;
    for (let i = 0; i < count; i++) {
      const o = i * stride;
      const color = palette[uints[o + colorAt]!] ?? palette[0] ?? 0;
      if (color !== last) setColor(brush, this.color((last = color)));
      const x = shape.x + floats[o]!;
      const y = shape.y + floats[o + 1]!;
      if (kind === "rects") on.fillRect(target, this.rect(x, y, floats[o + 2]!, floats[o + 3]!), brush);
      else if (kind === "circles") {
        // D2D1_ELLIPSE: the middle and the two radii.
        this.rectBuf[0] = x;
        this.rectBuf[1] = y;
        this.rectBuf[2] = this.rectBuf[3] = floats[o + 2]!;
        on.fillEllipse(target, this.rectBuf, brush);
      } else on.drawLine(target, point(x, y), point(shape.x + floats[o + 2]!, shape.y + floats[o + 3]!), brush, floats[o + 4]!, this.roundStroke);
    }
  }

  private drawText({ target, brush, setColor, on }: Device, { x, y, text, size, bold, mono, serif, italic, color, alpha }: TextLine): void {
    if (!text) return;
    setColor(brush, this.color(color, alpha));
    on.drawText(target, Buffer.from(text, "utf16le"), text.length, textFormat(size, bold, mono, serif, italic), this.rect(x, y, 0, 0), brush, COLOR_FONT, 0);
  }

  private drawPath({ target, brush, setColor, on }: Device, { x, y, points, stroke, color, fill, alpha }: Line): void {
    if (points.length < 4) return;
    const geometryOf = (begin: number, end: number) => {
      const geometry = make(this.factory, 10, []);
      const sink = make(geometry, 17, []);
      const rest = Float32Array.from({ length: (points.length & ~1) - 2 }, (_, i) => points[i + 2]! + (i % 2 ? y : x));
      comMethod(sink, 5, ["u64", "u32"], "void").call(sink, point(x + points[0]!, y + points[1]!), begin);
      comMethod(sink, 6, ["ptr", "u32"], "void").call(sink, rest, rest.length / 2);
      comMethod(sink, 8, ["u32"], "void").call(sink, end);
      comMethod(sink, 9, [], "u32").call(sink);
      release(sink);
      return geometry;
    };
    const closed = fill === undefined ? undefined : geometryOf(FILLED, CLOSED);
    if (closed) {
      setColor(brush, this.color(fill!, alpha));
      on.fillGeometry(target, closed, brush, null);
    }
    if (stroke > 0) {
      const line = closed ?? geometryOf(HOLLOW, OPEN);
      setColor(brush, this.color(color, alpha));
      on.drawGeometry(target, line, brush, stroke, this.roundStroke);
      if (line !== closed) release(line);
    }
    if (closed) release(closed);
  }

  private drawBox(device: Device, box: Box): void {
    const { target, brush, setColor, on } = device;
    const { x, y, width, height, radius = 0, color, border, borderWidth = 1, shadow, alpha = 1, gradient } = box;
    if (alpha <= 0.001) return;
    if (shadow) this.drawShadow(device, box, shadow);
    if (gradient) this.fillGradient(device, box, gradient);
    else {
      setColor(brush, this.color(color, alpha));
      if (radius > 0) on.fillRound(target, this.rounded(x, y, width, height, radius), brush);
      else on.fillRect(target, this.rect(x, y, width, height), brush);
    }
    if (border === undefined) return;
    const half = borderWidth / 2;
    setColor(brush, this.color(border, alpha));
    on.drawRound(target, this.rounded(x + half, y + half, width - borderWidth, height - borderWidth, radius - half), brush, borderWidth, null);
  }

  /** This render target has no blur, so a shadow is boxes on top of each other that get larger. */
  private drawShadow({ target, brush, setColor, on }: Device, { x, y, width, height, radius = 0, alpha = 1 }: Box, size: ShadowSize): void {
    const { dy, blur, alpha: dark } = SHADOWS[size];
    const steps = Math.min(12, Math.ceil(blur));
    setColor(brush, this.color(0, (dark * alpha) / steps));
    for (let step = 0; step < steps; step++) {
      const by = ((step + 0.5) / steps - 0.5) * blur;
      on.fillRound(target, this.rounded(x - by, y - by + dy, width + 2 * by, height + 2 * by, radius + by), brush);
    }
  }

  private fillGradient({ target, on }: Device, { x, y, width, height, radius = 0, color, alpha = 1 }: Box, { to, toAlpha = 1, angle = 180, radial }: BoxGradient): void {
    const [cx, cy] = [x + width / 2, y + height / 2];
    const [dx, dy] = [Math.sin((angle * Math.PI) / 180), -Math.cos((angle * Math.PI) / 180)];
    const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
    // D2D1_GRADIENT_STOP: where it is, and its color.
    const stops = make(target, 9, ["ptr", "u32", "u32", "u32"], new Float32Array([0, ...rgbFloat(color), alpha, 1, ...rgbFloat(to), alpha * toAlpha]), 2, 0, 0);
    const long = Math.max(width, height) / 2;
    const brush = radial
      ? make(target, 11, ["ptr", "ptr", "ptr"], new Float32Array([cx, cy, 0, 0, long, long]), null, stops)
      : make(target, 10, ["ptr", "ptr", "ptr"], new Float32Array([cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half]), null, stops);
    on.fillRound(target, this.rounded(x, y, width, height, radius), brush);
    release(brush);
    release(stops);
  }

  destroy(): void {
    this.closeDevice();
    release(this.roundStroke);
    release(this.factory);
  }
}
