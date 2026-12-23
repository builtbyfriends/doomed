import { test } from "doomed/test";

test("Category filters the products, and the cart stays", (t) => {
  t.press("Add Mug");
  t.choose("Category", "desk");
  t.sees("Lamp", "Products");
  t.seesNo("Mug", "Products");
  t.sees("1 × $12.50 = $12.50", "Cart Mug");
  t.choose("Category", "all");
  t.sees("Mug", "Products");
});

test("Search ignores case, works with Category and says when nothing matches", (t) => {
  t.type("Search", "P");
  t.choose("Category", "desk");
  t.sees("Pen", "Products");
  t.seesNo("Pan", "Products");
  t.seesNo("Pot", "Products");
  t.type("Search", "zzz");
  t.sees("No products", "Products");
});

test("Cart limits still work for products that aren't shown", (t) => {
  t.press("Add Mug");
  t.type("Search", "pen");
  t.press("More Mug");
  t.disabled("More Mug");
  t.sees("2 × $12.50 = $25.00", "Cart Mug");
});

test("Stock limits Add and More, and Less removes the last one", (t) => {
  t.sees("Sold out", "Rake");
  t.disabled("Add Rake");
  t.press("Add Mug");
  t.sees("Cart: 1 item");
  t.press("More Mug");
  t.sees("Cart: 2 items");
  t.disabled("More Mug");
  t.disabled("Add Mug");
  t.seesNo("Sold out", "Mug");
  t.press("Less Mug");
  t.sees("1 × $12.50 = $12.50", "Cart Mug");
  t.press("Less Mug");
  t.seesNo("×", "Cart");
  t.sees("Cart: 0 items");
  t.disabled("Check out");
});

test("Live server price and stock updates sync via pull without losing the cart", (t) => {
  t.press("Add Mug");
  t.press("More Mug");
  t.type("Coupon", "SAVE10");
  t.press("Apply");
  const data = t.server;
  data.products![0]!.price = 2000;
  data.products![0]!.stock = 1;
  t.server = data;
  t.pull();
  t.sees("2 × $20.00 = $40.00", "Cart Mug");
  t.sees("Discount: -$4.00", "Cart");
  t.sees("Total: $36.00", "Cart");
  t.sees("Only 1 left", "Cart Mug");
  t.disabled("More Mug");
  t.disabled("Add Mug");
  t.press("Less Mug");
  t.sees("1 × $20.00", "Cart Mug");
});

test("Favorites change optimistically at once, coalesce when toggled fast, and roll back on rejection", (t) => {
  t.pauseSync();
  t.press("Favorite Mug");
  t.enabled("Unfavorite Mug");
  t.press("Unfavorite Mug");
  t.enabled("Favorite Mug");
  // Rapid toggle coalesced into a single pending mutation!
  t.equal(t.db.sync.pendingCount, 1);
  t.resumeSync();
  t.equal(t.server.products![0]!.favorite, false);

  t.press("Favorite Pen");
  t.rejectNext("setFavorite", "forbidden", "Read only");
  t.press("Favorite Mug");
  t.enabled("Favorite Mug");
  t.enabled("Unfavorite Pen");

  t.press("Favorites only");
  t.sees("Pen", "Products");
  t.seesNo("Mug", "Products");
});
