import { test } from "doomed/test";

test("A figure plays to its end, and one step can play alone", (t) => {
  t.press("Publish version 2");
  t.wait(12);
  t.sees("Version 2 draws in the same window. The window was never closed.", "An update");
  t.press("1. Send the difference");
  t.wait(3);
  t.sees("The server sends only the bytes that changed, signed with your key.", "An update");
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

test("Offline sales wait, and don't undo what someone else sold", (t) => {
  t.press("Take Ann offline");
  t.press("Sell as Ann");
  t.press("Sell as Bo");
  t.sees("1 waiting", "Ann's app");
  t.wait(5);
  t.sees("19 mugs", "Server");
  t.press("Put Ann online");
  t.wait(5);
  t.sees("18 mugs", "Server");
  t.sees("18 mugs", "Ann's app");
  t.sees("18 mugs", "Bo's app");
});
