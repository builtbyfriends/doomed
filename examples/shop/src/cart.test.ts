import { test } from "doomed/test";

const saves = (sent: string[]) => sent.filter((r) => r.startsWith("POST /cart "));

test("The saved cart shows when the app opens, and isn't saved again", (t) => {
  t.server.cart = [{ id: "p4", quantity: 3 }];
  t.hold("shop.savedCart");
  t.open();
  t.disabled("Add Mug");
  t.release("shop.savedCart");
  t.enabled("Add Mug");
  t.sees("3 × $3.33 = $9.99", "Cart Pen");
  t.wait(5);
  t.equal(saves(t.sent).length, 0);
});

test("A saved cart that can't load can be loaded again", (t) => {
  t.server.cart = [{ id: "p4", quantity: 1 }];
  t.fail("shop.savedCart", "Server is down");
  t.open();
  t.sees("Server is down", "Cart");
  t.disabled("Add Mug");
  t.succeed("shop.savedCart");
  t.press("Load cart again");
  t.sees("1 × $3.33", "Cart Pen");
});

test("The cart is saved once, 1 second after the last change", (t) => {
  t.press("Add Pen");
  t.wait(0.8);
  t.press("More Pen");
  t.wait(0.8);
  t.equal(saves(t.sent).length, 0);
  t.wait(0.5);
  t.equal(saves(t.sent).length, 1);
  t.equal(t.server.cart, [{ id: "p4", quantity: 2 }]);
  t.wait(5);
  t.equal(saves(t.sent).length, 1);
});

test("Only one save at a time, and the newest cart is saved afterwards", (t) => {
  t.hold("shop.saveCart");
  t.press("Add Pen");
  t.wait(1.5);
  t.press("More Pen");
  t.wait(3);
  t.equal(saves(t.sent).length, 1);
  t.release("shop.saveCart");
  t.wait(1.5);
  t.release("shop.saveCart");
  t.equal(saves(t.sent).length, 2);
  t.equal(t.server.cart, [{ id: "p4", quantity: 2 }]);
});

test("A failed save shows an alert, and Save again saves at once", (t) => {
  t.fail("shop.saveCart", "No");
  t.press("Add Pen");
  t.wait(2);
  t.sees("Couldn't save the cart", "Cart");
  t.succeed("shop.saveCart");
  t.press("Save again");
  t.equal(t.server.cart, [{ id: "p4", quantity: 1 }]);
  t.seesNo("Couldn't save the cart");
});

test("An order waits for a save under way, so the old cart doesn't come back", (t) => {
  t.hold("shop.saveCart");
  t.press("Add Pen");
  t.wait(1.5);
  t.press("Check out");
  t.equal(t.server.orders.length, 0);
  t.release("shop.saveCart");
  t.sees("Order 1001 placed");
  t.wait(5);
  t.equal(t.server.cart, []);
  t.equal(saves(t.sent).length, 1);
});

test("A change not yet saved is never saved after an order", (t) => {
  t.press("Add Pen");
  t.press("Check out");
  t.wait(5);
  t.equal(saves(t.sent).length, 0);
  t.equal(t.server.cart, []);
});

test("Undo puts a removed line back where it was, with 1 item", (t) => {
  t.press("Add Mug");
  t.press("Add Pen");
  t.press("More Pen");
  t.press("Add Pot");
  t.press("Less Pen");
  t.press("Less Pen");
  t.sees("Pen removed");
  t.press("Undo");
  t.sees("1 × $3.33", "Cart Pen");
  t.seesNo("Pen removed");
  const cart = t.screen("Cart");
  t.equal(cart.indexOf("Mug") < cart.indexOf("Pen") && cart.indexOf("Pen") < cart.indexOf("Pot"), true);
});

test("Undo lasts 5 seconds, starting again for another line", (t) => {
  t.press("Add Mug");
  t.press("Add Pen");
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

test("The removed message goes when the product is added again or an order is placed", (t) => {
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
  t.server.products[0]!.price = 2500;
  t.open();
  t.press("Add Mug");
  t.press("More Mug");
  t.choose("Delivery", "standard");
  t.sees("Delivery: $0.00");
  t.sees("Total: $50.00");
});
