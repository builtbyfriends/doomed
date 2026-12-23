import { feature, flag, map, number, Press, Stack, Text, text } from "doomed";
import { money } from "./money";
import { Orders } from "./orders";
import { Problem } from "./rows";
import { Shop } from "./shop";

/** The order history, and cancelling orders. */
export const History = feature("history", {
  uses: { Orders, Shop },

  state: {
    /**
     * Orders, by number, whose cancellation was asked for and not refused. It stays after success,
     * so the button doesn't work again while the list still says the order is placed.
     */
    cancelling: map(flag()),
    /** Why the server refused to cancel, by order number. */
    errors: map(text()),
  },

  writes: {
    cancel: {
      input: { number: number() },
      request: ({ number }) => ({ post: `/orders/${number}/cancel` }),
      done: (_s, _, { uses }) => {
        uses.Orders.refresh("orders");
        uses.Shop.refresh("products");
      },
      failed: (s, { input, error }) => {
        delete s.cancelling[String(input.number)];
        s.errors[String(input.number)] = error;
      },
    },
  },

  actions: {
    cancelOrder: {
      input: { number: number() },
      run: (s, { number }, { writes }) => {
        const key = String(number);
        if (s.cancelling[key]) return;
        s.cancelling[key] = true;
        delete s.errors[key];
        writes.cancel({ number });
      },
    },
  },

  checks: {
    "An order with a cancel error can be cancelled again": (s) => Object.keys(s.errors).every((key) => !s.cancelling[key]),
  },

  view: (s, a, _data, { Orders: { data: { orders }, actions }, Shop: shop }) => (
    <Stack label="Orders">
      <Text role="heading">Orders</Text>
      {orders.status === "loading" && <Text color="muted">Loading orders</Text>}
      {orders.status === "failed" && (
        <Problem text={orders.error} correction="Load orders again" onPress={() => actions.reload()} />
      )}
      {orders.ready && !orders.refreshing && orders.value.length === 0 && <Text color="muted">No orders yet</Text>}
      {orders.ready && [...orders.value].reverse().map((o) => {
        const key = String(o.number);
        const items = o.items.reduce((n, i) => n + i.quantity, 0);
        return (
          <Stack key={key} label={`Order ${o.number}`} direction="row" spread>
            <Text>{`Order ${o.number}`}</Text>
            <Text color="muted">{`${items} ${items === 1 ? "item" : "items"}, ${money(o.total)}`}</Text>
            {o.status === "cancelled"
              ? <Text color="muted">Cancelled</Text>
              : <Press label={`Cancel order ${o.number}`} disabled={!!s.cancelling[key]} onPress={() => a.cancelOrder({ number: o.number })}>Cancel</Press>}
            <Press
              label={`Order again ${o.number}`}
              disabled={!shop.state.loaded || shop.data.checkout.running || !shop.data.products.last}
              onPress={() => shop.actions.orderAgain({ items: o.items.map(({ id, quantity }) => ({ id, quantity })) })}
            >
              Order again
            </Press>
            {s.errors[key] && o.status !== "cancelled" && <Text role="alert" color="danger">{s.errors[key]}</Text>}
          </Stack>
        );
      })}
    </Stack>
  ),
});
