import { expect, test } from "bun:test";
import { Glob } from "bun";
import { ICON_DATA, registerIcon } from "@doomed/ui/kit/icons";

test("components only use icons that every app has", async () => {
  const missing: string[] = [];
  const kitDir = `${import.meta.dir}/../../ui/src/kit`;
  for await (const file of new Glob("*.ts").scan(kitDir)) {
    const code = await Bun.file(`${kitDir}/${file}`).text();
    for (const [use] of code.matchAll(/Icon, \{[^}]*?name: [^,}]+/g)) {
      for (const [, name] of use.slice(use.indexOf("name:")).matchAll(/"([^"]+)"/g)) if (!ICON_DATA[name!]) missing.push(`${file}: ${name}`);
    }
  }
  expect(missing).toEqual([]);
});

/** Whether a filled icon covers a point of the 16 × 16 grid. */
function covers(name: string, x: number, y: number): boolean {
  return ICON_DATA[name]!.some(({ points = [], fill }) => {
    let winding = 0;
    for (let i = 0; i < points.length; i += 2) {
      const [ax, ay, bx, by] = [points[i]!, points[i + 1]!, points[(i + 2) % points.length]!, points[(i + 3) % points.length]!];
      const side = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      if (ay <= y && by > y && side > 0) winding++;
      if (ay > y && by <= y && side < 0) winding--;
    }
    return fill && winding !== 0;
  });
}

test("an icon can be the path of an SVG with curves", () => {
  registerIcon("test-ring", { viewBox: 24, path: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z", stroke: 1.5 });
  const ring = ICON_DATA["test-ring"]!;
  expect(ring.every(({ kind, stroke, fill }) => kind === "line" && stroke === 1 && !fill)).toBe(true);
  const points = ring.flatMap(({ points = [] }) => points);
  for (let i = 0; i < points.length; i += 2) expect(Math.hypot(points[i]! - 8, points[i + 1]! - 8)).toBeCloseTo(6, 1);
  expect(points.length / 2).toBeWithin(16, 50);
});

test("an icon can have more than one path, and dots", () => {
  registerIcon("test-info", { viewBox: 24, stroke: 2, path: ["M12 12v6", "m12 6h.01"] });
  expect(ICON_DATA["test-info"]).toEqual([
    { kind: "line", stroke: 2 * (16 / 24), points: [8, 8, 8, 12] },
    { kind: "line", stroke: 2 * (16 / 24), points: [8, 4, 8.02, 4] },
  ]);
});

test("a long line of an icon is in pieces that the GPU can draw", () => {
  registerIcon("test-wave", { viewBox: 100, path: `M0 50${"q2 -20 4 0t4 0".repeat(12)}`, stroke: 2 });
  const pieces = ICON_DATA["test-wave"]!;
  expect(pieces.length).toBeGreaterThan(1);
  for (const [i, { points = [] }] of pieces.entries()) {
    expect(points.length / 2).toBeLessThanOrEqual(32);
    if (i > 0) expect(points.slice(0, 2)).toEqual(pieces[i - 1]!.points!.slice(-2));
  }
});

test("a filled icon keeps its holes, in both fill rules", () => {
  const square = "M0 0H16V16H0z";
  const [same, other] = ["M4 4H12V12H4z", "M4 4V12H12V4z"];
  registerIcon("test-same-way", { viewBox: 16, path: `${square} ${same}` });
  registerIcon("test-other-way", { viewBox: 16, path: `${square} ${other}` });
  registerIcon("test-even-odd", { viewBox: 16, path: `${square} ${same} M7 7H9V9H7z`, fillRule: "evenodd" });
  registerIcon("test-two-holes", { viewBox: 16, path: `${square} M2 6V10H6V6z M10 6V10H14V6z` });
  expect(["test-same-way", "test-other-way", "test-even-odd"].map((name) => [covers(name, 2, 2.1), covers(name, 5, 8.1), covers(name, 8, 8.1)])).toEqual([
    [true, true, true],
    [true, false, false],
    [true, false, true],
  ]);
  expect([1, 4, 8, 12, 15].map((x) => covers("test-two-holes", x, 8.1))).toEqual([true, false, true, false, true]);
});

test("the viewBox of an icon can start anywhere", () => {
  registerIcon("test-material", { viewBox: "0 -960 960 960", path: "M0-960h480v480H0z" });
  expect([covers("test-material", 4, 4.1), covers("test-material", 12, 4.1), covers("test-material", 4, 12.1)]).toEqual([true, false, false]);
  registerIcon("test-wide", { viewBox: "0 0 32 16", path: "M0 0H32V16H0z" });
  expect([2, 8, 14].map((y) => covers("test-wide", 8.1, y))).toEqual([false, true, false]);
});

test("an icon that can't be drawn says why", () => {
  expect(() => registerIcon("test-bad", { viewBox: 24, path: "M1 1 X2" })).toThrow('The icon "test-bad" can\'t be drawn. "X" isn\'t part of a path');
  expect(() => registerIcon("test-bad", { viewBox: "24", path: "M1 1" })).toThrow('it needs a size, such as 24, or "0 0 24 24"');
});
