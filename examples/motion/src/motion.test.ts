import { test } from "doomed/test";

test("Choreography tab audits cleanly and distinguishes coherent shifts from chaotic grid scatter", (t) => {
  t.sees("Motion Studio");
  t.audit();

  // Coherent banner insertion glides all 4 queue rows down together with zero chaos/crossing findings
  const calmFindings = t.auditMotion(() => t.press("Insert Banner"));
  const chaosRules = new Set(["motion-chaos", "motion-crossing", "motion-overload"]);
  t.equal(
    calmFindings.filter((f) => chaosRules.has(f.rule)),
    [],
  );
  t.sees("Priority alert inserted");

  // Chaotic 6-card grid scatter triggers perceptual chaos/crossing warnings
  const scatterFindings = t.auditMotion(() => t.press("Scatter Grid"));
  t.equal(
    scatterFindings.some((f) => f.rule === "motion-chaos" || f.rule === "motion-crossing"),
    true,
  );
});

test("Spring Lab switches profiles, animates deterministically, and stays layout-clean", (t) => {
  t.choose("Studio View", "springs");
  t.sees("Spring Track");
  t.audit();

  t.choose("Spring Profile", "expressive");
  t.press("Launch Spring");
  t.wait(0.2);
  t.sees("Lively 18% overshoot");
  t.press("Reset Spring");
  t.sees("x=40px");
});

test("Pointer Course tracks clicks, layout shifts, and continuous Canvas drags", (t) => {
  t.choose("Studio View", "pointer");
  t.audit();
  t.press("Goal Pad");
  t.sees("Last: Goal Pad (1)");
  t.press("Shift Target");
  t.press("Moving Target");
  t.sees("Last: Moving Target (2)");
  t.draw("Drag Pad", [24, 24, 180, 70, 340, 100]);
  t.sees("Drag Pad (3 sampled points)");
});
