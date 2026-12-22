import { feature, list, number, record, text } from "doomed";

/** What the customer ordered before. history.tsx shows it. */
export const Orders = feature("orders", {
  state: {},
  reads: {
    orders: {
      value: list(record({ number: number(), items: list(record({ id: text(), quantity: number() })), total: number(), status: text() })),
      request: () => ({ get: "/orders" }),
    },
  },
  actions: {
    reload: { run: (_s, _, { refresh }) => refresh("orders") },
  },
  view: () => null,
});
