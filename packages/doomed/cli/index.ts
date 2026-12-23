#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { startUpdateServer } from "../src/server";
import { AGENT_USAGE, agentCommands, runAgentCommand } from "./agent";
import { DRIVE_USAGE, drive } from "./agent/drive";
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
              --port 4000  --host localhost  --directory dist/server

For agents, without a window or a real server:

${AGENT_USAGE}

For agents, in the app that \`doomed start\` opened:

${DRIVE_USAGE}`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: "string" },
    host: { type: "string" },
    directory: { type: "string" },
    at: { type: "string" },
    nth: { type: "string" },
    last: { type: "string" },
    runs: { type: "string" },
    in: { type: "string" },
    pace: { type: "string" },
    theme: { type: "string" },
  },
});
const [name = "", ...args] = positionals;
const numberOf = (text: string | undefined) => (text === undefined ? undefined : Number(text));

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

const isAgentCommand = Object.hasOwn(agentCommands, name);
if (!isAgentCommand && name !== "drive" && !Object.hasOwn(commands, name)) {
  console.error(USAGE);
  process.exit(1);
}
try {
  const project = await loadProject(".");
  const { at, nth, last, runs, pace } = values;
  if (name === "drive") process.exit((await drive(project, args, { in: values.in, nth: numberOf(nth), pace: numberOf(pace) })) ? 0 : 1);
  if (isAgentCommand) {
    const options = { in: values.in, at: numberOf(at), nth: numberOf(nth), last: numberOf(last), runs: numberOf(runs), theme: values.theme };
    process.exit((await runAgentCommand(name, project, args, options)) ? 0 : 1);
  }
  await commands[name]!(project);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
