// The shop at its last version. `versions.ts` makes the earlier ones: it leaves out what has a higher number after the +.
import { feature, list, number, record, Stack, Surface, Text, text, flag } from "doomed";
import { Press } from "doomed"; // +2
import { map } from "doomed"; // +2
import { Input } from "doomed"; // +4
import { Choice, choice } from "doomed"; // +5
import { optional } from "doomed"; // +7

const VERSION = 10;

const Product = record({ id: text(), name: text(), category: text(), price: number(), stock: number(), favorite: flag() });
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const categories = ["all", "kitchen", "desk", "garden"] as const; // +5
const deliveries = ["pickup", "standard", "express"] as const; // +8
const fees = { pickup: 0, standard: 500, express: 1200 }; // +8

export const Shop = feature("shop", {
  state: {
    cart: map(number()), // +2
    query: text(), // +4
    category: choice(categories), // +5
    favorites: map(flag()), // +6
    code: text(), // +7
    discount: optional(record({ code: text(), percent: number() })), // +7
    delivery: choice(deliveries), // +8
  },

  reads: {
    products: { value: list(Product), request: () => ({ get: "/products" }) },
    // +10 {
    orders: {
      value: list(record({ number: number(), items: list(record({ name: text(), quantity: number() })), total: number() })),
      request: () => ({ get: "/orders" }),
    },
    // +10 }
  },

  // +7 {
  writes: {
    coupon: {
      input: { code: text() },
      result: record({ code: text(), percent: number() }),
      request: ({ code }) => ({ post: "/coupon", body: { code } }),
      done: (s, { result }) => { s.discount = result; },
      failed: (s) => { s.discount = null; },
    },
    // +9 {
    checkout: {
      input: { items: list(record({ id: text(), quantity: number() })), coupon: optional(text()), delivery: choice(deliveries) },
      result: record({ order: number() }),
      request: ({ items, coupon, delivery }) => ({ post: "/checkout", body: coupon ? { items, coupon, delivery } : { items, delivery } }),
      done: (s) => {
        s.cart = {};
        s.code = "";
        s.discount = null;
      },
      refresh: [
        "products",
        "orders", // +10
      ],
    },
    // +9 }
  },
  // +7 }

  actions: {
    // +2 {
    add: {
      input: { id: text() },
      run: (s, { id }, { data }) => {
        const stock = data.products.last?.find((p) => p.id === id)?.stock ?? 0;
        s.cart[id] = Math.min(stock, (s.cart[id] ?? 0) + 1);
      },
    },
    // +3 {
    less: {
      input: { id: text() },
      run: (s, { id }) => {
        const quantity = (s.cart[id] ?? 0) - 1;
        if (quantity > 0) s.cart[id] = quantity;
        else delete s.cart[id];
      },
    },
    // +3 }
    search: { input: { query: text() }, run: (s, { query }) => { s.query = query; } }, // +4
    filter: { input: { category: text() }, run: (s, { category }) => { s.category = category as typeof s.category; } }, // +5
    favorite: { input: { id: text() }, run: (s, { id }) => { s.favorites[id] = !s.favorites[id]; } }, // +6
    typeCode: { input: { code: text() }, run: (s, { code }) => { s.code = code; } }, // +7
    applyCode: { run: (s, _, { writes }) => writes.coupon({ code: s.code }) }, // +7
    deliver: { input: { delivery: text() }, run: (s, { delivery }) => { s.delivery = delivery as typeof s.delivery; } }, // +8
    // +9 {
    checkOut: {
      run: (s, _, { data, writes }) => {
        if (data.checkout.running) return;
        const items = Object.entries(s.cart).map(([id, quantity]) => ({ id, quantity }));
        writes.checkout({ items, coupon: s.discount?.code ?? null, delivery: s.delivery });
      },
    },
    // +9 }
    // +2 }
  },

  view: (s, a, data) => {
    const products = data.products.last ?? [];
    let shown = products;
    shown = shown.filter((p) => p.name.toLowerCase().includes(s.query.toLowerCase())); // +4
    shown = shown.filter((p) => s.category === "all" || p.category === s.category); // +5
    const items = Object.values(s.cart).reduce((n, quantity) => n + quantity, 0); // +2
    const lines = products.filter((p) => s.cart[p.id]); // +3
    let total = lines.reduce((n, p) => n + p.price * s.cart[p.id]!, 0); // +3
    const saved = Math.round((total * (s.discount?.percent ?? 0)) / 100); // +7
    total -= saved; // +7
    if (items > 0) total += s.delivery === "standard" && total >= 5000 ? 0 : fees[s.delivery]; // +8
    return (
      <Stack gap="md">
        <Stack direction="row" spread>
          <Text size="lg" role="heading">Shop</Text>
          <Text color="muted">{`Cart: ${items}`}</Text>{/* +2 */}
          <Text size="lg" color="success">{`v${VERSION}`}</Text>
        </Stack>
        {/* +4 { */}
        <Stack direction="row">
          <Input label="Search" value={s.query} onChange={(query) => a.search({ query })} />
          <Choice label="Category" value={s.category} options={categories} onChange={(category) => a.filter({ category })} />{/* +5 */}
        </Stack>
        {/* +4 } */}
        <Surface>
          <Stack label="Products" divided>
            {shown.map((p) => (
              <Stack key={p.id} label={p.name} direction="row" spread>
                <Text>{p.name}</Text>
                <Text color="muted">{money(p.price)}</Text>
                <Press label={`Favorite ${p.name}`} selected={!!s.favorites[p.id]} onPress={() => a.favorite({ id: p.id })}>Favorite</Press>{/* +6 */}
                <Press label={`Add ${p.name}`} disabled={(s.cart[p.id] ?? 0) >= p.stock} onPress={() => a.add({ id: p.id })}>Add</Press>{/* +2 */}
              </Stack>
            ))}
          </Stack>
        </Surface>
        {/* +3 { */}
        <Surface label="Cart">
          {lines.map((p) => (
            <Stack key={p.id} label={`Cart ${p.name}`} direction="row" spread>
              <Text>{`${s.cart[p.id]} × ${p.name}`}</Text>
              <Text color="muted">{money(p.price * s.cart[p.id]!)}</Text>
              <Press label={`Less ${p.name}`} onPress={() => a.less({ id: p.id })}>Less</Press>
            </Stack>
          ))}
          {/* +7 { */}
          <Stack direction="row">
            <Input label="Coupon" value={s.code} onChange={(code) => a.typeCode({ code })} onSubmit={() => a.applyCode()} />
            <Press label="Apply" onPress={() => a.applyCode()} />
          </Stack>
          {data.coupon.error !== null && <Text role="alert" color="danger">{data.coupon.error}</Text>}
          {s.discount && <Text color="success">{`${s.discount.code}: -${money(saved)}`}</Text>}
          {/* +7 } */}
          <Choice label="Delivery" value={s.delivery} options={deliveries} onChange={(delivery) => a.deliver({ delivery })} />{/* +8 */}
          <Text>{`Total: ${money(total)}`}</Text>
          <Press label="Check out" color="accent" disabled={items === 0 || data.checkout.running} onPress={() => a.checkOut()} />{/* +9 */}
        </Surface>
        {data.checkout.error !== null && <Text role="alert" color="danger">{data.checkout.error}</Text>}{/* +9 */}
        {data.checkout.result && <Text role="status" color="success">{`Order ${data.checkout.result.order} placed`}</Text>}{/* +9 */}
        {/* +3 } */}
        {/* +10 { */}
        {data.orders.last && data.orders.last.length > 0 && (
          <Surface label="Orders">
            {data.orders.last.map((o) => (
              <Stack key={String(o.number)} direction="row" spread>
                <Text>{`Order ${o.number}`}</Text>
                <Text color="muted">{`${o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}, ${money(o.total)}`}</Text>
              </Stack>
            ))}
          </Surface>
        )}
        {/* +10 } */}
      </Stack>
    );
  },
});
