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

interface Stored {
  signed: SignedRelease;
  version: number;
}

interface Connection {
  stream: ReadableStreamDefaultController<Uint8Array>;
  target: string;
  /** What the app has once it has read everything that was sent. */
  version: number;
}

const encoder = new TextEncoder();
const event = (name: string, data: unknown) => encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
const sizeOf = (steps: Stored[]) => steps.reduce((sum, { signed }) => sum + signed.content.length, 0);
const heartbeat = encoder.encode(": still here\n\n");

/**
 * Each version is followed by at most one other, which makes the way to the newest one clear. Only the newest
 * whole executable is kept, for apps that this way doesn't reach.
 */
const keyOf = ({ target, from }: Pick<Release, "target" | "from">) => (from === undefined ? `${target}-whole` : `${target}-from-${from}`);

export async function startUpdateServer({ app, publicKey, directory, port, hostname = "localhost" }: UpdateServerOptions) {
  const connections = new Set<Connection>();
  const releases = new Map<string, Stored>();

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

  function stepsFrom(target: string, version: number): Stored[] {
    const next = releases.get(keyOf({ target, from: version }));
    return next ? [next, ...stepsFrom(target, next.version)] : [];
  }

  /** Sends the updates that lead from the app's version to the newest one, in order. */
  function catchUp(connection: Connection): void {
    const { target, version } = connection;
    const whole = releases.get(keyOf({ target }));
    let steps = stepsFrom(target, version);
    if (whole && whole.version > version) {
      const viaWhole = [whole, ...stepsFrom(target, whole.version)];
      const isBehind = (steps.at(-1)?.version ?? version) < viaWhole.at(-1)!.version;
      if (isBehind || sizeOf(viaWhole) < sizeOf(steps)) steps = viaWhole;
    }
    for (const { signed, version } of steps) {
      connection.stream.enqueue(event("release", signed));
      connection.version = version;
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
    if (added.some(({ key, version }) => releases.has(key) && !(key.endsWith("-whole") && version > releases.get(key)!.version))) {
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
