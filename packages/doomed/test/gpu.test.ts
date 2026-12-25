import { expect, test } from "bun:test";
import { circles, INKS, lines, rects } from "@doomed/ui/feature";
import { registerIcon } from "../src/index";
import { iconShapes } from "@doomed/ui/kit/icons";
import { lookOf } from "@doomed/protocol/tokens";
import type { Line, Shape } from "@doomed/window";

const SIZE = { width: 200, height: 120 };
const SCALE = 2;

/** Lines of all kinds, between text and boxes that they cover and that cover them. */
function shapes(): Shape[] {
  const clip = { x: 10, y: 10, width: 170, height: 95.5 };
  const all: Shape[] = [
    { x: 0, y: 0, width: 200, height: 60, color: 0x334455 },
    { x: 20, y: 20, text: "Below", size: 20, bold: true, color: 0xffffff },
  ];
  const points = [
    [0, 0, 12, 0, 12, 12, 0, 12, 0, 0],
    [0, 0, 20, 7],
    [5, 5],
    [0, 0, 15, 3, 4, 14],
    [0, 0, 16, 16, 16, 0, 0, 16],
  ];
  for (let index = 0; index < 60; index++) {
    all.push({
      x: (index * 37) % 190,
      y: (index * 23) % 110,
      width: 24,
      height: 20,
      points: points[index % points.length]!.map((value) => value + 2),
      stroke: 1 + (index % 3),
      color: [0xff8800, 0x00aaff, 0xeeeeee][index % 3]!,
      fill: index % 2 === 0 ? 0x226622 : undefined,
      clip,
    });
  }
  all.push({ x: 110, y: 8, width: 50, height: 30, radius: 8, color: 0xe9622e, gradient: { to: 0x3b6bdc, angle: 120 } });
  all.push({ x: 120, y: 60, width: 40, height: 40, radius: 20, color: 0xffe08a, gradient: { to: 0xc2410c, radial: true } });
  all.push({ x: 60, y: 40, width: 40, height: 20, radius: 6, color: 0x880022 });
  all.push({ x: 64, y: 42, text: "Above", size: 12, bold: false, color: 0xffffff });
  return all;
}

/** Filled icons with many points and with holes, which are one line that goes to each hole and back. */
function iconsOf(size: number): Shape[] {
  registerIcon("test-gear", { viewBox: 24, path: `M12 1a11 11 0 1 0 0 22a11 11 0 1 0 0-22z M12 7a5 5 0 1 1 0 10a5 5 0 1 1 0-10z` });
  registerIcon("test-frame", { viewBox: 16, path: "M0 0H16V16H0z M3 3V13H7V3z M9 3V13H13V3z" });
  registerIcon("test-dots", { viewBox: 16, path: "M8 0a8 8 0 1 0 0 16a8 8 0 1 0 0-16z M4 6.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 1 1 0-3z M8 6.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 1 1 0-3z M12 6.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 1 1 0-3z" });
  return ["test-gear", "test-frame", "test-dots"].flatMap((name, i) =>
    iconShapes(name, size, undefined, 0xffffff, lookOf()).map((shape) => ({ ...shape, x: shape.x + 4.3 + i * 64, y: shape.y + 8.6 }) as Shape),
  );
}

/** Packed rectangles, circles, and line segments inside a bordered rounded box, clipped at the edges. */
function batchShapes(step: number): Shape[] {
  const rBatch = rects(60);
  const cBatch = circles(30);
  const lBatch = lines(30);
  for (let index = 0; index < 60; index++) {
    const x = ((index * 29 + step * 7) % 190) - 5;
    const y = ((index * 19 + step * 5) % 90) - 5;
    rBatch.add(x, y, 12, 12, INKS[index % INKS.length]!);
  }
  for (let index = 0; index < 30; index++) {
    cBatch.add(((index * 41 + step * 3) % 180), ((index * 23 + step * 4) % 86), 3 + (index % 7), INKS[index % INKS.length]!);
  }
  for (let index = 0; index < 30; index++) {
    const x1 = (index * 31 + step * 2) % 175;
    const y1 = (index * 17 + step * 3) % 82;
    lBatch.add(x1, y1, x1 + 18, y1 + ((index % 3) - 1) * 10, 1 + (index % 3), INKS[index % INKS.length]!);
  }
  const palette = [0xededea, 0xa3a39c, 0x3b6bdc, 0xf28b82, 0x6cc788];
  const clip = { x: 11, y: 25, width: 178, height: 84 };
  return [
    { x: 10, y: 4, text: "Header", size: 14, bold: true, color: 0xededea, width: 60, height: 18 },
    { x: 10, y: 24, width: 180, height: 86, color: 0x20201e, border: 0x3a3a36, radius: 8 },
    { x: 10, y: 24, width: 180, height: 86, batch: "rects", data: rBatch.bytes(), count: rBatch.count, palette, clip },
    { x: 10, y: 24, width: 180, height: 86, batch: "circles", data: cBatch.bytes(), count: cBatch.count, palette, clip },
    { x: 10, y: 24, width: 180, height: 86, batch: "lines", data: lBatch.bytes(), count: lBatch.count, palette, clip },
  ];
}

async function readPixels(frames: Shape[][], manyLines: number, manyRects = manyLines, isClear = false): Promise<number[]> {
  const { dlopen, toArrayBuffer } = await import("bun:ffi");
  const { getClass, message, selector } = await import("@doomed/window/objc");
  const { Pictures } = await import("@doomed/window/macos/picture");
  const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
  const { symbols } = dlopen("/System/Library/Frameworks/IOSurface.framework/IOSurface", {
    IOSurfaceGetBaseAddress: { args: ["ptr"], returns: "ptr" },
    IOSurfaceGetBytesPerRow: { args: ["ptr"], returns: "u64" },
  });
  const layer = get(getClass("CALayer"), selector("new"))!;
  const pictures = new Pictures(layer, 0x101010, manyLines, manyRects, undefined, isClear);
  await pictures.prepareGpu();
  for (const frame of frames) pictures.show(frame, SIZE, SCALE);
  pictures.finish();
  const surface = get(layer, selector("contents"))!;
  const row = Number(symbols.IOSurfaceGetBytesPerRow(surface));
  const bytes = new Uint8Array(toArrayBuffer(symbols.IOSurfaceGetBaseAddress(surface)!, 0, row * SIZE.height * SCALE));
  const found: number[] = [];
  for (let y = 0; y < SIZE.height * SCALE; y++)
    for (let x = 0; x < SIZE.width * SCALE * 4; x++) if (isClear || x % 4 !== 3) found.push(bytes[y * row + x]!);
  return found;
}

test.if(process.platform === "darwin")("the GPU draws lines like the CPU", async () => {
  const [cpu, gpu] = [await readPixels([shapes()], Infinity), await readPixels([shapes()], 1)];
  const differences = cpu.map((value, index) => Math.abs(value - gpu[index]!));
  expect(differences.reduce((sum, value) => sum + value, 0) / differences.length).toBeLessThan(2);
  expect(differences.filter((value) => value > 64).length / differences.length).toBeLessThan(0.005);
  expect(differences.some((value) => value > 0)).toBe(true);
});

test.if(process.platform === "darwin")("the GPU can draw a filled icon with holes", async () => {
  const { Gpu } = await import("@doomed/window/macos/gpu");
  const icons = iconsOf(48) as Line[];
  expect(icons.some(({ points }) => points.length > 64)).toBe(true);
  expect(icons.every(Gpu.canDraw)).toBe(true);
  expect(Gpu.canDraw({ ...icons[0]!, width: 2_000, height: 2_000 })).toBe(false);
});

test.if(process.platform === "darwin")("the GPU fills icons with holes like the CPU", async () => {
  for (const size of [16, 48]) {
    const [cpu, gpu] = [await readPixels([iconsOf(size)], Infinity), await readPixels([iconsOf(size)], 1)];
    // Nothing is in the wrong place, and the way to a hole doesn't show.
    expect(cpu.reduce((most, value, index) => Math.max(most, Math.abs(value - gpu[index]!)), 0)).toBeLessThan(80);
    expect(gpu.some((value) => value === 255)).toBe(true);
  }
});

test.if(process.platform === "darwin")("the GPU draws packed rectangles, circles, lines, and rounded boxes like the CPU", async () => {
  const frames = [batchShapes(0), batchShapes(1), batchShapes(2)];
  const [cpu, gpu] = [await readPixels(frames, Infinity, Infinity), await readPixels(frames, 1, 1)];
  const differences = cpu.map((value, index) => Math.abs(value - gpu[index]!));
  expect(differences.reduce((sum, value) => sum + value, 0) / differences.length).toBeLessThan(1.5);
  expect(differences.filter((value) => value > 64).length / differences.length).toBeLessThan(0.005);
});

/** Everything that a backdrop can draw, inside of the round corners of its card, below a text and next to a plain clip. */
function backdropShapes(step: number): Shape[] {
  const [header, card, , , segments] = batchShapes(step);
  const inside = { x: 11, y: 25, width: 178, height: 84 };
  const clip = { ...inside, round: { ...inside, radius: 24 } };
  const cut = [...batchShapes(step).slice(2), ...shapes().slice(2, 40)].map((shape) => ({ ...shape, clip }) as Shape);
  return [
    header!,
    { ...card!, radius: 25 } as Shape,
    ...cut,
    { x: 5, y: 20, width: 40, height: 30, color: 0x880022, clip },
    { x: 14, y: 90, text: "Behind", size: 20, bold: true, color: 0xffffff, clip },
    { x: 60, y: 50, text: "Above", size: 14, bold: false, color: 0xffffff },
    { ...segments!, y: 0, clip: { x: 150, y: 0, width: 50, height: 20 } } as Shape,
  ];
}

test.if(process.platform === "darwin")("the GPU cuts a backdrop to round corners like the CPU", async () => {
  const frames = [backdropShapes(0), backdropShapes(1), backdropShapes(2)];
  const [cpu, gpu] = [await readPixels(frames, Infinity, Infinity), await readPixels(frames, 1, 1)];
  const differences = cpu.map((value, index) => Math.abs(value - gpu[index]!));
  expect(differences.reduce((sum, value) => sum + value, 0) / differences.length).toBeLessThan(2);
  expect(differences.filter((value) => value > 64).length / differences.length).toBeLessThan(0.005);
  // The corner of the card shows the page behind it, not the red box that covers it.
  const corner = (24 * SCALE + 4) * SIZE.width * SCALE * 3 + (10 * SCALE + 4) * 3;
  for (const pixels of [cpu, gpu]) expect(pixels.slice(corner, corner + 3)).toEqual([0x10, 0x10, 0x10]);
});

test.if(process.platform === "darwin")("a pane of glass shows what is behind the window, and nothing else does", async () => {
  const pane = { x: 20, y: 20, width: 100, height: 60, color: 0xff0000, radius: 16 };
  const frame: Shape[] = [{ ...pane, cuts: true }, { ...pane, alpha: 0.5 }, { x: 40, y: 40, width: 20, height: 20, color: 0x00ff00 }];
  for (const many of [Infinity, 1]) {
    const pixels = await readPixels([frame, frame], many, many, true);
    const at = (x: number, y: number) => pixels.slice((y * SIZE.width * SCALE + x) * SCALE * 4, (y * SIZE.width * SCALE + x) * SCALE * 4 + 4);
    // Blue, green, red and alpha. The colors are multiplied with it.
    expect(at(5, 5)).toEqual([0x10, 0x10, 0x10, 255]);
    expect(at(21, 21)).toEqual([0x10, 0x10, 0x10, 255]);
    expect(at(50, 50)).toEqual([0, 255, 0, 255]);
    const [blue, green, red, alpha] = at(100, 50);
    expect([blue, green]).toEqual([0, 0]);
    for (const value of [red!, alpha!]) expect(Math.abs(value - 128)).toBeLessThanOrEqual(1);
  }
});

/** UI with headings, clipped input text, sibling rows with buttons, an overlapping badge, and emoji fallback. */
function uiShapes(scrollY: number, emoji = false): Shape[] {
  const all: Shape[] = [
    { x: 10, y: 6 + scrollY, text: emoji ? "Hi 🎉!" : "Heading", size: 18, bold: true, color: 0xededea, width: 120, height: 22 },
    { x: 10, y: 32 + scrollY, width: 90, height: 22, color: 0x20201e, border: 0x3b6bdc, borderWidth: 2, radius: 5 },
    {
      x: 16,
      y: 36 + scrollY,
      text: "Long clipped input text",
      size: 12,
      bold: false,
      color: 0xededea,
      width: 150,
      height: 15,
      clip: { x: 14, y: 32 + scrollY, width: 82, height: 22 },
    },
  ];
  for (let row = 0; row < 4; row++) {
    const y = 60 + row * 22 + scrollY;
    all.push({ x: 10, y: y + 3, text: `Row ${row}`, size: 12, bold: false, color: 0xa3a39c, width: 45, height: 15 });
    all.push({ x: 120, y, width: 50, height: 18, color: 0x2c2c29, radius: 4 });
    all.push({ x: 128, y: y + 2, text: `Go ${row}`, size: 12, bold: false, color: 0xededea, width: 34, height: 15 });
  }
  // Overlapping box on top of Row 0's text to verify painter's-order flushing.
  all.push({ x: 18, y: 64 + scrollY, width: 30, height: 12, color: 0x882222, radius: 3 });
  return all;
}

test.if(process.platform === "darwin")("the GPU draws glyph-atlas text, clipped text, overlapping layers, and emoji fallback like the CPU", async () => {
  for (const emoji of [false, true]) {
    const frames = [uiShapes(0, emoji)];
    const [cpu, gpu] = [await readPixels(frames, Infinity, Infinity), await readPixels(frames, 1, 1)];
    const differences = cpu.map((value, index) => Math.abs(value - gpu[index]!));
    expect(differences.reduce((sum, value) => sum + value, 0) / differences.length).toBeLessThan(1.5);
    expect(differences.filter((value) => value > 64).length / differences.length).toBeLessThan(0.005);
  }
});

test.if(process.platform === "darwin")("the GPU scroll blit matches CPU scrolling", async () => {
  const frames = [uiShapes(0), uiShapes(-20), uiShapes(-40), uiShapes(-24)];
  const [cpu, gpu] = [await readPixels(frames, Infinity, Infinity), await readPixels(frames, 1, 1)];
  const differences = cpu.map((value, index) => Math.abs(value - gpu[index]!));
  expect(differences.reduce((sum, value) => sum + value, 0) / differences.length).toBeLessThan(1.5);
  expect(differences.filter((value) => value > 64).length / differences.length).toBeLessThan(0.005);
});

test.if(process.platform === "darwin")("the GPU draws premultiplied alpha boxes, text, lines, and clipped boxes like the CPU", async () => {
  const alphaShapes: Shape[] = [
    { x: 0, y: 0, width: 200, height: 150, color: 0xffffff },
    { x: 12, y: 12, width: 140, height: 48, color: 0x2f5fd0, border: 0x1d1d1b, borderWidth: 1, radius: 10, alpha: 0.45 },
    { x: 30, y: 30, width: 120, height: 60, color: 0xe11d48, radius: 12, alpha: 0.5, clip: { x: 40, y: 36, width: 80, height: 32 } },
    { x: 24, y: 24, width: 120, height: 22, text: "Alpha Spring", size: 15, bold: true, color: 0x111111, alpha: 0.55 },
    { x: 18, y: 95, width: 120, height: 30, points: [0, 15, 50, 0, 110, 22], stroke: 3, color: 0x16a34a, alpha: 0.6 },
  ];
  const [cpu, gpu] = [await readPixels([alphaShapes], Infinity, Infinity), await readPixels([alphaShapes], 1, 1)];
  const differences = cpu.map((value, index) => Math.abs(value - gpu[index]!));
  expect(differences.reduce((sum, value) => sum + value, 0) / differences.length).toBeLessThan(1.5);
  expect(differences.filter((value) => value > 64).length / differences.length).toBeLessThan(0.005);
});

test.if(process.platform === "darwin")("the GPU draws serif text and shadows like the CPU", async () => {
  const card = (shadow?: "sm" | "md" | "lg"): Shape[] => [
    { x: 0, y: 0, width: 200, height: 120, color: 0xffffff },
    { x: 14, y: 12, width: 70, height: 60, color: 0xffffff, border: 0xdddddd, radius: 10, shadow },
    { x: 104, y: 12, width: 80, height: 50, color: 0xffffff, radius: 4, shadow },
    { x: 20, y: 24, width: 60, height: 24, text: "Reef", size: 20, bold: true, serif: true, color: 0x111111 },
    { x: 110, y: 24, width: 60, height: 24, text: "Reef", size: 20, bold: false, serif: true, color: 0x111111 },
  ];
  const far = (a: number[], b: number[]) => a.reduce((sum, value, index) => sum + Math.abs(value - b[index]!), 0) / a.length;
  const added = (after: number[], before: number[]) => after.map((value, index) => value - before[index]!);
  const flat = { cpu: await readPixels([card()], Infinity, Infinity), gpu: await readPixels([card()], 1, 1) };
  expect(flat.cpu.filter((value, index) => Math.abs(value - flat.gpu[index]!) > 64).length / flat.cpu.length).toBeLessThan(0.002);
  for (const shadow of ["sm", "md", "lg"] as const) {
    const cpu = added(await readPixels([card(shadow)], Infinity, Infinity), flat.cpu);
    const gpu = added(await readPixels([card(shadow)], 1, 1), flat.gpu);
    expect(far(cpu, gpu)).toBeLessThan(0.2 * far(cpu, cpu.map(() => 0)));
  }
  const sans = card("md").map((shape) => ("text" in shape ? { ...shape, serif: false } : shape));
  expect(far(await readPixels([card("md")], 1, 1), await readPixels([sans], 1, 1))).toBeGreaterThan(0.3);
});

/** An image with another color in each corner, so one that is upside down or in the wrong place shows. */
function imageShapes(image: string, step: number): Shape[] {
  const inside = { x: 130, y: 60, width: 50, height: 50 };
  return [
    { x: 0, y: 0, width: 200, height: 120, color: 0x20201e },
    { x: 10, y: 10 + step, width: 40, height: 40, image, fit: "contain" },
    { x: 60, y: 10, width: 60, height: 30, image, fit: "cover", radius: 10 },
    { x: 130, y: 8, width: 32, height: 32, image, fit: "contain", alpha: 0.5 },
    { x: 14, y: 20 + step, text: "Above", size: 12, bold: true, color: 0xffffff },
    { x: 10, y: 66, width: 60, height: 40, image, fit: "cover", clip: { x: 20, y: 70, width: 30, height: 20 } },
    { ...inside, image, fit: "cover", clip: { ...inside, round: { ...inside, radius: 20 } } },
    { x: 80, y: 70, text: "Between", size: 12, bold: false, color: 0xffffff },
    { x: 84, y: 90, width: 30, height: 20, image: "no-such-file.png", fit: "cover", radius: 6 },
  ];
}

test.if(process.platform === "darwin")("the GPU draws images like the CPU", async () => {
  const { shapesToImage } = await import("@doomed/window/macos/draw");
  const corners = [0xff0000, 0x00ff00, 0x0000ff, 0xffff00].map((color, index) => ({ x: (index % 2) * 32, y: Math.floor(index / 2) * 24, width: 32, height: 24, color }));
  const image = `data:image/png;base64,${Buffer.from(shapesToImage(corners, { width: 64, height: 48 }, 0)).toString("base64")}`;
  const frames = [imageShapes(image, 0), imageShapes(image, 6)];
  const [cpu, gpu] = [await readPixels(frames, Infinity, Infinity), await readPixels(frames, 1, 1)];
  const differences = cpu.map((value, index) => Math.abs(value - gpu[index]!));
  expect(differences.reduce((sum, value) => sum + value, 0) / differences.length).toBeLessThan(1.5);
  expect(differences.filter((value) => value > 64).length / differences.length).toBeLessThan(0.005);
});

test.if(process.platform === "darwin")("the GPU keeps an image for each size, and leaves very large ones to the CPU", async () => {
  const { prepareGpu } = await import("@doomed/window/macos/gpu");
  const prepared = prepareGpu();
  if (!prepared) return;
  expect(prepared.imageState).toBeDefined();
  const { ImageTextures } = await import("@doomed/window/macos/gpu/images");
  const textures = new ImageTextures(prepared.device);
  const small = { x: 0, y: 0, width: 16, height: 16, image: "no-such-file.png", fit: "cover" as const };
  expect(textures.textureOf(small, 2)).toBe(textures.textureOf({ ...small, x: 8 }, 2)!);
  expect(textures.textureOf(small, 2)).not.toBe(textures.textureOf({ ...small, width: 24 }, 2)!);
  expect(textures.textureOf({ ...small, width: 9_000 }, 1)).toBeUndefined();
  textures.release();
});
