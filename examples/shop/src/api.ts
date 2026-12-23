import { createSyncServer, memorySyncBackend, reject } from "doomed/server";
import { shopSync } from "./sync";

const productSeed: [string, string, number, number][] = [
  ["Mug", "kitchen", 1250, 2],
  ["Pan", "kitchen", 3999, 5],
  ["Lamp", "desk", 2875, 4],
  ["Pen", "desk", 333, 20],
  ["Rake", "garden", 1899, 0],
  ["Pot", "garden", 720, 6],
];

export const shopSeed = {
  products: productSeed.map(([name, category, price, stock], i) => ({
    id: `p${i + 1}`,
    name,
    category,
    price,
    stock,
    favorite: false,
  })),
  cartItems: [],
  orders: [],
  coupons: [
    { id: "SAVE10", percent: 10, seconds: null },
    { id: "HALF", percent: 50, seconds: null },
    { id: "FLASH", percent: 20, seconds: 60 },
  ],
};

/** The shop sync server with authoritative stock & order cancellation conflict checks. */
export function createServer() {
  return createSyncServer(shopSync, {
    backend: memorySyncBackend({ seed: shopSeed }),
    mutators: {
      checkout: (tx, input, ctx) => {
        const cart = tx.cartItems.all();
        if (cart.length === 0) throw reject("validation", "The cart is empty");
        for (const item of cart) {
          const p = tx.products.get(item.productId);
          if (!p || p.stock < item.quantity) {
            throw reject("conflict", `Only ${p?.stock ?? 0} left of ${p?.name ?? item.productId}`);
          }
        }
        shopSync.mutators.checkout.run(tx, input, ctx);
      },
      cancelOrder: (tx, input, ctx) => {
        const o = tx.orders.get(input.orderId);
        if (!o || o.status === "cancelled") throw reject("conflict", "That order can't be cancelled");
        shopSync.mutators.cancelOrder.run(tx, input, ctx);
      },
    },
  });
}
