// Keeps every update, and sends each app the ones that it doesn't have yet.
import { timingSafeEqual, type KeyObject } from "node:crypto";
import { mkdir, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { applyRelease, verifyRelease, type Release, type SignedRelease } from "./release";

const HEARTBEAT_MS = 15_000;

export interface UpdateServerOptions {
  app: string;
  /** The server can check releases but not make them, so breaking into it isn't enough to send one. */
  publicKey: KeyObject;
  /** The folder that keeps the releases when the server restarts. */
  directory: string;
  port: number;
  hostname?: string;
  /** Optional bearer token required on `POST /releases`. */
  publishToken?: string;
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

function tokenMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function startUpdateServer({ app, publicKey, directory, port, hostname = "localhost", publishToken }: UpdateServerOptions) {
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

  function safeEnqueue(connection: Connection, chunk: Uint8Array): boolean {
    try {
      connection.stream.enqueue(chunk);
      return true;
    } catch {
      connections.delete(connection);
      return false;
    }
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
      if (!safeEnqueue(connection, event("release", signed))) return;
      connection.version = version;
    }
    safeEnqueue(connection, event("newest", connection.version));
  }

  let writeLock = Promise.resolve();

  async function add(signed: unknown): Promise<Response> {
    if (!Array.isArray(signed) || signed.length === 0) {
      return new Response("Release payload must be a non-empty array", { status: 400 });
    }
    let added: { key: string; signed: SignedRelease; version: number }[];
    const seenKeys = new Set<string>();
    try {
      added = signed.map((one: SignedRelease) => {
        if (!one || typeof one.payload !== "string" || typeof one.signature !== "string" || typeof one.content !== "string") {
          throw new Error("Invalid release entry");
        }
        const release = verifyRelease(one, app, publicKey);
        if (release.from !== undefined && release.version <= release.from) {
          throw new Error(`Invalid release version ${release.version} <= from ${release.from}`);
        }
        if (release.from === undefined) {
          // Verify whole-binary content integrity before storing so tampered content cannot poison the key.
          applyRelease(release, one.content, undefined);
        }
        const key = keyOf(release);
        if (seenKeys.has(key)) throw new Error(`Duplicate release key: ${key}`);
        seenKeys.add(key);
        return { key, signed: one, version: release.version };
      });
    } catch (error) {
      const msg = `${error}`;
      const isSig = msg.includes("signature") || msg.includes("not ");
      return new Response(msg, { status: isSig ? 403 : 400 });
    }

    let response!: Response;
    const op = writeLock.then(async () => {
      if (added.some(({ key, version }) => releases.has(key) && !(key.endsWith("-whole") && version > releases.get(key)!.version))) {
        response = new Response("Another update was already made from the same version", { status: 409 });
        return;
      }
      for (const { key, signed: item } of added) {
        const file = join(directory, `${key}.json`);
        const tmp = `${file}.${Date.now()}.${Math.random().toString(36).slice(2)}.partial`;
        await Bun.write(tmp, JSON.stringify(item));
        await rename(tmp, file);
      }
      for (const { key, ...release } of added) releases.set(key, release);
      for (const conn of [...connections]) catchUp(conn);
      response = Response.json({ connected: connections.size });
    });
    writeLock = op.catch(() => {});
    await op;
    return response;
  }

  const timer = setInterval(() => {
    for (const conn of [...connections]) safeEnqueue(conn, heartbeat);
  }, HEARTBEAT_MS);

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
          return new Response(body, {
            headers: {
              "Content-Type": "text/event-stream",
              "Cache-Control": "no-store",
              "X-Accel-Buffering": "no",
            },
          });
        },
      },
      "/releases": {
        POST: async (request) => {
          if (publishToken) {
            const auth = request.headers.get("authorization");
            const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
            if (!tokenMatches(token, publishToken)) return new Response("Unauthorized", { status: 401 });
          }
          let body: unknown;
          try {
            body = await request.json();
          } catch {
            return new Response("Invalid JSON", { status: 400 });
          }
          return add(body);
        },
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
