import { feature, Press, Stack, Text, text } from "doomed";
import { money } from "./money";
import { Shop } from "./shop";
import { shopSync } from "./sync";

/** Order history and optimistic order cancellation backed by synced `orders` & `products`. */
export const History = feature("history", {
  sync: shopSync,
  uses: { Shop },
  state: { error: text() },

  actions: {
    cancelOrder: {
      input: { orderId: text() },
      run: (s, { orderId }, { mutate }) => {
        s.error = "";
        mutate.cancelOrder({ orderId });
      },
    },
  },

  onRejected: (s, rejection) => {
    if (rejection.name === "cancelOrder") s.error = rejection.error;
  },

  view: (s, a, db, { Shop: shop }) => {
    const orders = [...db.orders.all()].sort((x, y) => y.number - x.number);
    return (
      <Stack label="Orders">
        <Text role="heading">Orders</Text>
        {s.error && <Text role="alert" color="danger">{s.error}</Text>}
        {orders.length === 0 && <Text color="muted">No orders yet</Text>}
        {orders.map((o) => {
          const items = o.items.reduce((n, i) => n + i.quantity, 0);
          return (
            <Stack key={o.id} label={`Order ${o.number}`} direction="row" spread>
              <Text>{`Order ${o.number}`}</Text>
              <Text color="muted">{`${items} ${items === 1 ? "item" : "items"}, ${money(o.total)}`}</Text>
              {o.status === "cancelled" ? (
                <Text color="muted">Cancelled</Text>
              ) : (
                <Press label={`Cancel order ${o.number}`} onPress={() => a.cancelOrder({ orderId: o.id })}>
                  Cancel
                </Press>
              )}
              <Press
                label={`Order again ${o.number}`}
                onPress={() => shop.actions.orderAgain({ items: o.items.map(({ id, quantity }) => ({ id, quantity })) })}
              >
                Order again
              </Press>
            </Stack>
          );
        })}
      </Stack>
    );
  },
});
