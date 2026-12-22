import { Choice, choice, feature, flag, Input, list, number, optional, Press, record, Stack, Surface, Text, text } from "doomed";
import { cartChanged, copy, Item, orderOf, Product, Removed, sameItems, startSaving } from "./cart";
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
    /** When the cart last changed, if that change still has to be looked at for saving. */
    changedAt: optional(number()),
    saving: flag(),
    saveFailed: flag(),
    /** The coupon of the order being placed. */
    orderCoupon: optional(text()),
    delivery: choice(deliveries),
    placing: flag(),
    placed: optional(number()),
    orderError: text(),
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
    // One at a time. An order waits for it, so that it can't arrive after the order and bring the cart back.
    saveCart: {
      input: { items: list(Item) },
      request: ({ items }) => ({ post: "/cart", body: { items } }),
      done: (s, { input }, { writes }) => {
        s.saving = false;
        s.onServer = copy(input.items);
        if (s.placing) writes.checkout(orderOf(s));
      },
      failed: (s, _, { writes }) => {
        s.saving = false;
        s.saveFailed = true;
        s.onServer = null;
        if (s.placing) writes.checkout(orderOf(s));
      },
    },
    checkout: {
      input: { items: list(record({ id: text(), quantity: number() })), coupon: optional(text()), delivery: choice(deliveries) },
      result: record({ order: number() }),
      request: ({ items, coupon, delivery }) => ({ post: "/checkout", body: coupon ? { items, coupon, delivery } : { items, delivery } }),
      done: (s, { result }, { uses }) => {
        uses.Orders.refresh("orders");
        uses.Coupons.actions.clear();
        s.placing = false;
        s.placed = result.order;
        s.cart = [];
        s.onServer = [];
        s.changedAt = null;
        s.saveFailed = false;
        s.removed = null;
        s.someNotAdded = false;
      },
      failed: (s, { error }) => { s.placing = false; s.orderError = error; },
      refresh: ["products"],
    },
  },

  actions: {
    filter: { input: { category: text() }, run: (s, { category }) => { s.category = category as typeof s.category; } },
    search: { input: { query: text() }, run: (s, { query }) => { s.query = query; } },
    add: {
      input: { id: text() },
      run: (s, { id }, { data, now }) => {
        if (!s.loaded || s.placing) return;
        const p = data.products.last?.find((p) => p.id === id);
        if (!p) return;
        const line = s.cart.find((l) => l.id === id);
        if ((line?.quantity ?? 0) >= p.stock) return;
        if (line) line.quantity++;
        else s.cart.push({ id, quantity: 1 });
        if (s.removed?.id === id) s.removed = null;
        cartChanged(s, now);
      },
    },
    less: {
      input: { id: text() },
      run: (s, { id }, { now }) => {
        const line = s.cart.find((l) => l.id === id);
        if (s.placing || !line) return;
        if (line.quantity > 1) line.quantity--;
        else {
          s.removed = { id, index: s.cart.indexOf(line), at: now };
          s.cart = s.cart.filter((l) => l.id !== id);
        }
        cartChanged(s, now);
      },
    },
    undo: {
      run: (s, _, { data, now }) => {
        const removed = s.removed;
        const stock = data.products.last?.find((p) => p.id === removed?.id)?.stock ?? 0;
        if (s.placing || !removed || stock < 1) return;
        s.cart.splice(removed.index, 0, { id: removed.id, quantity: 1 });
        s.removed = null;
        cartChanged(s, now);
      },
    },
    /** Adds an earlier order's items on top of the cart, as far as the stock goes. */
    orderAgain: {
      input: { items: list(Item) },
      run: (s, { items }, { data, now }) => {
        const products = data.products.last;
        if (!s.loaded || s.placing || !products) return;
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
          cartChanged(s, now);
        }
        // Last, because cartChanged clears it.
        s.someNotAdded = notAdded > 0;
      },
    },
    /** Saves the cart without waiting, if no save or order is under way. */
    saveNow: {
      run: (s, _, { writes }) => {
        if (!s.loaded || s.saving || s.placing) return;
        startSaving(s);
        writes.saveCart({ items: copy(s.cart) });
      },
    },
    chooseDelivery: { input: { delivery: text() }, run: (s, { delivery }) => { if (!s.placing) s.delivery = delivery as typeof s.delivery; } },
    checkOut: {
      run: (s, _, { writes, now, uses }) => {
        if (s.placing || s.cart.length === 0) return;
        s.placing = true;
        s.placed = null;
        s.orderError = "";
        s.orderCoupon = codeAt(uses.Coupons.state, now);
        // Otherwise saveCart sends the order when it finishes.
        if (!s.saving) writes.checkout(orderOf(s));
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
    // Ticks often and compares times, so that each change starts the wait again.
    autosave: {
      every: (s) => (s.changedAt !== null && !s.saving && !s.placing ? 100 : null),
      run: (s, { now, writes }) => {
        if (s.changedAt === null || now - s.changedAt < SAVE_DELAY) return;
        startSaving(s);
        // Changed and changed back: there's nothing to save.
        if (s.onServer && sameItems(s.cart, s.onServer)) s.saving = false;
        if (!s.saving) return;
        writes.saveCart({ items: copy(s.cart) });
      },
    },
  },

  checks: {
    "Undo is only offered for a product that isn't in the cart": (s) => !s.cart.some((l) => l.id === s.removed?.id),
    // It can have more than the stock, when the stock has dropped since.
    "The cart never has an empty line": (s) => s.cart.every((l) => l.quantity >= 1),
    "The cart is empty until the saved cart has loaded": (s) => s.loaded || s.cart.length === 0,
    "A changed cart is saved, waiting to be saved, or has an alert": (s) =>
      !s.loaded || s.saving || s.placing || s.saveFailed || s.changedAt !== null || (s.onServer !== null && sameItems(s.cart, s.onServer)),
    "Each product has at most one cart line": (s) => new Set(s.cart.map((l) => l.id)).size === s.cart.length,
    "A placed order is in the order history": (s, _data, { Orders: { data } }) =>
      s.placed === null || data.orders.status !== "ready" || data.orders.refreshing || data.orders.value.some((o) => o.number === s.placed),
  },

  view: (s, a, { products, savedCart }, { Coupons: { state: coupons }, Favorites: favorites }) => {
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
        <Text size="lg" role="heading">Shop</Text>
        <Text role="status">{`Cart: ${items} ${items === 1 ? "item" : "items"}`}</Text>
        <Choice label="Category" value={s.category} options={categories} onChange={(category) => a.filter({ category })} />
        <Input label="Search" value={s.query} onChange={(query) => a.search({ query })} />
        <Favorites />
        {!products.last && products.status === "loading" && <Text color="muted">Loading</Text>}
        {!products.last && products.status === "failed" && (
          <Problem text={products.error} correction="Try again" onPress={() => a.reloadProducts()} />
        )}
        {products.last && (
          <Stack label="Products">
            {shown.length === 0 && <Text color="muted">No products</Text>}
            {shown.map((p) => {
              const favorite = isFavorite(favorites.state, p);
              return (
                <ProductRow
                  key={p.id}
                  product={p}
                  favorite={favorite}
                  canAdd={s.loaded && !s.placing && (s.cart.find((l) => l.id === p.id)?.quantity ?? 0) < p.stock}
                  onAdd={() => a.add({ id: p.id })}
                  onFavorite={() => favorites.actions.set({ id: p.id, favorite: !favorite })}
                />
              );
            })}
          </Stack>
        )}
        <Surface label="Cart">
          {savedCart.status === "failed" && !s.loaded && (
            <Problem text={savedCart.error} correction="Load cart again" onPress={() => a.reloadCart()} />
          )}
          {s.saveFailed && <Problem text="Couldn't save the cart" correction="Save again" disabled={s.placing} onPress={() => a.saveNow()} />}
          {lines.map((l) => (
            <CartLine key={l.id} line={l} locked={s.placing} onLess={() => a.less({ id: l.id })} onMore={() => a.add({ id: l.id })} />
          ))}
          {s.someNotAdded && <Text role="alert" color="danger">Some items weren't added</Text>}
          {removed && (
            <Stack direction="row">
              <Text role="status">{`${removed.name} removed`}</Text>
              <Press label="Undo" disabled={s.placing || removed.stock < 1} onPress={() => a.undo()} />
            </Stack>
          )}
          <Coupons />
          {coupons.discount && <Text>{`Discount: -${money(discount)}`}</Text>}
          <Choice label="Delivery" value={s.delivery} options={[...deliveries]} disabled={s.placing} onChange={(delivery) => a.chooseDelivery({ delivery })} />
          <Text>{`Delivery: ${money(delivery)}`}</Text>
          <Text>{`Total: ${money(subtotal - discount + delivery)}`}</Text>
          <Press label="Check out" disabled={s.placing || lines.length === 0} onPress={() => a.checkOut()} />
        </Surface>
        {s.placed !== null && <Text role="status" color="success">{`Order ${s.placed} placed`}</Text>}
        {s.orderError && <Text role="alert" color="danger">{s.orderError}</Text>}
      </Stack>
    );
  },
});
