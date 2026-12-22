import type { KeyObject } from "node:crypto";
import { resolve } from "node:path";
import config from "../burger.config";
import { signRelease } from "../src/release";
import { readPrivateKey } from "./keys";

/** Bundles and signs a version of the app, and has the server push it to every app that is running. */
export async function publishUpdate(entry: string, server: string, privateKey: KeyObject) {
  const { outputs } = await Bun.build({ entrypoints: [resolve(entry)], target: "bun" });
  const code = await outputs[0]!.text();
  return sendRelease(code, server, privateKey);
}

export async function sendRelease(code: string, server: string, privateKey: KeyObject) {
  const release = signRelease({ app: config.id, version: Date.now(), code }, privateKey);
  const response = await fetch(`${server}/releases`, { method: "POST", body: JSON.stringify(release) });
  if (!response.ok) throw new Error(`The update server refused the update: ${await response.text()}`);
  return (await response.json()) as { version: number; connected: number };
}

if (import.meta.main) {
  const { version, connected } = await publishUpdate(Bun.argv[2] ?? "src/app.ts", config.updateServer, await readPrivateKey());
  console.log(`Pushed version ${version} to ${connected} running app(s)`);
}
