import { createServer } from "./src/api";

/** The shop's own server, which knows more than the first versions use. */
export function startApi(port: number) {
  const shop = createServer();
  return Bun.serve({
    port,
    hostname: "localhost",
    async fetch(request) {
      const { pathname, searchParams } = new URL(request.url);
      const body = request.method === "POST" ? await request.json() : {};
      const reply = shop.handle(request.method, pathname, Object.fromEntries(searchParams), body);
      return Response.json(reply.body, { status: reply.status });
    },
  });
}
