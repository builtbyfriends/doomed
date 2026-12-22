// Keeps every update, and sends each app the ones that it doesn't have yet.
import type { KeyObject } from "node:crypto";
import { mkdir, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { verifyRelease, type Release, type SignedRelease } from "./release";

const HEARTBEAT_MS = 15_000;

export interface UpdateServerOptions {
  app: string;
  /** The server can check releases but not make them, so breaking into it isn't enough to send one. */
  publicKey: KeyObject;
  /** The folder that keeps the releases when the server restarts. */
  directory: string;
  port: number;
  hostname?: string;
}

interface Connection {
  stream: ReadableStreamDefaultController<Uint8Array>;
  target: string;
  /** What the app has once it has read everything that was sent. */
  version: number;
}

const encoder = new TextEncoder();
const event = (name: string, data: unknown) => encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
const heartbeat = encoder.encode(": still here\n\n");

/** Each version is followed by at most one other, which makes the way to the newest one clear. */
const keyOf = ({ target, from }: Pick<Release, "target" | "from">) => `${target}-from-${from}`;

export async function startUpdateServer({ app, publicKey, directory, port, hostname = "localhost" }: UpdateServerOptions) {
  const connections = new Set<Connection>();
  const releases = new Map<string, { signed: SignedRelease; version: number }>();

  await mkdir(directory, { recursive: true });
  for (const name of await readdir(directory)) {
    if (!name.endsWith(".json")) continue;
    try {
      const signed: SignedRelease = await Bun.file(join(directory, name)).json();
      const release = verifyRelease(signed, app, publicKey);
      releases.set(keyOf(release), { signed, version: release.version });
    } catch (error) {
      console.error(`Ignored ${name}, because apps wouldn't accept it.`, error);
    }
  }

  /** Sends the updates that lead from the app's version to the newest one, in order. */
  function catchUp(connection: Connection): void {
    let next;
    while ((next = releases.get(keyOf({ target: connection.target, from: connection.version })))) {
      connection.stream.enqueue(event("release", next.signed));
      connection.version = next.version;
    }
    connection.stream.enqueue(event("newest", connection.version));
  }

  async function add(signed: SignedRelease[]): Promise<Response> {
    let added: { key: string; signed: SignedRelease; version: number }[];
    try {
      added = signed.map((one) => {
        const release = verifyRelease(one, app, publicKey);
        return { key: keyOf(release), signed: one, version: release.version };
      });
    } catch (error) {
      return new Response(`${error}`, { status: 403 });
    }
    if (added.some(({ key }) => releases.has(key))) {
      return new Response("Another update was already made from the same version", { status: 409 });
    }
    for (const { key, signed } of added) {
      const file = join(directory, `${key}.json`);
      await Bun.write(`${file}.partial`, JSON.stringify(signed));
      await rename(`${file}.partial`, file);
    }
    for (const { key, ...release } of added) releases.set(key, release);
    connections.forEach(catchUp);
    return Response.json({ connected: connections.size });
  }

  const timer = setInterval(() => connections.forEach(({ stream }) => stream.enqueue(heartbeat)), HEARTBEAT_MS);

  const server = Bun.serve({
    port,
    hostname,
    // Connections stay open for as long as the app runs.
    idleTimeout: 0,
    routes: {
      "/updates": {
        GET: (request) => {
          const query = new URL(request.url).searchParams;
          let connection: Connection;
          const body = new ReadableStream<Uint8Array>({
            start(stream) {
              connection = { stream, target: query.get("target") ?? "", version: Number(query.get("after")) };
              connections.add(connection);
              catchUp(connection);
            },
            cancel() {
              connections.delete(connection);
            },
          });
          return new Response(body, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
        },
      },
      "/releases": {
        POST: async (request) => add((await request.json()) as SignedRelease[]),
      },
    },
  });

  return {
    url: server.url,
    async stop() {
      clearInterval(timer);
      await server.stop(true);
    },
  };
}
