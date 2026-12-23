import { test } from "doomed/test";

test("Quarantine queue inspects receipts, handoffs, replay artifacts, and executes formal state transitions", (t) => {
  t.press("Quarantine & HIL");
  t.sees("e91d04ab2c", "Bundle List");

  // Select the quarantined Doomed canary crash bundle and check all 4 tabs
  t.press("e91d04ab2c · app");
  t.sees("Quarantined", "Bundle Inspector");
  t.press("Receipts (1)");
  t.sees("doomed:canary-trial");
  t.press("Handoff & Diff");
  t.sees("src/sessions.tsx");
  t.press("Replay");
  t.sees("sessions.create");

  // Return to Overview and drive ClaimFix -> FixPassed -> Re-Queued -> Tier-2 Tick -> Verified
  t.press("Overview");
  t.type("Transition note", "Fixed null session guard");
  t.press("Claim Fix");
  t.sees("Fixing", "Bundle Inspector");
  t.press("Mark Fix Passed");
  t.sees("Re-Queued", "Bundle Inspector");
  t.press("Tick Train");
  t.sees("Verified", "Bundle Inspector");
});

test("Rejected quarantine transition rolls back optimistically and displays rejection alert", (t) => {
  t.press("Quarantine & HIL");
  t.press("e91d04ab2c · app");
  t.rejectNext("transitionBundle", "conflict", "Bundle locked by central bisector");
  t.press("Claim Fix");
  t.sees("Bundle locked by central bisector");
  t.sees("Quarantined", "Bundle Inspector");
});
