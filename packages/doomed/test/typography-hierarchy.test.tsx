/** @jsxImportSource doomed */
// Mechanical typography, APCA perceptual contrast, and visual hierarchy audit test suite.
import { describe, expect, test } from "bun:test";
import { auditFrame, contrast } from "../src";
import { apcaContrast, apcaMinLc, auditTextScale } from "../src/experimental";
import { BAD_SUBJECTS, CLEAN_CONTROLS, renderSubject } from "./fixtures/typography-subjects";

describe("APCA-W3 perceptual contrast metrology", () => {
  test("computes polarity-aware Lc and exposes WCAG 2.x blind spots", () => {
    // High-contrast black on white vs white on black
    expect(apcaContrast(0x000000, 0xffffff)).toBeGreaterThan(105);
    expect(apcaContrast(0xffffff, 0x000000)).toBeLessThan(-105);

    // Dark-mode WCAG 2.x blind spot: #81817b on #181816 clears WCAG AA (>= 4.5:1) yet fails APCA Bronze (|Lc| < 45)
    expect(contrast(0x81817b, 0x181816)).toBeGreaterThanOrEqual(4.5);
    expect(Math.abs(apcaContrast(0x81817b, 0x181816))).toBeLessThan(40);

    // Light-mode vivid orange trap: #111111 on #ff7a00 clears WCAG AAA (> 7:1) yet sits below APCA Silver prose (60)
    expect(contrast(0x111111, 0xff7a00)).toBeGreaterThan(7.0);
    const orangeLc = apcaContrast(0x111111, 0xff7a00);
    expect(orangeLc).toBeGreaterThan(45);
    expect(orangeLc).toBeLessThan(60);

    // Threshold tiers distinguish fluent prose from spot UI text
    expect(apcaMinLc(15, false, true)).toEqual({ error: 45, warning: 60 });
    expect(apcaMinLc(15, false, false)).toEqual({ error: 45, warning: 45 });
    expect(apcaMinLc(24, true, false)).toEqual({ error: 35, warning: 45 });
  });
});

describe("Mechanical typography & visual hierarchy detection (B1–B10)", () => {
  for (const subject of BAD_SUBJECTS) {
    test(`${subject.id}: catches ${subject.expectedRule} (${subject.name})`, () => {
      const { surface, engine } = renderSubject(subject);
      try {
        const frameFindings = auditFrame(surface);
        const scaleFindings =
          subject.expectedRule === "text-scale-overflow" || subject.expectedRule === "text-scale-overlap"
            ? auditTextScale(
                engine,
                {
                  window: { width: subject.width, height: subject.height },
                  design: subject.design,
                },
                { isDark: subject.isDark },
              )
            : [];
        const all = [...frameFindings, ...scaleFindings];
        const rules = new Set(all.map((f) => f.rule));
        expect(rules.has(subject.expectedRule as never)).toBe(true);
      } finally {
        surface.close();
      }
    });
  }
});

describe("Clean UI negative controls — zero false positives (C1–C5)", () => {
  for (const control of CLEAN_CONTROLS) {
    test(`${control.id}: 0 findings on ${control.name}`, () => {
      const { surface, engine } = renderSubject(control);
      try {
        const frameFindings = auditFrame(surface);
        const scaleFindings = auditTextScale(
          engine,
          {
            window: { width: control.width, height: control.height },
            design: control.design,
          },
          { isDark: control.isDark },
        );
        expect([...frameFindings, ...scaleFindings]).toEqual([]);
      } finally {
        surface.close();
      }
    });
  }
});
