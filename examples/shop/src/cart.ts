import { flag, number, record, text } from "doomed";
import type { Delivery } from "./delivery";

export const Product = record({ id: text(), name: text(), category: text(), price: number(), stock: number(), favorite: flag() });
/** A cart line, as the server saves it. Names, prices and stock come from the products. */
export const Item = record({ id: text(), quantity: number() });

/** The line that Less removed last: what Undo puts back, and where. */
export const Removed = record({ id: text(), index: number(), at: number() });

export type Items = { id: string; quantity: number }[];

export const sameItems = (a: Items, b: Items) => a.length === b.length && a.every((l, i) => l.id === b[i]?.id && l.quantity === b[i]?.quantity);

export const copy = (items: Items) => items.map(({ id, quantity }) => ({ id, quantity }));

/** What checkout sends. The coupon is the one there was when Check out was pressed; delivery can't change while placing. */
export const orderOf = (s: { cart: Items; orderCoupon: string | null; delivery: Delivery }) => ({ items: copy(s.cart), coupon: s.orderCoupon, delivery: s.delivery });

/** Call after the user changes the cart: it gets saved, and what was said about the last Order again no longer holds. */
export const cartChanged = (s: { changedAt: number | null; someNotAdded: boolean }, now: number) => {
  s.changedAt = now;
  s.someNotAdded = false;
};

export const startSaving = (s: { changedAt: number | null; saveFailed: boolean; saving: boolean }) => {
  s.changedAt = null;
  s.saveFailed = false;
  s.saving = true;
};
