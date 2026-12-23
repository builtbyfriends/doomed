import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { App } from "../../src/ui/feature";
import type { TestServer } from "../../src/ui/simulation";
import type { Project } from "../project";

export interface LoadedApp {
  app: App;
  createServer(): TestServer;
  /** The folder with the app's code. */
  directory: string;
  /** The file that other threads can load it from. */
  entry?: string;
}

export const loadApp = ({ directory, config }: Project): Promise<LoadedApp> => loadEntry(resolve(directory, config.entry), config.entry);

/** Loads an app and the server that stands in for the real one. */
export async function loadEntry(entry: string, name = entry): Promise<LoadedApp> {
  const { default: app } = await import(entry);
  if (!app?.features) throw new Error(`${name} must have an app as its default export`);
  const api = resolve(dirname(entry), "api.ts");
  const createServer = existsSync(api) ? (await import(api)).createServer : noServer;
  return { app, createServer, directory: dirname(entry), entry };
}

const noServer = (): TestServer => ({
  data: {},
  handle: (method, path) => ({ status: 404, body: { error: `There is no api.ts next to the app to answer ${method} ${path}` } }),
});
