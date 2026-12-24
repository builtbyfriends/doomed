import { test } from "doomed/test";

test("a comment goes under its line", (t) => {
  t.press("Line 19");
  t.type("Comment", "Is this rate right?");
  t.press("Add comment");
  t.sees("Is this rate right?");
  t.seesNo("Add comment");
  t.press("src/cart/math.ts");
  t.seesNo("Is this rate right?");
});

test("a file without changes says so", (t) => {
  t.press("README.md");
  t.sees("README.md has no changes");
});
