#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { startUpdateServer } from "../src/server";
import { AGENT_USAGE, agentCommands, runAgentCommand } from "./agent";
import { DRIVE_USAGE, drive } from "./agent/drive";
import { build, start } from "./build";
import { buildDmg } from "./dmg";
import { readPublicKey } from "./keys";
import { runMcpServer } from "./mcp";
import { loadProject, outputPath, type Project } from "./project";
import { publish } from "./publish";
import { webCommand } from "./web";

const USAGE = `Usage: doomed <command>, in a folder with a doomed.config.ts

  start     Build the app and open it
  build     Build the app as one executable
  web       Bundle the app for browsers (--out dist/web  --serve  --port 3000)
  dmg       Package the app for macOS as a disk image
  publish   Push what changed in the app's code to every installed app
  server    Run the update server
              --port 4000  --host localhost  --directory dist/server
  mcp       Run a Model Context Protocol (MCP) server over stdio for AI agents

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
    out: { type: "string" },
    serve: { type: "boolean" },
    at: { type: "string" },
    from: { type: "string" },
    to: { type: "string" },
    fps: { type: "string" },
    nth: { type: "string" },
    last: { type: "string" },
    runs: { type: "string" },
    clients: { type: "string" },
    steps: { type: "string" },
    seed: { type: "string" },
    profile: { type: "string" },
    http: { type: "boolean" },
    proxy: { type: "boolean" },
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
  web: (project) => webCommand(project, { out: values.out, serve: values.serve, port: numberOf(values.port), host: values.host }),
  dmg: buildDmg,
  publish,
  server: serve,
  mcp: runMcpServer,
};

const isAgentCommand = Object.hasOwn(agentCommands, name);
if (!isAgentCommand && name !== "drive" && !Object.hasOwn(commands, name)) {
  console.error(USAGE);
  process.exit(1);
}
try {
  const project = await loadProject(".");
  const { at, from, to, fps, nth, last, runs, pace } = values;
  if (name === "drive") process.exit((await drive(project, args, { in: values.in, nth: numberOf(nth), pace: numberOf(pace) })) ? 0 : 1);
  if (isAgentCommand) {
    const options = {
      in: values.in,
      at: numberOf(at),
      from: numberOf(from),
      to: numberOf(to),
      fps: numberOf(fps),
      nth: numberOf(nth),
      last: numberOf(last),
      runs: numberOf(runs),
      clients: numberOf(values.clients),
      steps: numberOf(values.steps),
      seed: numberOf(values.seed),
      profile: values.profile,
      http: values.http,
      proxy: values.proxy,
      port: numberOf(values.port),
      host: values.host,
      theme: values.theme,
    };
    process.exit((await runAgentCommand(name, project, args, options)) ? 0 : 1);
  }
  await commands[name]!(project);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
