import { test } from "doomed/test";

const checkouts = (sent: string[]) => sent.filter((r) => r.startsWith("POST /checkout "));

test("Pressing Check out twice places one order, and the cart is locked meanwhile", (t) => {
  t.press("Add Mug");
  t.type("Coupon", "SAVE10");
  t.press("Apply");
  t.choose("Delivery", "express");
  t.hold("shop.checkout");
  t.press("Check out");
  t.disabled("Check out");
  t.disabled("More Mug");
  t.disabled("Less Mug");
  t.disabled("Add Pen");
  t.disabled("Delivery");
  t.release("shop.checkout");
  t.equal(checkouts(t.sent).length, 1);
  t.equal(t.server.orders.length, 1);
  t.equal(t.server.orders[0]!.total, 2325);
  t.sees("Order 1001 placed");
  t.sees("Cart: 0 items");
  t.sees('Coupon: ""');
  t.seesNo("Discount");
  t.sees("Delivery: express");
  t.sees("1 item, $23.25", "Order 1001");
});

test("After an order the products show the new stock, even if a reload was under way", (t) => {
  t.press("Add Mug");
  t.press("More Mug");
  t.hold("shop.products");
  t.wait(30);
  t.press("Check out");
  t.release("shop.products");
  t.release("shop.products");
  t.sees("Sold out", "Mug");
});

test("A failed order shows the error and keeps the cart", (t) => {
  t.press("Add Mug");
  t.server.products[0]!.stock = 0;
  t.press("Check out");
  t.sees("Only 0 left of Mug");
  t.sees("1 × $12.50", "Cart Mug");
  t.enabled("Check out");
});

test("Orders are listed newest first", (t) => {
  t.sees("No orders yet", "Orders");
  t.press("Add Pen");
  t.press("Check out");
  t.press("Add Pen");
  t.press("More Pen");
  t.press("Check out");
  t.sees("2 items, $6.66", "Order 1002");
  t.sees("1 item, $3.33", "Order 1001");
  const orders = t.screen("Orders");
  t.equal(orders.indexOf("Order 1002") < orders.indexOf("Order 1001"), true);
});

test("Orders that can't load can be loaded again, and the shop still works", (t) => {
  t.fail("orders.orders", "History is down");
  t.open();
  t.sees("History is down", "Orders");
  t.press("Add Mug");
  t.sees("Cart: 1 item");
  t.succeed("orders.orders");
  t.press("Load orders again");
  t.sees("No orders yet", "Orders");
});

test("Orders can be cancelled at the same time, and the stock comes back", (t) => {
  t.press("Add Mug");
  t.press("More Mug");
  t.press("Check out");
  t.press("Add Pen");
  t.press("Check out");
  t.hold("history.cancel");
  t.press("Cancel order 1001");
  t.disabled("Cancel order 1001");
  t.press("Cancel order 1002");
  t.release("history.cancel");
  t.release("history.cancel");
  t.sees("Cancelled", "Order 1001");
  t.sees("Cancelled", "Order 1002");
  t.seesNo("[Cancel order");
  t.seesNo("Sold out", "Mug");
  t.enabled("Add Mug");
});

test("A failed cancel shows the error in that order, and can be retried", (t) => {
  t.press("Add Pen");
  t.press("Check out");
  t.fail("history.cancel", "Too late");
  t.press("Cancel order 1001");
  t.sees("Too late", "Order 1001");
  t.succeed("history.cancel");
  t.press("Cancel order 1001");
  t.sees("Cancelled", "Order 1001");
  t.seesNo("Too late");
});

test("Order again adds on top, whatever the filters show", (t) => {
  t.press("Add Pen");
  t.press("Check out");
  t.press("Add Pen");
  t.type("Search", "zz");
  t.choose("Category", "garden");
  t.press("Favorites only");
  t.press("Order again 1001");
  t.sees("2 × $3.33", "Cart Pen");
  t.seesNo("Some items weren't added");
});

test("Order again stops at the stock and says so until the cart changes", (t) => {
  t.press("Add Mug");
  t.press("Check out");
  t.press("Cancel order 1001");
  t.press("Add Mug");
  t.press("More Mug");
  t.press("Order again 1001");
  t.sees("2 × $12.50", "Cart Mug");
  t.sees("Some items weren't added");
  t.press("Less Mug");
  t.seesNo("Some items weren't added");
});

test("Order again is disabled while an order is being placed", (t) => {
  t.press("Add Pen");
  t.press("Check out");
  t.press("Add Pen");
  t.hold("shop.checkout");
  t.press("Check out");
  t.disabled("Order again 1001");
});
