import { Choice, choice, feature, flag, Input, list, number, optional, Press, record, Stack, Surface, Text, text } from "doomed";
import { codeAt, Coupons } from "./coupons";
import { deliveries, deliveryFee } from "./delivery";
import { Favorites } from "./favorites";
import { money } from "./money";
import { CartLine, ProductRow } from "./rows";
import { shopSync } from "./sync";

const categories = ["all", "kitchen", "desk", "garden"] as const;
const Item = record({ id: text(), quantity: number() });
const Removed = record({ id: text(), at: number() });
const UNDO_TIME = 5000;

export const Shop = feature("shop", {
  sync: shopSync,
  uses: { Coupons, Favorites },

  state: {
    category: choice(categories),
    query: text(),
    delivery: choice(deliveries),
    removed: optional(Removed),
    someNotAdded: flag(),
    lastOrderNumber: optional(number()),
    checkoutError: text(),
  },

  actions: {
    filter: { input: { category: text() }, run: (s, { category }) => { s.category = category as typeof s.category; } },
    search: { input: { query: text() }, run: (s, { query }) => { s.query = query; } },
    add: {
      input: { id: text() },
      run: (s, { id }, { db, mutate }) => {
        const p = db.products.get(id);
        if (!p) return;
        const current = db.cartItems.get(id)?.quantity ?? 0;
        if (current >= p.stock) return;
        mutate.setCartQuantity({ productId: id, quantity: current + 1 });
        if (s.removed?.id === id) s.removed = null;
        s.someNotAdded = false;
        s.checkoutError = "";
      },
    },
    less: {
      input: { id: text() },
      run: (s, { id }, { db, mutate, now }) => {
        const current = db.cartItems.get(id)?.quantity ?? 0;
        if (current <= 0) return;
        if (current === 1) s.removed = { id, at: now };
        mutate.setCartQuantity({ productId: id, quantity: current - 1 });
        s.someNotAdded = false;
      },
    },
    undo: {
      run: (s, _, { db, mutate }) => {
        const removed = s.removed;
        const stock = removed ? (db.products.get(removed.id)?.stock ?? 0) : 0;
        if (!removed || db.cartItems.has(removed.id) || stock < 1) {
          s.removed = null;
          return;
        }
        mutate.setCartQuantity({ productId: removed.id, quantity: 1 });
        s.removed = null;
      },
    },
    orderAgain: {
      input: { items: list(Item) },
      run: (s, { items }, { db, mutate }) => {
        let notAdded = 0;
        for (const { id, quantity } of items) {
          const stock = db.products.get(id)?.stock ?? 0;
          const current = db.cartItems.get(id)?.quantity ?? 0;
          const added = Math.max(0, Math.min(quantity, stock - current));
          notAdded += quantity - added;
          if (added === 0) continue;
          mutate.setCartQuantity({ productId: id, quantity: current + added });
          if (s.removed?.id === id) s.removed = null;
        }
        s.someNotAdded = notAdded > 0;
      },
    },
    chooseDelivery: { input: { delivery: text() }, run: (s, { delivery }) => { s.delivery = delivery as typeof s.delivery; } },
    checkOut: {
      run: (s, _, { db, uid, now, uses, mutate }) => {
        if (db.cartItems.count() === 0) return;
        for (const item of db.cartItems.all()) {
          const p = db.products.get(item.productId);
          if (!p || p.stock < item.quantity) {
            s.checkoutError = `Only ${p?.stock ?? 0} left of ${p?.name ?? item.productId}`;
            return;
          }
        }
        const nextNum = 1001 + db.orders.count();
        mutate.checkout({ orderId: uid(), coupon: codeAt(uses.Coupons.state, now), delivery: s.delivery });
        uses.Coupons.actions.clear();
        s.removed = null;
        s.someNotAdded = false;
        s.checkoutError = "";
        s.lastOrderNumber = nextNum;
      },
    },
  },

  onRejected: (s, rejection) => {
    if (rejection.name === "checkout") {
      s.checkoutError = rejection.error;
      s.lastOrderNumber = null;
    }
  },

  timers: {
    forgetRemoved: {
      every: (s) => (s.removed ? 100 : null),
      run: (s, { now, db }) => {
        if (s.removed && (now - s.removed.at >= UNDO_TIME || db.cartItems.has(s.removed.id))) s.removed = null;
      },
    },
  },

  checks: {
    "The cart never has an empty line": (_s, db) => db.cartItems.all().every((l) => l.quantity >= 1),
    "Each product has at most one cart line": (_s, db) => new Set(db.cartItems.all().map((l) => l.productId)).size === db.cartItems.count(),
  },

  view: (s, a, db, { Coupons: { state: coupons }, Favorites: favorites }) => {
    const products = db.products.all();
    const cart = db.cartItems.all();
    const lines = cart.flatMap((l) => {
      const p = db.products.get(l.productId);
      return p ? [{ ...p, quantity: l.quantity }] : [];
    });
    const removed = s.removed && !db.cartItems.has(s.removed.id) ? db.products.get(s.removed.id) : undefined;
    const subtotal = lines.reduce((n, l) => n + l.price * l.quantity, 0);
    const discount = coupons.discount ? Math.round((subtotal * coupons.discount.percent) / 100) : 0;
    const delivery = lines.length ? deliveryFee(s.delivery, subtotal - discount) : 0;
    const items = cart.reduce((n, l) => n + l.quantity, 0);
    const query = s.query.toLowerCase();
    const shown = products.filter(
      (p) => (s.category === "all" || p.category === s.category) && p.name.toLowerCase().includes(query) && (!favorites.state.only || p.favorite),
    );
    return (
      <Stack gap="md">
        <Stack direction="row" spread>
          <Text size="lg" role="heading">Shop</Text>
          <Text role="status" color="muted">{`Cart: ${items} ${items === 1 ? "item" : "items"}${db.sync.status === "offline" ? " · Offline" : ""}`}</Text>
        </Stack>
        <Stack direction="row">
          <Input label="Search" value={s.query} onChange={(query) => a.search({ query })} />
          <Choice label="Category" value={s.category} options={categories} onChange={(category) => a.filter({ category })} />
          <Favorites />
        </Stack>
        {!db.sync.bootstrapped && products.length === 0 && <Text color="muted">Loading</Text>}
        {products.length > 0 && (
          <Surface>
            <Stack label="Products" divided>
              {shown.length === 0 && <Text color="muted">No products</Text>}
              {shown.map((p) => (
                <ProductRow
                  key={p.id}
                  product={p}
                  favorite={p.favorite}
                  canAdd={(db.cartItems.get(p.id)?.quantity ?? 0) < p.stock}
                  onAdd={() => a.add({ id: p.id })}
                  onFavorite={() => favorites.actions.set({ id: p.id, favorite: !p.favorite })}
                />
              ))}
            </Stack>
          </Surface>
        )}
        <Surface label="Cart">
          {lines.map((l) => (
            <CartLine key={l.id} line={l} locked={false} onLess={() => a.less({ id: l.id })} onMore={() => a.add({ id: l.id })} />
          ))}
          {s.someNotAdded && <Text role="alert" color="danger">Some items weren't added</Text>}
          {removed && (
            <Stack direction="row">
              <Text role="status">{`${removed.name} removed`}</Text>
              <Press label="Undo" disabled={removed.stock < 1} onPress={() => a.undo()} />
            </Stack>
          )}
          <Coupons />
          {coupons.discount && <Text>{`Discount: -${money(discount)}`}</Text>}
          <Choice label="Delivery" value={s.delivery} options={[...deliveries]} onChange={(delivery) => a.chooseDelivery({ delivery })} />
          <Text>{`Delivery: ${money(delivery)}`}</Text>
          <Text>{`Total: ${money(subtotal - discount + delivery)}`}</Text>
          <Press label="Check out" color="accent" disabled={lines.length === 0} onPress={() => a.checkOut()} />
        </Surface>
        {s.lastOrderNumber !== null && <Text role="status" color="success">{`Order ${s.lastOrderNumber} placed`}</Text>}
        {s.checkoutError && <Text role="alert" color="danger">{s.checkoutError}</Text>}
      </Stack>
    );
  },
});
