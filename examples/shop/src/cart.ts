import { flag, number, record, text } from "doomed";

export const Product = record({ id: text(), name: text(), category: text(), price: number(), stock: number(), favorite: flag() });
/** A cart line, as the server saves it. Names, prices and stock come from the products. */
export const Item = record({ id: text(), quantity: number() });

/** The line that Less removed last: what Undo puts back, and where. */
export const Removed = record({ id: text(), index: number(), at: number() });

export type Items = { id: string; quantity: number }[];

export const sameItems = (a: Items, b: Items) => a.length === b.length && a.every((l, i) => l.id === b[i]?.id && l.quantity === b[i]?.quantity);

export const copy = (items: Items) => items.map(({ id, quantity }) => ({ id, quantity }));

interface Saving {
  data: { saveCart: { sent: boolean } };
  writes: { saveCart(input: { items: Items }): void };
  ignore(write: "saveCart"): void;
}

/** Call after the user changes the cart: it gets saved, and what was said about the last Order again no longer holds. */
export const cartChanged = (s: { cart: Items; onServer: Items | null; someNotAdded: boolean }, { data, writes, ignore }: Saving) => {
  s.someNotAdded = false;
  // Changed and changed back: there's nothing to save.
  if (!data.saveCart.sent && s.onServer && sameItems(s.cart, s.onServer)) ignore("saveCart");
  else writes.saveCart({ items: copy(s.cart) });
};
