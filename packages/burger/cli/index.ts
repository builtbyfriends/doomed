#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { build } from "./build";
import { buildDmg } from "./dmg";
import { loadProject, type Project } from "./project";

const { positionals, values } = parseArgs({ allowPositionals: true, options: { port: { type: "string" } } });

const commands: Record<string, (project: Project) => Promise<unknown>> = {
  build,
  dmg: buildDmg,
  // Not written yet: this server has no updates, and publishing sends nothing.
  server: async () => Bun.serve({ port: Number(values.port), fetch: () => new Response() }),
  publish: async () => {},
};

await commands[positionals[0]!]!(await loadProject("."));
