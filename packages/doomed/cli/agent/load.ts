import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createSyncServer, type SyncServer } from "../../src/sync/server";
import type { App } from "../../src/ui/feature";
import type { Design } from "../../src/ui/tokens";
import type { Project } from "../project";

export interface LoadedApp {
  app: App<any>;
  createServer(): SyncServer | undefined;
  /** The folder with the app's code. */
  directory: string;
  /** The file that other threads can load it from. */
  entry?: string;
  /** Optional app design tokens from `doomed.config.ts`. */
  design?: Design;
}

let freshCounter = 0;

/** Content fingerprint of all non-test `.ts`/`.tsx` source files under `dir` so live MCP sessions reload edits reliably. */
export function sourceFingerprint(dir: string): string {
  if (!existsSync(dir)) return "";
  const files = readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f) && !f.includes("node_modules") && !f.endsWith(".test.ts") && !f.endsWith(".test.tsx"))
    .sort();
  const parts: string[] = [];
  for (const file of files) {
    try {
      parts.push(`${file}:${Bun.hash(readFileSync(join(dir, file))).toString(36)}`);
    } catch {}
  }
  return parts.join("|");
}

function importFreshUrl(filePath: string): string {
  const mtime = (() => {
    try {
      return statSync(filePath).mtimeMs;
    } catch {
      return Date.now();
    }
  })();
  const url = pathToFileURL(filePath);
  url.searchParams.set("doomed_reload", `${mtime}-${++freshCounter}`);
  return url.href;
}

export const loadApp = async ({ directory, config }: Project, options?: { fresh?: boolean }): Promise<LoadedApp> => {
  const loaded = await loadEntry(resolve(directory, config.entry), config.entry, options?.fresh);
  return { ...loaded, design: config.design };
};

/** Loads an app and its optional sync server (`api.ts`, or an automatic in-memory `SyncServer` if `app.sync` is set). */
export async function loadEntry(entry: string, name = entry, fresh = false): Promise<LoadedApp> {
  const { default: app, start } = await import(fresh ? importFreshUrl(entry) : entry);
  if (!app?.features && start) throw new Error(`${name} exports start() and draws by itself, so it has no state or view to work with. Only app({ ... }) as the default export has them.`);
  if (!app?.features) throw new Error(`${name} must have an app as its default export`);
  const api = resolve(dirname(entry), "api.ts");
  const createServer = existsSync(api)
    ? (await import(fresh ? importFreshUrl(api) : api)).createServer
    : () => (app.sync ? createSyncServer(app.sync) : undefined);
  return { app, createServer, directory: dirname(entry), entry };
}
