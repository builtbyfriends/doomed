import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { DoomedConfig } from "@doomed/protocol/config";
import { withFontData } from "./fonts";

/** An app that is made with the framework. */
export interface Project {
  directory: string;
  config: DoomedConfig;
}

export async function loadProject(directory: string): Promise<Project> {
  const file = resolve(directory, "doomed.config.ts");
  if (!existsSync(file)) throw new Error(`There is no doomed.config.ts in ${resolve(directory)}`);
  const { default: config } = await import(file);
  return { directory: resolve(directory), config: await withFontData(config, directory) };
}

/** The app's name as the name of a file. A name such as "A // B" has signs that files can't have. */
export const fileNameOf = ({ name }: Pick<DoomedConfig, "name">): string =>
  name
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "") || "App";

/** Where everything that is built goes. */
export const outputPath = ({ directory }: Project, name: string) => join(directory, "dist", name);

export function updateServerOf({ config }: Project): string {
  if (!config.updates) throw new Error("Set updates.server in doomed.config.ts to use updates");
  return config.updates.server;
}
