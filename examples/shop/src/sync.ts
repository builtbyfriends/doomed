import { choice, collection, defineSync, flag, list, number, optional, record, text } from "doomed";
import { deliveries, deliveryFee } from "./delivery";

export const OrderLine = record({ id: text(), name: text(), quantity: number(), price: number() });

export const Product = collection(
  "products",
  {
    name: text(),
    category: text(),
    price: number(),
    stock: number(),
    favorite: flag(),
  },
  { indexes: { byCategory: ["category"] } },
);

export const CartItem = collection("cartItems", {
  productId: text(),
  quantity: number(),
});

export const Order = collection("orders", {
  number: number(),
  items: list(OrderLine),
  coupon: optional(text()),
  delivery: choice(deliveries),
  total: number(),
  status: choice(["placed", "cancelled"]),
  createdAt: number(),
});

export const Coupon = collection("coupons", {
  percent: number(),
  seconds: optional(number()),
});

export const shopSync = defineSync({
  collections: { products: Product, cartItems: CartItem, orders: Order, coupons: Coupon },
  presence: {
    cursors: true,
    state: {
      name: text("Shopper"),
      color: choice(["accent", "info", "warning", "success", "danger"]),
    },
  },
  mutators: {
    setFavorite: {
      input: { id: text(), favorite: flag() },
      coalesceKey: ({ id }) => id,
      run: (tx, { id, favorite }) => {
        tx.products.patch(id, { favorite });
      },
    },
    setCartQuantity: {
      input: { productId: text(), quantity: number() },
      coalesceKey: ({ productId }) => productId,
      run: (tx, { productId, quantity }) => {
        if (quantity <= 0) tx.cartItems.delete(productId);
        else tx.cartItems.put({ id: productId, productId, quantity });
      },
    },
    checkout: {
      input: { orderId: text(), coupon: optional(text()), delivery: choice(deliveries) },
      run: (tx, { orderId, coupon, delivery }, { now }) => {
        const cart = tx.cartItems.all();
        if (cart.length === 0) throw new Error("The cart is empty");
        const lines: { id: string; name: string; quantity: number; price: number }[] = [];
        for (const item of cart) {
          const p = tx.products.get(item.productId);
          if (!p || p.stock < item.quantity) throw new Error(`Only ${p?.stock ?? 0} left of ${p?.name ?? item.productId}`);
          tx.products.patch(p.id, { stock: p.stock - item.quantity });
          lines.push({ id: p.id, name: p.name, quantity: item.quantity, price: p.price });
        }
        const subtotal = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
        const percent = coupon ? (tx.coupons.get(coupon.toUpperCase())?.percent ?? 0) : 0;
        const paid = subtotal - Math.round((subtotal * percent) / 100);
        const total = paid + deliveryFee(delivery, paid);
        const orderNum = 1001 + tx.orders.count();
        tx.orders.put({ id: orderId, number: orderNum, items: lines, coupon, delivery, total, status: "placed", createdAt: now });
        for (const item of cart) tx.cartItems.delete(item.id);
      },
    },
    cancelOrder: {
      input: { orderId: text() },
      run: (tx, { orderId }) => {
        const order = tx.orders.get(orderId);
        if (!order || order.status === "cancelled") throw new Error("That order can't be cancelled");
        tx.orders.patch(orderId, { status: "cancelled" });
        for (const line of order.items) {
          const p = tx.products.get(line.id);
          if (p) tx.products.patch(p.id, { stock: p.stock + line.quantity });
        }
      },
    },
  },
});
