import { test } from "doomed/test";

const SIZE = { width: 1320, height: 820 };
const CRASHED = "Select a new session right away";

test("A quarantined change shows its checks, and is verified after a fix", (t) => {
  t.press("Needs attention");
  t.press(CRASHED);
  t.sees("Quarantined", "Change");
  t.audit(SIZE);
  t.press("Checks");
  t.sees("doomed:canary-trial");
  t.press("Context");
  t.sees("src/sessions.tsx");
  t.audit(SIZE);
  t.press("Replay");
  t.sees("sessions.create");

  t.press("Details");
  t.type("Note", "Fixed the empty session");
  t.press("Start a fix");
  t.sees("Being fixed", "Change");
  t.press("Fix passed");
  t.sees("Waiting again", "Change");
  t.press("Overview");
  t.press("Check now");
  t.press("Changes");
  t.press(CRASHED);
  t.sees("Verified", "Change");
});

test("A rejected action is undone, and says why", (t) => {
  t.press("Needs attention");
  t.press(CRASHED);
  t.rejectNext("transitionBundle", "conflict", "Another fix has started");
  t.press("Start a fix");
  t.sees("Another fix has started");
  t.sees("Quarantined", "Change");
});
