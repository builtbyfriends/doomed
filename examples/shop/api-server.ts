// Runs the shop's test server, so that the open app has something to talk to.
import { createServer } from "./src/api";

const shop = createServer();

const { url } = Bun.serve({
  port: 4100,
  hostname: "localhost",
  async fetch(request) {
    const { pathname, searchParams } = new URL(request.url);
    const body = request.method === "POST" ? await request.json() : {};
    const reply = shop.handle(request.method, pathname, Object.fromEntries(searchParams), body);
    console.log(request.method, pathname, reply.status);
    return Response.json(reply.body, { status: reply.status });
  },
});
console.log(`The shop's server is at ${url}`);
