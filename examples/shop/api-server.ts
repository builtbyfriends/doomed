// Runs the shop's sync + WebSocket live cursors server backed by SQLite WAL.
import { createSyncServer, reject, sqliteSyncBackend } from "doomed/server";
import { shopSeed } from "./src/api";
import { shopSync } from "./src/sync";

const syncServer = createSyncServer(shopSync, {
  backend: sqliteSyncBackend("dist/shop-server.db", { seed: shopSeed }),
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

const server = Bun.serve({
  port: 4100,
  hostname: "localhost",
  fetch: (req, srv) => syncServer.fetch(req, srv),
  websocket: syncServer.websocket,
});
console.log(`The shop's sync server is at ${server.url}`);
