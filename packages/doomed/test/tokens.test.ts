import { describe, expect, test } from "bun:test";
import * as doomed from "../src/index";
import { contrast, lookOf, oklch, oklchOver, signalNames, unreadable } from "@doomed/protocol/tokens";
import { sevenYearsDesign } from "../../../examples/seven-years/src/tokens";

describe("Material 3-aligned token schema", () => {
  test("oklch converts achromatic and chromatic values accurately", () => {
    expect(oklch(0, 0, 0)).toBe(0x000000);
    expect(oklch(1, 0, 0)).toBe(0xffffff);
    // Seven Years light purple accent oklch(0.549 0.228 294.32)
    const purple = oklch(0.549, 0.228, 294.32);
    expect((purple >> 16) & 0xff).toBeGreaterThan(100);
    expect(purple & 0xff).toBeGreaterThan(200);
    // Alpha compositing blends smoothly onto base
    const base = oklch(0.97, 0.003, 264.54);
    const over = oklchOver(0.206, 0, 0, 0.72, base);
    expect(contrast(over, base)).toBeGreaterThan(6);
  });

  test("derives tonal surfaces, borderStrong, focusRing, and spring presets cleanly", () => {
    const light = lookOf({}, false);
    const dark = lookOf({}, true);
    expect(light.color.surfaceLow).not.toBe(light.color.surface);
    expect(dark.color.surfaceHigh).not.toBe(dark.color.surface);
    expect(light.color.borderStrong).not.toBe(light.color.border);
    expect(light.spring.spatial.stiffness).toBeGreaterThan(light.spring.gentle.stiffness);
    expect(light.radius.full).toBe(999);
    expect(light.textSize.xs).toBe(12);
    expect(unreadable()).toEqual([]);
  });

  test("automatically guarantees WCAG AA (>= 4.5:1) M3 on*Container ink even for vibrant light-mode hues", () => {
    // Seven Years light yellow (2.9:1 raw) and green (2.9:1 raw) must still produce >= 4.5:1 readable container inks.
    expect(unreadable(sevenYearsDesign)).toEqual([]);
    for (const isDark of [false, true]) {
      const look = lookOf(sevenYearsDesign, isDark);
      for (const signal of signalNames) {
        expect(contrast(look.tint[signal].ink, look.tint[signal].fill)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(look.tint[signal].ink, look.color.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(look.tint[signal].ink, look.color.background)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(look.color.onAccent, look.color.accent)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

test("the selected row of a menu stands out, in both themes", () => {
  for (const isDark of [true, false]) {
    const { surfaceHigh, control } = lookOf({}, isDark).color;
    expect(contrast(surfaceHigh, control)).toBeGreaterThan(1.08);
  }
});

test("an app can check the contrast of its own design", () => {
  expect(doomed.contrast(0xffffff, 0x000000)).toBeCloseTo(21, 5);
  expect(doomed.unreadable({ color: { muted: { light: 0xbbbbbb, dark: 0xbbbbbb } } })[0]).toContain("color.muted.light on background has a contrast of");
});
