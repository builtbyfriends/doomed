import { test } from "doomed/test";

const SIZE = { width: 1320, height: 820 };

test("A reported crash takes the change out, and its replay can be opened", (t) => {
  t.press("Crashes and releases");
  t.audit(SIZE);
  t.press("Change that crashed");
  t.press("Shorten the guide for agents");
  t.type("What went wrong", "The timeline stopped");
  t.type("Replay token", "dm1_timeline_crash_seed9");
  t.press("Report crash");
  t.sees("Crash reported");

  t.press("Needs attention");
  t.press("Shorten the guide for agents");
  t.sees("Quarantined", "Change");
  t.press("Replay");
  t.sees("doomed explore --replay dm1_timeline_crash_seed9");
});

test("A release is linked to a change", (t) => {
  t.press("Crashes and releases");
  t.press("Change in the release");
  t.press("Show the output of tools while they run");
  t.type("Version of the release", "1798061234567");
  t.press("Link release");
  t.press("Needs attention");
  t.press("Show the output of tools while they run");
  t.sees("dev.buildwithfriends.app 1798061234567", "Change");
});

test("The server can be changed", (t) => {
  t.press("Crashes and releases");
  t.type("Address of the server", "http://127.0.0.1:7420");
  t.press("Use this server");
  t.sees("Connected to http://127.0.0.1:7420");
});
