import { describe, expect, test } from "bun:test";
import { circles, lines, rects } from "../src";
import { decodeBatch, rgbFloat, WIN32_KEYS, win32Point, win32WheelDelta, X11_KEYSYMS } from "@doomed/window/batch";
import type { BatchShape } from "@doomed/window";

describe("cross-platform window helpers", () => {
  test("decodeBatch unpacks rects, circles, and lines accurately", () => {
    const r = rects(2).add(10, 20, 30, 40, "accent").add(50, 60, 12, 12, "danger");
    const rShape: BatchShape = { batch: "rects", x: 0, y: 0, width: 100, height: 100, data: r.bytes(), count: r.count, palette: [0x111111, 0x222222, 0x333333, 0x444444, 0x555555] };
    const decodedR = decodeBatch(rShape)!;
    expect(decodedR.count).toBe(2);
    expect(decodedR.stride).toBe(5);
    expect([decodedR.floats[0], decodedR.floats[1], decodedR.floats[2], decodedR.floats[3]]).toEqual([10, 20, 30, 40]);

    const c = circles(1).add(15, 25, 8, "success");
    const cShape: BatchShape = { batch: "circles", x: 0, y: 0, width: 100, height: 100, data: c.bytes(), count: c.count, palette: [0, 1, 2, 3, 4] };
    const decodedC = decodeBatch(cShape)!;
    expect(decodedC.stride).toBe(4);
    expect([decodedC.floats[0], decodedC.floats[1], decodedC.floats[2]]).toEqual([15, 25, 8]);

    const l = lines(1).add(1, 2, 9, 10, 3, "text");
    const lShape: BatchShape = { batch: "lines", x: 0, y: 0, width: 100, height: 100, data: l.bytes(), count: l.count, palette: [0, 1, 2, 3, 4] };
    const decodedL = decodeBatch(lShape)!;
    expect(decodedL.stride).toBe(6);
    expect([decodedL.floats[0], decodedL.floats[1], decodedL.floats[2], decodedL.floats[3], decodedL.floats[4]]).toEqual([1, 2, 9, 10, 3]);
  });

  test("win32Point and win32WheelDelta decode signed 16-bit negative and positive values", () => {
    expect(win32Point((200n << 16n) | 120n)).toEqual({ x: 120, y: 200 });
    expect(win32Point((0xfff6n << 16n) | 0xfffcn)).toEqual({ x: -4, y: -10 });
    expect(win32WheelDelta(120n << 16n)).toBe(120);
    expect(win32WheelDelta(0xff88n << 16n)).toBe(-120);
  });

  test("key maps and rgbFloat produce expected values", () => {
    expect(WIN32_KEYS[0x0d]).toBe("Enter");
    expect(WIN32_KEYS[0x25]).toBe("ArrowLeft");
    expect(X11_KEYSYMS[0xff0d]).toBe("Enter");
    expect(X11_KEYSYMS[0xff51]).toBe("ArrowLeft");
    expect(rgbFloat(0xff8000)).toEqual([1, 128 / 255, 0]);
  });
});
