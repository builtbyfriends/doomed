import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { BurgerConfig } from "../src";

/** An app that is made with the framework. */
export interface Project {
  directory: string;
  config: BurgerConfig;
}

export async function loadProject(directory: string): Promise<Project> {
  const file = resolve(directory, "burger.config.ts");
  if (!existsSync(file)) throw new Error(`There is no burger.config.ts in ${resolve(directory)}`);
  const { default: config } = await import(file);
  return { directory: resolve(directory), config };
}

/** Where everything that is built goes. */
export const outputPath = ({ directory }: Project, name: string) => join(directory, "dist", name);

export function updateServerOf({ config }: Project): string {
  if (!config.updates) throw new Error("Set updates.server in burger.config.ts to use updates");
  return config.updates.server;
}
