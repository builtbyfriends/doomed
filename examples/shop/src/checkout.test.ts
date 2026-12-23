import { test } from "doomed/test";

test("Check out places an order optimistically, clears the cart, and decrements stock", (t) => {
  t.press("Add Mug");
  t.type("Coupon", "SAVE10");
  t.press("Apply");
  t.choose("Delivery", "express");
  t.press("Check out");
  t.equal(t.server.orders!.length, 1);
  t.equal(t.server.orders![0]!.total, 2325);
  t.sees("Order 1001 placed");
  t.sees("Cart: 0 items");
  t.sees('Coupon: ""');
  t.seesNo("Discount");
  t.sees("Delivery: express");
  t.sees("1 item, $23.25", "Order 1001");
});

test("After ordering all stock, the product shows Sold out", (t) => {
  t.press("Add Mug");
  t.press("More Mug");
  t.press("Check out");
  t.sees("Sold out", "Mug");
});

test("A server stock conflict rolls back the optimistic order, keeps the cart, and surfaces the error", (t) => {
  t.press("Add Mug");
  // Another buyer wipes out Mug stock on the server before we check out!
  t.pauseSync();
  const data = t.server;
  data.products![0]!.stock = 0;
  t.server = data;
  t.press("Check out");
  // Optimistically placed at 0ms...
  t.sees("Order 1001 placed");
  // ...then server rejects due to stock conflict -> rolled back automatically & alert shown!
  t.flushSync();
  t.sees("Only 0 left of Mug");
  t.sees("1 × $12.50", "Cart Mug");
  t.equal(t.server.orders!.length, 0);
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

test("Orders can be cancelled optimistically and stock comes back immediately", (t) => {
  t.press("Add Mug");
  t.press("More Mug");
  t.press("Check out");
  t.press("Add Pen");
  t.press("Check out");
  t.press("Cancel order 1001");
  t.press("Cancel order 1002");
  t.sees("Cancelled", "Order 1001");
  t.sees("Cancelled", "Order 1002");
  t.seesNo("[Cancel order");
  t.seesNo("Sold out", "Mug");
  t.enabled("Add Mug");
});

test("A rejected cancel rolls back and shows the error", (t) => {
  t.press("Add Pen");
  t.press("Check out");
  t.rejectNext("cancelOrder", "conflict", "Too late");
  t.press("Cancel order 1001");
  t.sees("Too late", "Orders");
  t.enabled("Cancel order 1001");
  t.press("Cancel order 1001");
  t.sees("Cancelled", "Order 1001");
});

test("Order again adds on top regardless of filters and caps at stock", (t) => {
  t.press("Add Mug");
  t.press("Check out");
  t.press("Cancel order 1001");
  t.press("Add Mug");
  t.press("More Mug");
  t.type("Search", "zz");
  t.choose("Category", "garden");
  t.press("Favorites only");
  t.press("Order again 1001");
  t.sees("2 × $12.50", "Cart Mug");
  t.sees("Some items weren't added");
  t.press("Less Mug");
  t.seesNo("Some items weren't added");
});
