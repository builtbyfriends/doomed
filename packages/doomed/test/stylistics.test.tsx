/** @jsxImportSource doomed */
// Band-2 ("average human" perceptual craft) stylistic auditor test suite.
import { describe, expect, test } from "bun:test";
import { auditFrame } from "../src";
import { auditStylistics, formatStylistics } from "../src/experimental";
import { STYLISTIC_BAD_SUBJECTS } from "./fixtures/stylistic-subjects";
import { CLEAN_CONTROLS, renderSubject } from "./fixtures/typography-subjects";

describe("Band-2 perceptual craft detection (S1–S5)", () => {
  for (const subject of STYLISTIC_BAD_SUBJECTS) {
    test(`${subject.id}: passes Band-1 with 0 errors and catches ${subject.expectedRule} in auditStylistics`, () => {
      const { surface } = renderSubject(subject);
      try {
        // Band-1 default auditFrame stays error-free on purely stylistic defects
        const band1Errors = auditFrame(surface).filter((f) => f.severity === "error");
        expect(band1Errors).toEqual([]);

        // Band-2 auditStylistics catches the exact targeted craft flaw and deducts score
        const report = auditStylistics(surface);
        const rules = new Set(report.findings.map((f) => f.rule));
        expect(rules.has(subject.expectedRule as never)).toBe(true);
        expect(report.score).toBeLessThan(100);
        expect(formatStylistics(report)).toContain(subject.expectedRule!);

        // Opt-in `checkStylistics: true` also surfaces the rule directly inside auditFrame
        const combined = auditFrame(surface, { checkStylistics: true });
        expect(combined.some((f) => f.rule === subject.expectedRule)).toBe(true);
      } finally {
        surface.close();
      }
    });
  }
});

describe("Band-2 clean negative controls — 100/100 zero false positives (C1–C5)", () => {
  for (const control of CLEAN_CONTROLS) {
    test(`${control.id}: scores 100/100 with 0 stylistic warnings on ${control.name}`, () => {
      const { surface } = renderSubject(control);
      try {
        const report = auditStylistics(surface);
        expect(report.findings).toEqual([]);
        expect(report.score).toBe(100);
      } finally {
        surface.close();
      }
    });
  }
});
