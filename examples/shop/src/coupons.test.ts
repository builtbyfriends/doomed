import { test } from "doomed/test";

const apply = (t: any, code: string) => {
  t.type("Coupon", code);
  t.press("Apply");
};

test("A discount is rounded to the cent and follows the cart", (t) => {
  t.press("Add Pen");
  apply(t, "HALF");
  t.sees("Discount: -$1.67", "Cart");
  t.sees("Total: $1.66", "Cart");
  t.press("More Pen");
  t.sees("Discount: -$3.33", "Cart");
});

test("An invalid code shows the error and removes the discount", (t) => {
  t.press("Add Pen");
  apply(t, "HALF");
  apply(t, "NOPE");
  t.sees("That code isn't valid");
  t.seesNo("Discount");
  t.sees("Total: $3.33");
});

test("A code counts down and ends, also after the computer slept", (t) => {
  t.press("Add Pen");
  apply(t, "FLASH");
  t.sees("Code ends in 1:00");
  t.wait(1);
  t.sees("Code ends in 0:59");
  t.sleep(120);
  t.seesNo("Discount");
  t.seesNo("Code ends");
  t.sees("The code has ended");
});

test("Another valid code replaces the countdown", (t) => {
  t.press("Add Pen");
  apply(t, "FLASH");
  apply(t, "SAVE10");
  t.seesNo("Code ends");
  t.wait(90);
  t.sees("Discount: -$0.33");
  t.seesNo("The code has ended");
});

test("After an order the countdown is gone and no alert comes later", (t) => {
  t.press("Add Pen");
  apply(t, "FLASH");
  t.press("Check out");
  t.seesNo("Code ends");
  t.wait(90);
  t.seesNo("The code has ended");
});
