import { test } from "doomed/test";

test("The saved cart shows when the app opens, and syncs optimistically across devices", (t) => {
  const data = t.server;
  data.cartItems = [{ id: "p4", productId: "p4", quantity: 3 }];
  t.server = data;
  t.open();
  t.enabled("Add Mug");
  t.sees("3 × $3.33 = $9.99", "Cart Pen");
});

test("Rapid cart changes coalesce in the outbox and sync cleanly", (t) => {
  t.pauseSync();
  t.press("Add Pen");
  t.press("More Pen");
  t.sees("2 × $3.33 = $6.66", "Cart Pen");
  // Coalesced into a single `setCartQuantity` mutation!
  t.equal(t.db.sync.pendingCount, 1);
  t.flushSync();
  t.equal(t.server.cartItems, [{ id: "p4", productId: "p4", quantity: 2 }]);
  t.equal(t.pushed.filter((n) => n === "setCartQuantity").length, 1);
});

test("Offline cart changes survive relaunch and sync on reconnect", (t) => {
  t.offline();
  t.press("Add Pen");
  t.press("More Pen");
  t.sees("2 × $3.33 = $6.66", "Cart Pen");
  t.relaunch();
  t.sees("2 × $3.33 = $6.66", "Cart Pen");
  t.online();
  t.equal(t.server.cartItems, [{ id: "p4", productId: "p4", quantity: 2 }]);
});

test("Undo puts a removed line back with 1 item and expires after 5 seconds", (t) => {
  t.press("Add Mug");
  t.press("Add Pen");
  t.press("Less Mug");
  t.sees("Mug removed");
  t.press("Undo");
  t.sees("1 × $12.50 = $12.50", "Cart Mug");
  t.seesNo("Mug removed");

  t.press("Less Mug");
  t.wait(4);
  t.press("Less Pen");
  t.seesNo("Mug removed");
  t.wait(4);
  t.sees("Pen removed");
  t.wait(1.2);
  t.seesNo("Pen removed");
  t.seesNo("Undo");
});

test("The removed message clears when the product is added again or an order is placed", (t) => {
  t.press("Add Mug");
  t.press("Less Mug");
  t.press("Add Mug");
  t.seesNo("Mug removed");
  t.press("Add Pen");
  t.press("Less Pen");
  t.press("Check out");
  t.seesNo("Pen removed");
});

test("Delivery costs follow the choice and the discounted cart", (t) => {
  t.sees("Delivery: $0.00");
  t.choose("Delivery", "express");
  t.sees("Delivery: $0.00");
  t.press("Add Pen");
  t.sees("Delivery: $12.00");
  t.sees("Total: $15.33");
  t.choose("Delivery", "standard");
  t.sees("Delivery: $5.00");
  t.press("Add Pan");
  t.press("Add Mug");
  t.sees("Delivery: $0.00");
  t.type("Coupon", "SAVE10");
  t.press("Apply");
  t.sees("Discount: -$5.58");
  t.sees("Total: $50.24");
  t.press("Less Pen");
  t.sees("Delivery: $5.00");
});

test("Standard delivery is free at exactly $50.00", (t) => {
  const data = t.server;
  data.products![0]!.price = 2500;
  t.server = data;
  t.open();
  t.press("Add Mug");
  t.press("More Mug");
  t.choose("Delivery", "standard");
  t.sees("Delivery: $0.00");
  t.sees("Total: $50.00");
});
