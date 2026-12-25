#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { startUpdateServer } from "@doomed/updater/server";
import { AGENT_USAGE, agentCommands, runAgentCommand } from "./agent";
import { lintAgentDocs } from "./agent/doc-lint";
import { DRIVE_USAGE, drive } from "./agent/drive";
import { runGuideCommand } from "./agent/guide";
import { build, start } from "./build";
import { devDesktop, devWeb } from "./dev";
import { buildDmg } from "./dmg";
import { flagsCommand } from "./flags";
import { keychainCommand } from "./keychain";
import { exportPublicKey, exportPublicKeySsh, readOrCreatePrivateKey, readPublicKey } from "./keys";
import { runMcpServer } from "./mcp";
import { loadProject, outputPath, type Project } from "./project";
import { CliActionError, incidentsCommand, promote, publish } from "./publish";
import { webCommand } from "./web";

const USAGE = `Usage: doomed <command>, in a folder with a doomed.config.ts

  guide     Self-teaching topic manuals and CLI schema (doomed guide [topic] [--schema] [--json])
  doc-lint  Verify AGENTS.md/SKILL.md budgets, local paths, commands, and hidden-Unicode hygiene
  dev       Run with instant state-preserving HMR (--web  --port 3000  --host 127.0.0.1)
  start     Build the app and open it
  build     Build the app as one executable
  web       Bundle the app for browsers (--out dist/web  --serve  --watch  --port 3000)
  dmg       Package the app for macOS as a disk image
  flags     Inspect resolved experimental feature flags and dev usage counts (--channel CH  --json)
  keychain  Inspect macOS signing, provisioning profile, and prompt-free Keychain backend (--json)
  publish   Push what changed in the app's code (--channel canary|lkgr|stable  --receipt file  --require-receipt  --json)
  promote   Promote a verified release between channels (--from canary  --to lkgr  --version N  --force  --json)
  incidents List, save replay recordings from, confirm, or resolve crash incidents (--open  --id ID  --save file.jsonl  --confirm ID  --resolve ID  --json)
  keys      Print the app's Ed25519 public key (--ssh for Vein allowed_signers format)
  server    Run the update server
              --port 4000  --host localhost  --directory dist/server  --require-receipt
  mcp       Run a Model Context Protocol (MCP) server over stdio (--full-tools for legacy 34-tool catalog)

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
    web: { type: "boolean" },
    watch: { type: "boolean" },
    at: { type: "string" },
    from: { type: "string" },
    to: { type: "string" },
    fps: { type: "string" },
    nth: { type: "string" },
    last: { type: "string" },
    runs: { type: "string" },
    exhaustive: { type: "boolean" },
    "max-states": { type: "string" },
    "max-depth": { type: "string" },
    clients: { type: "string" },
    steps: { type: "string" },
    seed: { type: "string" },
    profile: { type: "string" },
    http: { type: "boolean" },
    herd: { type: "boolean" },
    proxy: { type: "boolean" },
    in: { type: "string" },
    pace: { type: "string" },
    theme: { type: "string" },
    json: { type: "boolean" },
    deps: { type: "boolean" },
    dead: { type: "boolean" },
    motion: { type: "boolean" },
    design: { type: "boolean" },
    replay: { type: "string" },
    against: { type: "string" },
    recording: { type: "string" },
    strict: { type: "boolean" },
    revision: { type: "string" },
    since: { type: "string" },
    timeout: { type: "string" },
    text: { type: "string" },
    "no-text": { type: "string" },
    idle: { type: "boolean" },
    synced: { type: "boolean" },
    channel: { type: "string" },
    receipt: { type: "string" },
    "sign-receipt": { type: "boolean" },
    "mutation-gate": { type: "boolean" },
    "min-mutation-score": { type: "string" },
    "require-receipt": { type: "boolean" },
    "no-cache": { type: "boolean" },
    "bundle-id": { type: "string" },
    "check-name": { type: "string" },
    "tree-sha": { type: "string" },
    "test-suite-sha": { type: "string" },
    "runner-id": { type: "string" },
    version: { type: "string" },
    force: { type: "boolean" },
    open: { type: "boolean" },
    id: { type: "string" },
    role: { type: "string" },
    replace: { type: "boolean" },
    save: { type: "string" },
    confirm: { type: "string" },
    resolve: { type: "string" },
    ssh: { type: "boolean" },
    schema: { type: "boolean" },
    "full-tools": { type: "boolean" },
    "max-lines": { type: "string" },
    "max-bytes": { type: "string" },
    "skills-dir": { type: "string" },
    "docs-dir": { type: "string" },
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
    publishToken: process.env.DOOMED_PUBLISH_TOKEN,
    requireReceipt: values["require-receipt"],
  });
  console.log(`Pushing updates from ${url}`);
}

async function showKeys(project: Project): Promise<void> {
  const priv = await readOrCreatePrivateKey(project);
  if (values.ssh) console.log(exportPublicKeySsh(priv, project.config.id));
  else process.stdout.write(exportPublicKey(priv));
}

const commands: Record<string, (project: Project) => Promise<unknown>> = {
  dev: (project) =>
    values.web
      ? devWeb(project, { out: values.out, port: numberOf(values.port), host: values.host })
      : devDesktop(project),
  start,
  build,
  web: (project) =>
    values.watch
      ? devWeb(project, { out: values.out, port: numberOf(values.port), host: values.host })
      : webCommand(project, { out: values.out, serve: values.serve, port: numberOf(values.port), host: values.host }),
  dmg: buildDmg,
  flags: (project) => flagsCommand(project, { channel: values.channel, json: values.json }),
  keychain: (project) => keychainCommand(project, { json: values.json }),
  publish: (project) =>
    publish(project, {
      channel: values.channel,
      receipt: values.receipt,
      requireReceipt: values["require-receipt"],
      json: values.json,
    }),
  promote: (project) =>
    promote(project, {
      from: values.from,
      to: values.to,
      version: numberOf(values.version),
      force: values.force,
      json: values.json,
    }),
  incidents: (project) =>
    incidentsCommand(project, {
      openOnly: values.open,
      id: values.id,
      save: values.save,
      confirmId: values.confirm,
      resolveId: values.resolve,
      json: values.json,
    }),
  keys: showKeys,
  server: serve,
  mcp: (project) => runMcpServer(project, { mode: values["full-tools"] ? "full" : "compact" }),
};

if (name === "guide") {
  process.exit(runGuideCommand(args, { json: values.json, schema: values.schema }) ? 0 : 1);
}

if (name === "doc-lint") {
  const report = lintAgentDocs({
    rootDir: args[0] ?? ".",
    maxAgentsLines: numberOf(values["max-lines"]),
    maxAgentsBytes: numberOf(values["max-bytes"]),
    skillsDir: values["skills-dir"],
    docsDir: values["docs-dir"],
  });
  if (values.json) {
    console.log(JSON.stringify(report, null, 2));
  } else if (report.ok) {
    console.log(`doc-lint: ok (AGENTS.md ${report.stats.agentsLines} lines / ${report.stats.agentsBytes} B, ${report.stats.skillsChecked} skills, ${report.stats.docsChecked} guides)`);
  } else {
    for (const issue of report.issues) {
      const loc = issue.line ? `${issue.file}:${issue.line}` : issue.file;
      console.error(`[${issue.code}] ${loc}: ${issue.message}\n  fix: ${issue.remediation}`);
    }
  }
  process.exit(report.ok ? 0 : 1);
}

const isAgentCommand = Object.hasOwn(agentCommands, name);
if (!isAgentCommand && name !== "drive" && !Object.hasOwn(commands, name)) {
  if (values.json) {
    console.log(
      JSON.stringify({
        ok: false,
        command: name || "(none)",
        error_code: "unknown_command",
        message: name ? `Unknown command: ${name}` : "No command provided",
        remediation: "Run `doomed guide --schema --json` to inspect valid commands and flags.",
        next_actions: [
          { command: "doomed guide --schema --json", description: "List all CLI commands and flags" },
          { command: "doomed guide --json", description: "Browse self-teaching Doomed topic guides" },
        ],
      }),
    );
  } else {
    console.error(USAGE);
  }
  process.exit(1);
}
try {
  const project = await loadProject(".");
  const { at, from, to, fps, nth, last, runs, pace } = values;
  if (name === "drive") {
    process.exit(
      (await drive(project, args, {
        in: values.in,
        nth: numberOf(nth),
        pace: numberOf(pace),
        revision: numberOf(values.revision),
        since: numberOf(values.since),
        timeout: numberOf(values.timeout),
        text: values.text,
        noText: values["no-text"],
        idle: values.idle,
        synced: values.synced,
        json: values.json,
      }))
        ? 0
        : 1,
    );
  }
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
      exhaustive: values.exhaustive,
      maxStates: numberOf(values["max-states"]),
      maxDepth: numberOf(values["max-depth"]),
      clients: numberOf(values.clients),
      steps: numberOf(values.steps),
      seed: numberOf(values.seed),
      profile: values.profile,
      http: values.http,
      herd: values.herd,
      proxy: values.proxy,
      port: numberOf(values.port),
      host: values.host,
      theme: values.theme,
      json: values.json,
      deps: values.deps,
      dead: values.dead,
      motion: values.motion,
      design: values.design,
      replay: values.replay,
      against: values.against,
      recording: values.recording,
      strict: values.strict,
      noCache: values["no-cache"],
      receipt: values.receipt,
      signReceipt: values["sign-receipt"],
      mutationGate: values["mutation-gate"],
      minMutationScore: numberOf(values["min-mutation-score"]),
      bundleId: values["bundle-id"],
      checkName: values["check-name"],
      treeSha: values["tree-sha"],
      testSuiteSha: values["test-suite-sha"],
      runnerId: values["runner-id"],
      role: values.role,
      id: values.id,
      replace: values.replace,
    };
    process.exit((await runAgentCommand(name, project, args, options)) ? 0 : 1);
  }
  await commands[name]!(project);
} catch (error) {
  if (values.json) {
    const payload =
      error instanceof CliActionError
        ? {
            ok: false,
            command: name,
            error_code: error.errorCode,
            message: error.message,
            remediation: error.remediation,
            next_actions: error.nextActions,
          }
        : {
            ok: false,
            command: name,
            error_code: "command_failed",
            message: error instanceof Error ? error.message : String(error),
            remediation: "Inspect the error message or run `doomed guide --json` for valid usage.",
            next_actions: [{ command: "doomed guide --json", description: "Browse self-teaching topic guides" }],
          };
    console.log(JSON.stringify(payload, null, 2));
  } else {
    console.error(error instanceof Error ? error.message : error);
  }
  process.exit(1);
}
