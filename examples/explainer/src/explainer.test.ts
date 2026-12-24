import { test } from "doomed/test";

test("Each press plays the next move, and the last one resets the drawing", (t) => {
  t.press("Do some work", { in: "The auto-updater" });
  t.wait(3);
  t.press("Ship version 2", { in: "The auto-updater" });
  t.wait(3);
  t.press("Restart", { in: "The auto-updater" });
  t.wait(3);
  t.press("Reset", { in: "The auto-updater" });
  t.sees("Do some work", "The auto-updater");
});

test("A timeline can stop and go on", (t) => {
  t.press("Play: A live update");
  t.wait(2);
  t.press("Pause: A live update");
  t.press("Play: A live update");
  t.wait(10);
  t.sees("Play", "A live update");
});

test("The counter shows the same count to each reader", (t) => {
  t.press("Count: 3", { in: "The counter, running" });
  t.choose("Reader", "A screen reader");
  t.sees("Count: 4, button", "Who reads it");
});

test("Going back and adding something drops the steps after it", (t) => {
  t.sees("Cart: $125");
  t.press("Add Mug, $12");
  t.sees("Cart: $137");
});
