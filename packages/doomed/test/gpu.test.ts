import { expect, test } from "bun:test";
import type { Shape } from "../src/window";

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
      // Inside its area, with the round ends.
      points: points[index % points.length]!.map((value) => value + 2),
      stroke: 1 + (index % 3),
      color: [0xff8800, 0x00aaff, 0xeeeeee][index % 3]!,
      fill: index % 2 === 0 ? 0x226622 : undefined,
      clip,
    });
  }
  all.push({ x: 60, y: 40, width: 40, height: 20, radius: 6, color: 0x880022 });
  all.push({ x: 64, y: 42, text: "Above", size: 12, bold: false, color: 0xffffff });
  return all;
}

test.if(process.platform === "darwin")("the GPU draws lines like the CPU", async () => {
  const { dlopen, toArrayBuffer } = await import("bun:ffi");
  const { getClass, message, selector } = await import("../src/window/objc");
  const { Pictures } = await import("../src/window/macos-picture");
  const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
  const { symbols } = dlopen("/System/Library/Frameworks/IOSurface.framework/IOSurface", {
    IOSurfaceGetBaseAddress: { args: ["ptr"], returns: "ptr" },
    IOSurfaceGetBytesPerRow: { args: ["ptr"], returns: "u64" },
  });

  /** The colors of the pixels, row by row. */
  async function pixels(manyLines: number): Promise<number[]> {
    const layer = get(getClass("CALayer"), selector("new"))!;
    const pictures = new Pictures(layer, 0x101010, manyLines);
    await pictures.prepareGpu();
    pictures.show(shapes(), SIZE, SCALE);
    const surface = get(layer, selector("contents"))!;
    const row = Number(symbols.IOSurfaceGetBytesPerRow(surface));
    const bytes = new Uint8Array(toArrayBuffer(symbols.IOSurfaceGetBaseAddress(surface)!, 0, row * SIZE.height * SCALE));
    const found: number[] = [];
    for (let y = 0; y < SIZE.height * SCALE; y++)
      for (let x = 0; x < SIZE.width * SCALE * 4; x++) if (x % 4 !== 3) found.push(bytes[y * row + x]!);
    return found;
  }

  const [cpu, gpu] = [await pixels(Infinity), await pixels(1)];
  const differences = cpu.map((value, index) => Math.abs(value - gpu[index]!));
  // Only the smooth edges can differ, because the two find in another way how much of a pixel a line covers.
  expect(differences.reduce((sum, value) => sum + value, 0) / differences.length).toBeLessThan(2);
  expect(differences.filter((value) => value > 64).length / differences.length).toBeLessThan(0.005);
  // It really was the GPU.
  expect(differences.some((value) => value > 0)).toBe(true);
});
