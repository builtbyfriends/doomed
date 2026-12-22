#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { startUpdateServer } from "../src/server";
import { build, start } from "./build";
import { buildDmg } from "./dmg";
import { readPublicKey } from "./keys";
import { loadProject, outputPath, type Project } from "./project";
import { publish } from "./publish";

const USAGE = `Usage: doomed <command>, in a folder with a doomed.config.ts

  start     Build the app and open it
  build     Build the app as one executable
  dmg       Package the app for macOS as a disk image
  publish   Push what changed in the app's code to every installed app
  server    Run the update server
              --port 4000  --host localhost  --directory dist/server`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { port: { type: "string" }, host: { type: "string" }, directory: { type: "string" } },
});

async function serve(project: Project): Promise<void> {
  const { url } = await startUpdateServer({
    app: project.config.id,
    publicKey: await readPublicKey(project),
    directory: values.directory ?? outputPath(project, "server"),
    port: Number(values.port ?? 4000),
    hostname: values.host,
  });
  console.log(`Pushing updates from ${url}`);
}

const commands: Record<string, (project: Project) => Promise<unknown>> = {
  start,
  build,
  dmg: buildDmg,
  publish,
  server: serve,
};

const command = commands[positionals[0] ?? ""];
if (!command) {
  console.error(USAGE);
  process.exit(1);
}
try {
  await command(await loadProject("."));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
