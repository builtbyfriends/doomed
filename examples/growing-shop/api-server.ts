import { createServer } from "./src/api";

/** The shop's own sync server, which knows more than the first versions use. */
export function startApi(port: number) {
  const shop = createServer();
  return Bun.serve({
    port,
    hostname: "localhost",
    fetch: (request, server) => shop.fetch(request, server),
    websocket: shop.websocket,
  });
}
