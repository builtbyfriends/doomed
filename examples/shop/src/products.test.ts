import { test } from "doomed/test";

const posts = (sent: string[], path: string) => sent.filter((r) => r.startsWith(`POST ${path} `));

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

test("Loading shows, and a failed load can be tried again", (t) => {
  t.hold("shop.products");
  t.open();
  t.sees("Loading");
  t.fail("shop.products", "Server is down");
  t.release("shop.products");
  t.sees("Server is down");
  t.succeed("shop.products");
  t.press("Try again");
  t.sees("$12.50", "Mug");
});

test("Products reload every 30 seconds, and the cart follows new prices and stock", (t) => {
  t.press("Add Mug");
  t.press("More Mug");
  t.type("Coupon", "SAVE10");
  t.press("Apply");
  t.server.products[0]!.price = 2000;
  t.server.products[0]!.stock = 1;
  t.hold("shop.products");
  t.wait(30);
  t.sees("$12.50", "Mug");
  t.enabled("Add Pen");
  t.release("shop.products");
  t.sees("2 × $20.00 = $40.00", "Cart Mug");
  t.sees("Discount: -$4.00", "Cart");
  t.sees("Total: $36.00", "Cart");
  t.sees("Only 1 left", "Cart Mug");
  t.disabled("More Mug");
  t.disabled("Add Mug");
  t.press("Less Mug");
  t.sees("1 × $20.00", "Cart Mug");
});

test("A failed reload keeps the products, without an error", (t) => {
  t.fail("shop.products", "Server is down");
  t.wait(30);
  t.sees("$12.50", "Mug");
  t.seesNo("Server is down");
  t.seesNo("Try again");
  t.succeed("shop.products");
  t.server.products[0]!.price = 1300;
  t.wait(30);
  t.sees("$13.00", "Mug");
});

test("A favorite changes at once, and Favorites only works with the other filters", (t) => {
  t.hold("favorites.save");
  t.press("Favorite Mug");
  t.press("Favorite Pen");
  t.enabled("Unfavorite Mug");
  t.release("favorites.save");
  t.release("favorites.save");
  t.equal(t.server.products[0]!.favorite, true);
  t.press("Favorites only");
  t.sees("Mug", "Products");
  t.seesNo("Lamp", "Products");
  t.choose("Category", "desk");
  t.seesNo("Mug", "Products");
  t.type("Search", "zz");
  t.sees("No products", "Products");
  t.type("Search", "");
  t.choose("Category", "all");
  t.press("Favorites only");
  t.sees("Lamp", "Products");
  t.open();
  t.enabled("Unfavorite Mug");
});

test("A refused favorite changes back and leaves others alone", (t) => {
  t.press("Favorite Pen");
  t.fail("favorites.save", "No");
  t.press("Favorite Mug");
  t.sees("Couldn't change the favorite");
  t.enabled("Favorite Mug");
  t.enabled("Unfavorite Pen");
});

test("Quick presses on one favorite end with the last one, one request at a time", (t) => {
  t.hold("favorites.save");
  t.press("Favorite Mug");
  t.press("Unfavorite Mug");
  t.equal(posts(t.sent, "/products/p1/favorite").length, 1);
  t.release("favorites.save");
  t.release("favorites.save");
  t.enabled("Favorite Mug");
  t.equal(t.server.products[0]!.favorite, false);
});
