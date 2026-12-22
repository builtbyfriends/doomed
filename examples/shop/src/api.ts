const seed: [string, string, number, number][] = [
  ["Mug", "kitchen", 1250, 2], ["Pan", "kitchen", 3999, 5], ["Lamp", "desk", 2875, 4], ["Pen", "desk", 333, 20], ["Rake", "garden", 1899, 0], ["Pot", "garden", 720, 6],
];
type Item = { id: string; quantity: number };
/** The shop server. Prices are in cents. Errors have the body { error: string }. */
export function createServer() {
  const s = {
    data: {
      products: seed.map(([name, category, price, stock], i) => ({ id: `p${i + 1}`, name, category, price, stock, favorite: false })),
      orders: [] as any[],
      cart: [] as Item[],
    },
    handle(method: string, path: string, query: Record<string, string>, body: any): { status: number; body: any } {
      const { products, orders } = s.data;
      const error = (status: number, error: string) => ({ status, body: { error } });
      // GET /products?category=kitchen: without a category, all products
      if (method === "GET" && path === "/products") return { status: 200, body: products.filter((p) => !query.category || p.category === query.category) };
      // POST /products/p1/favorite { favorite: boolean }: the product
      const favorite = path.match(/^\/products\/(\w+)\/favorite$/);
      if (method === "POST" && favorite) {
        const p = products.find((p) => p.id === favorite[1]);
        if (!p) return error(404, "No such product");
        p.favorite = !!body.favorite;
        return { status: 200, body: p };
      }
      // POST /coupon { code }: { code, percent, seconds? }. With seconds, the code only works for that long
      if (method === "POST" && path === "/coupon") {
        const code = String(body.code).toUpperCase();
        const percent = ({ SAVE10: 10, HALF: 50, FLASH: 20 } as Record<string, number>)[code];
        return percent ? { status: 200, body: { code, percent, ...(code === "FLASH" ? { seconds: 60 } : {}) } } : error(400, "That code isn't valid");
      }
      // GET /cart: { items: [{ id, quantity }] }. POST /cart { items } saves it
      if (path === "/cart") {
        if (method === "POST") s.data.cart = body.items;
        return { status: 200, body: { items: s.data.cart } };
      }
      // POST /checkout { items: [{ id, quantity }], coupon?: code, delivery?: "pickup" | "standard" | "express" }: { order: number }. It also empties the saved cart
      if (method === "POST" && path === "/checkout") {
        if (!body.items?.length) return error(400, "The cart is empty");
        for (const i of body.items) { const p = products.find((p) => p.id === i.id); if (!p || p.stock < i.quantity) return error(409, `Only ${p?.stock ?? 0} left of ${p?.name ?? i.id}`); }
        const items = body.items.map((i: Item) => { const p = products.find((p) => p.id === i.id)!; p.stock -= i.quantity; return { id: p.id, name: p.name, quantity: i.quantity, price: p.price }; });
        const subtotal = items.reduce((n: number, i: any) => n + i.price * i.quantity, 0);
        const percent = ({ SAVE10: 10, HALF: 50, FLASH: 20 } as Record<string, number>)[body.coupon] ?? 0;
        const paid = subtotal - Math.round((subtotal * percent) / 100);
        const delivery = body.delivery ?? "pickup";
        const total = paid + (delivery === "express" ? 1200 : delivery === "standard" && paid < 5000 ? 500 : 0);
        orders.push({ number: 1001 + orders.length, items, coupon: body.coupon, delivery, total, status: "placed" });
        s.data.cart = [];
        return { status: 200, body: { order: 1000 + orders.length } };
      }
      // GET /orders: [{ number, items: [{ id, name, quantity, price }], total, status: "placed" | "cancelled" }], oldest first
      if (method === "GET" && path === "/orders") return { status: 200, body: orders.map(({ number, items, total, status }) => ({ number, items, total, status })) };
      // POST /orders/1001/cancel: the order. Its items go back into the stock
      const cancel = path.match(/^\/orders\/(\d+)\/cancel$/);
      if (method === "POST" && cancel) {
        const o = orders.find((o) => o.number === Number(cancel[1]));
        if (!o || o.status === "cancelled") return error(409, "That order can't be cancelled");
        o.status = "cancelled";
        for (const i of o.items) products.find((p) => p.id === i.id)!.stock += i.quantity;
        return { status: 200, body: { number: o.number, items: o.items, total: o.total, status: o.status } };
      }
      return error(404, "Not found");
    },
  };
  return s;
}
