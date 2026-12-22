import type { KeyObject } from "node:crypto";
import { resolve } from "node:path";
import { signRelease } from "../src/release";
import { readPrivateKey } from "./keys";
import { updateServerOf, type Project } from "./project";

export interface Published {
  version: number;
  /** How many running apps it was pushed to. */
  connected: number;
}

/** Signs code and has the server push it to every app that is running. */
export async function publishCode(project: Project, code: string, privateKey: KeyObject): Promise<Published> {
  const release = signRelease({ app: project.config.id, version: Date.now(), code }, privateKey);
  const response = await fetch(`${updateServerOf(project)}/releases`, { method: "POST", body: JSON.stringify(release) });
  if (!response.ok) throw new Error(`The update server refused the update: ${await response.text()}`);
  return (await response.json()) as Published;
}

/** Bundles the app's current code and publishes it. */
export async function publish(project: Project): Promise<void> {
  const entry = resolve(project.directory, project.config.entry);
  const { outputs } = await Bun.build({ entrypoints: [entry], target: "bun" });
  const { version, connected } = await publishCode(project, await outputs[0]!.text(), await readPrivateKey(project));
  console.log(`Pushed version ${version} to ${connected} running app(s)`);
}
