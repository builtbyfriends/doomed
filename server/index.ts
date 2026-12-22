// Holds the latest release and pushes it to every app that is connected.
import { createPublicKey, type KeyObject } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rename } from "node:fs/promises";
import { dirname } from "node:path";
import config from "../burger.config";
import { PUBLIC_KEY_FILE } from "../scripts/keys";
import { verifyRelease, type SignedRelease } from "../src/release";

const HEARTBEAT_MS = 15_000;

export interface UpdateServerOptions {
  app: string;
  /** The server can check releases but not make them, so breaking into it isn't enough to send one. */
  publicKey: KeyObject;
  /** Keeps the latest release when the server restarts. */
  file: string;
  port: number;
  hostname?: string;
}

export async function startUpdateServer({ app, publicKey, file, port, hostname = "localhost" }: UpdateServerOptions) {
  const encoder = new TextEncoder();
  const connections = new Set<ReadableStreamDefaultController<Uint8Array>>();
  let latest: { signed: SignedRelease; version: number } | undefined;
  if (existsSync(file)) {
    try {
      const signed: SignedRelease = await Bun.file(file).json();
      latest = { signed, version: verifyRelease(signed, app, publicKey).version };
    } catch (error) {
      console.error(`Ignored the release in ${file}, because apps wouldn't accept it.`, error);
    }
  }

  const event = (release: SignedRelease) => encoder.encode(`data: ${JSON.stringify(release)}\n\n`);
  const heartbeat = encoder.encode(": still here\n\n");
  const send = (message: Uint8Array) => connections.forEach((connection) => connection.enqueue(message));

  const timer = setInterval(() => send(heartbeat), HEARTBEAT_MS);

  const server = Bun.serve({
    port,
    hostname,
    // Connections stay open for as long as the app runs.
    idleTimeout: 0,
    routes: {
      "/updates": {
        GET: () => {
          let connection: ReadableStreamDefaultController<Uint8Array>;
          const body = new ReadableStream<Uint8Array>({
            start(controller) {
              connection = controller;
              connections.add(controller);
              controller.enqueue(latest ? event(latest.signed) : heartbeat);
            },
            cancel() {
              connections.delete(connection);
            },
          });
          return new Response(body, {
            headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" },
          });
        },
      },
      "/releases": {
        POST: async (request) => {
          let signed: SignedRelease;
          let version: number;
          try {
            const { payload, signature } = await request.json();
            signed = { payload, signature };
            ({ version } = verifyRelease(signed, app, publicKey));
          } catch (error) {
            return new Response(`${error}`, { status: 403 });
          }
          if (latest && version <= latest.version) {
            return new Response("A newer release is already out", { status: 409 });
          }
          latest = { signed, version };
          await mkdir(dirname(file), { recursive: true });
          await Bun.write(`${file}.partial`, JSON.stringify(signed));
          await rename(`${file}.partial`, file);
          send(event(signed));
          return Response.json({ version, connected: connections.size });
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

if (import.meta.main) {
  const server = await startUpdateServer({
    app: config.id,
    publicKey: createPublicKey(await Bun.file(PUBLIC_KEY_FILE).text()),
    file: process.env.RELEASE_FILE ?? "dist/server/release.json",
    port: Number(process.env.PORT ?? 4000),
    hostname: process.env.HOST,
  });
  console.log(`Pushing updates from ${server.url}`);
}
