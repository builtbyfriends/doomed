import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createSyncServer, type SyncServer } from "../../src/sync/server";
import type { App } from "../../src/ui/feature";
import type { Project } from "../project";

export interface LoadedApp {
  app: App<any>;
  createServer(): SyncServer | undefined;
  /** The folder with the app's code. */
  directory: string;
  /** The file that other threads can load it from. */
  entry?: string;
}

export const loadApp = ({ directory, config }: Project): Promise<LoadedApp> => loadEntry(resolve(directory, config.entry), config.entry);

/** Loads an app and its optional sync server (`api.ts`, or an automatic in-memory `SyncServer` if `app.sync` is set). */
export async function loadEntry(entry: string, name = entry): Promise<LoadedApp> {
  const { default: app } = await import(entry);
  if (!app?.features) throw new Error(`${name} must have an app as its default export`);
  const api = resolve(dirname(entry), "api.ts");
  const createServer = existsSync(api)
    ? (await import(api)).createServer
    : () => (app.sync ? createSyncServer(app.sync) : undefined);
  return { app, createServer, directory: dirname(entry), entry };
}
