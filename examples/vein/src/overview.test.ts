import { test } from "doomed/test";

const SIZE = { width: 1320, height: 820 };

test("A check verifies the changes that wait", (t) => {
  t.sees("1 change waits for the next check");
  t.audit(SIZE);
  t.press("Check now");
  t.sees("f409c12ab8", "Projects");
  t.sees("Every change was checked", "Overview");
});

test("A project shows only its changes", (t) => {
  t.press("blood", { in: "Projects in the sidebar" });
  t.sees("Add an index for releases to the database", "List of changes");
  t.seesNo("Shorten the guide for agents", "List of changes");
  t.audit(SIZE);
});
