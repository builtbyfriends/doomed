import { Choice, choice, feature, flag, Input, list, number, optional, Press, record, Stack, Surface, Text, text } from "doomed";
import { cartChanged, copy, Item, Product, Removed, sameItems } from "./cart";
import { codeAt, Coupons } from "./coupons";
import { deliveries, deliveryFee } from "./delivery";
import { Favorites, isFavorite } from "./favorites";
import { CartLine, Problem, ProductRow } from "./rows";
import { money } from "./money";
import { Orders } from "./orders";

const categories = ["all", "kitchen", "desk", "garden"] as const;

/** The products load again this often, for new prices and stock. */
const RELOAD_TIME = 30_000;

/** A changed cart is saved this long after the last change. */
const SAVE_DELAY = 1000;

/** How long Undo is offered after a line is removed. */
const UNDO_TIME = 5000;

export const Shop = feature("shop", {
  uses: { Coupons, Favorites, Orders },

  state: {
    category: choice(categories),
    query: text(),
    cart: list(Item),
    /** The saved cart has arrived. Until then the cart can't change. */
    loaded: flag(),
    /** The cart the server has. Null after a failed save, when that isn't certain. */
    onServer: optional(list(Item)),
    delivery: choice(deliveries),
    removed: optional(Removed),
    someNotAdded: flag(),
  },

  reads: {
    // All products: the view filters by category, so the cart's stock stays known.
    // Use `last`: it stays while they load again, and if that fails.
    products: {
      value: list(Product),
      request: () => ({ get: "/products" }),
    },
    // Only the first reply counts: from then on the cart here is the newest.
    savedCart: {
      value: record({ items: list(Item) }),
      request: () => ({ get: "/cart" }),
      changed: (s, { items }) => {
        if (s.loaded) return;
        s.loaded = true;
        s.cart = copy(items);
        s.onServer = copy(items);
      },
    },
  },

  writes: {
    // In one queue, so that a save can't arrive after the order and bring the cart back.
    saveCart: {
      queue: "cart",
      wait: SAVE_DELAY,
      input: { items: list(Item) },
      request: ({ items }) => ({ post: "/cart", body: { items } }),
      done: (s, { input }) => { s.onServer = copy(input.items); },
      failed: (s) => { s.onServer = null; },
    },
    checkout: {
      queue: "cart",
      input: { items: list(Item), coupon: optional(text()), delivery: choice(deliveries) },
      result: record({ order: number() }),
      request: ({ items, coupon, delivery }) => ({ post: "/checkout", body: coupon ? { items, coupon, delivery } : { items, delivery } }),
      done: (s, _, { uses, ignore }) => {
        ignore("saveCart");
        uses.Orders.refresh("orders");
        uses.Coupons.actions.clear();
        s.cart = [];
        s.onServer = [];
        s.removed = null;
        s.someNotAdded = false;
      },
      refresh: ["products"],
    },
  },

  actions: {
    filter: { input: { category: text() }, run: (s, { category }) => { s.category = category as typeof s.category; } },
    search: { input: { query: text() }, run: (s, { query }) => { s.query = query; } },
    add: {
      input: { id: text() },
      run: (s, { id }, c) => {
        if (!s.loaded || c.data.checkout.running) return;
        const p = c.data.products.last?.find((p) => p.id === id);
        if (!p) return;
        const line = s.cart.find((l) => l.id === id);
        if ((line?.quantity ?? 0) >= p.stock) return;
        if (line) line.quantity++;
        else s.cart.push({ id, quantity: 1 });
        if (s.removed?.id === id) s.removed = null;
        cartChanged(s, c);
      },
    },
    less: {
      input: { id: text() },
      run: (s, { id }, c) => {
        const line = s.cart.find((l) => l.id === id);
        if (c.data.checkout.running || !line) return;
        if (line.quantity > 1) line.quantity--;
        else {
          s.removed = { id, index: s.cart.indexOf(line), at: c.now };
          s.cart = s.cart.filter((l) => l.id !== id);
        }
        cartChanged(s, c);
      },
    },
    undo: {
      run: (s, _, c) => {
        const removed = s.removed;
        const stock = c.data.products.last?.find((p) => p.id === removed?.id)?.stock ?? 0;
        if (c.data.checkout.running || !removed || stock < 1) return;
        s.cart.splice(removed.index, 0, { id: removed.id, quantity: 1 });
        s.removed = null;
        cartChanged(s, c);
      },
    },
    /** Adds an earlier order's items on top of the cart, as far as the stock goes. */
    orderAgain: {
      input: { items: list(Item) },
      run: (s, { items }, c) => {
        const products = c.data.products.last;
        if (!s.loaded || c.data.checkout.running || !products) return;
        let notAdded = 0;
        for (const { id, quantity } of items) {
          const stock = products.find((p) => p.id === id)?.stock ?? 0;
          const line = s.cart.find((l) => l.id === id);
          const added = Math.max(0, Math.min(quantity, stock - (line?.quantity ?? 0)));
          notAdded += quantity - added;
          if (added === 0) continue;
          if (line) line.quantity += added;
          else s.cart.push({ id, quantity: added });
          if (s.removed?.id === id) s.removed = null;
          cartChanged(s, c);
        }
        // Last, because cartChanged clears it.
        s.someNotAdded = notAdded > 0;
      },
    },
    saveNow: { run: (s, _, { data, writes }) => { if (s.loaded && !data.checkout.running) writes.saveCart({ items: copy(s.cart) }, { wait: 0 }); } },
    chooseDelivery: { input: { delivery: text() }, run: (s, { delivery }, { data }) => { if (!data.checkout.running) s.delivery = delivery as typeof s.delivery; } },
    checkOut: {
      run: (s, _, { data, writes, now, uses }) => {
        if (data.checkout.running || s.cart.length === 0) return;
        writes.checkout({ items: copy(s.cart), coupon: codeAt(uses.Coupons.state, now), delivery: s.delivery });
      },
    },
    reloadProducts: { run: (_s, _, { refresh }) => refresh("products") },
    reloadCart: { run: (_s, _, { refresh }) => refresh("savedCart") },
  },

  timers: {
    // Not while they're already loading, nor before the first load: that one has Try again.
    freshProducts: {
      every: () => RELOAD_TIME,
      run: (_s, { data, refresh }) => {
        if (data.products.last && !data.products.refreshing && data.products.status !== "loading") refresh("products");
      },
    },
    forgetRemoved: {
      every: (s) => (s.removed ? 100 : null),
      run: (s, { now }) => {
        if (s.removed && now - s.removed.at >= UNDO_TIME) s.removed = null;
      },
    },
  },

  checks: {
    "Undo is only offered for a product that isn't in the cart": (s) => !s.cart.some((l) => l.id === s.removed?.id),
    // It can have more than the stock, when the stock has dropped since.
    "The cart never has an empty line": (s) => s.cart.every((l) => l.quantity >= 1),
    "The cart is empty until the saved cart has loaded": (s) => s.loaded || s.cart.length === 0,
    "A changed cart is saved, waiting to be saved, or has an alert": (s, { saveCart }) =>
      !s.loaded || saveCart.running || saveCart.error !== null || (s.onServer !== null && sameItems(s.cart, s.onServer)),
    "Each product has at most one cart line": (s) => new Set(s.cart.map((l) => l.id)).size === s.cart.length,
    "A placed order is in the order history": (_s, { checkout: { result } }, { Orders: { data } }) =>
      result === null || data.orders.status !== "ready" || data.orders.refreshing || data.orders.value.some((o) => o.number === result.order),
  },

  view: (s, a, { products, savedCart, saveCart, checkout }, { Coupons: { state: coupons }, Favorites: favorites }) => {
    const lines = s.cart.flatMap((l) => {
      const p = products.last?.find((p) => p.id === l.id);
      return p ? [{ ...p, quantity: l.quantity }] : [];
    });
    const removed = products.last?.find((p) => p.id === s.removed?.id);
    const subtotal = lines.reduce((n, l) => n + l.price * l.quantity, 0);
    const discount = coupons.discount ? Math.round((subtotal * coupons.discount.percent) / 100) : 0;
    const delivery = lines.length ? deliveryFee(s.delivery, subtotal - discount) : 0;
    const items = s.cart.reduce((n, l) => n + l.quantity, 0);
    const query = s.query.toLowerCase();
    const shown = products.last
      ? products.last.filter((p) => (s.category === "all" || p.category === s.category) && p.name.toLowerCase().includes(query) && (!favorites.state.only || isFavorite(favorites.state, p)))
      : [];
    return (
      <Stack gap="md">
        <Stack direction="row" spread>
          <Text size="lg" role="heading">Shop</Text>
          <Text role="status" color="muted">{`Cart: ${items} ${items === 1 ? "item" : "items"}`}</Text>
        </Stack>
        <Stack direction="row">
          <Input label="Search" value={s.query} onChange={(query) => a.search({ query })} />
          <Choice label="Category" value={s.category} options={categories} onChange={(category) => a.filter({ category })} />
          <Favorites />
        </Stack>
        {!products.last && products.status === "loading" && <Text color="muted">Loading</Text>}
        {!products.last && products.status === "failed" && (
          <Problem text={products.error} correction="Try again" onPress={() => a.reloadProducts()} />
        )}
        {products.last && (
          <Surface>
            <Stack label="Products" divided>
              {shown.length === 0 && <Text color="muted">No products</Text>}
              {shown.map((p) => {
                const favorite = isFavorite(favorites.state, p);
                return (
                  <ProductRow
                    key={p.id}
                    product={p}
                    favorite={favorite}
                    canAdd={s.loaded && !checkout.running && (s.cart.find((l) => l.id === p.id)?.quantity ?? 0) < p.stock}
                    onAdd={() => a.add({ id: p.id })}
                    onFavorite={() => favorites.actions.set({ id: p.id, favorite: !favorite })}
                  />
                );
              })}
            </Stack>
          </Surface>
        )}
        <Surface label="Cart">
          {savedCart.status === "failed" && !s.loaded && (
            <Problem text={savedCart.error} correction="Load cart again" onPress={() => a.reloadCart()} />
          )}
          {saveCart.error !== null && <Problem text="Couldn't save the cart" correction="Save again" disabled={checkout.running} onPress={() => a.saveNow()} />}
          {lines.map((l) => (
            <CartLine key={l.id} line={l} locked={checkout.running} onLess={() => a.less({ id: l.id })} onMore={() => a.add({ id: l.id })} />
          ))}
          {s.someNotAdded && <Text role="alert" color="danger">Some items weren't added</Text>}
          {removed && (
            <Stack direction="row">
              <Text role="status">{`${removed.name} removed`}</Text>
              <Press label="Undo" disabled={checkout.running || removed.stock < 1} onPress={() => a.undo()} />
            </Stack>
          )}
          <Coupons />
          {coupons.discount && <Text>{`Discount: -${money(discount)}`}</Text>}
          <Choice label="Delivery" value={s.delivery} options={[...deliveries]} disabled={checkout.running} onChange={(delivery) => a.chooseDelivery({ delivery })} />
          <Text>{`Delivery: ${money(delivery)}`}</Text>
          <Text>{`Total: ${money(subtotal - discount + delivery)}`}</Text>
          <Press label="Check out" color="accent" disabled={checkout.running || lines.length === 0} onPress={() => a.checkOut()} />
        </Surface>
        {checkout.result && <Text role="status" color="success">{`Order ${checkout.result.order} placed`}</Text>}
        {checkout.error !== null && <Text role="alert" color="danger">{checkout.error}</Text>}
      </Stack>
    );
  },
});
