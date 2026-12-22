#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { startUpdateServer } from "../src/server";
import { build, dev, start } from "./build";
import { buildDmg } from "./dmg";
import { readPublicKey } from "./keys";
import { loadProject, outputPath, type Project } from "./project";
import { publish } from "./publish";

const USAGE = `Usage: burger <command>, in a folder with a burger.config.ts

  dev       Run the app from its TypeScript, without updates
  start     Build the app and open it
  build     Compile the app to one executable
  dmg       Package the app for macOS as a disk image
  publish   Push the app's current code to every installed app
  server    Run the update server
              --port 4000  --host localhost  --file dist/release.json`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { port: { type: "string" }, host: { type: "string" }, file: { type: "string" } },
});

async function serve(project: Project): Promise<void> {
  const { url } = await startUpdateServer({
    app: project.config.id,
    publicKey: await readPublicKey(project),
    file: values.file ?? outputPath(project, "release.json"),
    port: Number(values.port ?? 4000),
    hostname: values.host,
  });
  console.log(`Pushing updates from ${url}`);
}

const commands: Record<string, (project: Project) => Promise<unknown>> = {
  dev,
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
