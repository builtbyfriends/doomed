// Self-teaching CLI documentation engine (`doomed guide`) with HATEOAS next_actions and schema introspection.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface NextAction {
  command: string;
  description: string;
}

export interface GuideTopicMeta {
  id: string;
  title: string;
  summary: string;
  file: string;
  nextActions: NextAction[];
}

export interface GuideTopicDoc extends GuideTopicMeta {
  content: string;
}

export interface CommandSchemaEntry {
  name: string;
  category: "lifecycle" | "delivery" | "agent" | "drive" | "docs";
  summary: string;
  flags: string[];
}

function resolveGuideDir(): string {
  try {
    const pkgDir = resolve(Bun.resolveSync("doomed/package.json", import.meta.dir), "..");
    const candidate = resolve(pkgDir, "docs/guide");
    if (existsSync(candidate)) return candidate;
  } catch {}
  return resolve(import.meta.dir, "../../../doomed/docs/guide");
}

const GUIDE_DIR = resolveGuideDir();

export const GUIDE_TOPICS: GuideTopicMeta[] = [
  {
    id: "sync",
    title: "Sync, State Model, Derived, Scoped Features & Events",
    summary: "defineSync, Salsa derived, scoped features, defineEvents, revertOnReject, Cloudflare DO / RBSR, presence",
    file: "docs/guide/sync.md",
    nextActions: [
      { command: "doomed guide testing --json", description: "Test optimistic sync, offline mode, and server rejections" },
      { command: "doomed outline --deps --dead --json", description: "Inspect feature-to-collection graph and unused mutators" },
    ],
  },
  {
    id: "ui",
    title: "Elements, UI Kit, Tokens, Motion & Canvas",
    summary: "Foundations, built-in components, design tokens, spring/tween helpers, VoiceOver/ARIA, Canvas batches",
    file: "docs/guide/ui.md",
    nextActions: [
      { command: "doomed guide interactions --json", description: "Compose pure behaviors, defineInteraction primitives, and routed screens" },
      { command: "doomed audit --motion --json", description: "Audit layout overlaps, contrast, a11y labels, and motion stability" },
    ],
  },
  {
    id: "interactions",
    title: "Behaviors, Primitives, Screens, Router & Agent Bridge",
    summary: "Layer 2 pure behaviors, defineInteraction/definePrimitive, Layer 3 UI kit, screen()/createRouter(), createAgent & WebMCP",
    file: "docs/guide/interactions.md",
    nextActions: [
      { command: "doomed audit --json", description: "Run WAI-ARIA pattern, focus, overlap, and contrast audits" },
      { command: "doomed query --json", description: "Search rendered controls, interactions, and options" },
    ],
  },
  {
    id: "testing",
    title: "Tests, Exploration, Chaos & Replay",
    summary: "AppTest helpers, api.ts sync server, explore dm1_ replay tokens, chaos multi-client fuzzing, save-test",
    file: "docs/guide/testing.md",
    nextActions: [
      { command: "doomed check --json", description: "Run types, AST rules, audit, saved-shape, tests, and explore" },
      { command: "doomed explore --runs 100 --json", description: "Fuzz invariants and generate copy-pasteable dm1_ replay tokens" },
    ],
  },
  {
    id: "evolution",
    title: "Durable State & Schema Evolution",
    summary: "SQLite WAL / IndexedDB persistence, hot-swap live updates, was(...) migrations, dropped fields",
    file: "docs/guide/evolution.md",
    nextActions: [
      { command: "doomed check --sign-receipt --json", description: "Verify saved-shape compatibility and sign a check receipt" },
      { command: "doomed guide delivery --json", description: "Ship receipt-verified canary and lkgr updates" },
    ],
  },
  {
    id: "delivery",
    title: "Receipts, Channels, Promotion & Vein Landing",
    summary: "Ed25519/SSHSIG keys, check --sign-receipt, canary -> lkgr promotion, crash incidents, Vein trunk integration",
    file: "docs/guide/delivery.md",
    nextActions: [
      { command: "doomed keys --ssh", description: "Export OpenSSH allowed_signers public key for Vein" },
      { command: "doomed check --sign-receipt --json", description: "Generate a signed Ed25519/SSHSIG check receipt" },
      { command: "doomed incidents --open --json", description: "Check open canary crash incidents and replay recordings" },
    ],
  },
  {
    id: "drive",
    title: "Driving & Inspecting a Live Window",
    summary: "drive map, diff, rev revision fencing, audit, perf, wait conditions, goto/flash/style, streaming stdin",
    file: "docs/guide/drive.md",
    nextActions: [
      { command: "doomed drive map", description: "Read semantic Markdown UI map from the running window" },
      { command: "doomed drive audit --json", description: "Audit live window geometry, contrast, and hover shift" },
    ],
  },
  {
    id: "cli",
    title: "CLI Reference & HATEOAS JSON Contract",
    summary: "Complete command matrix, exit codes, --json envelopes, next_actions, offline headless session commands",
    file: "docs/guide/cli.md",
    nextActions: [
      { command: "doomed guide --schema --json", description: "Fetch machine-readable command & flag schema" },
      { command: "doomed check --json", description: "Verify the current project with structured JSON output" },
    ],
  },
  {
    id: "mcp",
    title: "Compact MCP Server & Tool Routing",
    summary: "5 coarse MCP tools (doomed_guide, doomed_inspect, doomed_act, doomed_verify, doomed_drive), legacy aliases, --full-tools",
    file: "docs/guide/mcp.md",
    nextActions: [
      { command: "doomed mcp", description: "Start compact MCP server over stdio (5 coarse tools)" },
      { command: "doomed guide cli --json", description: "Review equivalent headless CLI commands" },
    ],
  },
];

export const CLI_COMMAND_SCHEMA: CommandSchemaEntry[] = [
  { name: "guide", category: "docs", summary: "Self-teaching topic manuals and CLI schema introspection", flags: ["--schema", "--json"] },
  { name: "doc-lint", category: "docs", summary: "Verify AGENTS.md/SKILL.md budgets, paths, commands, and hidden-Unicode hygiene", flags: ["--max-lines", "--max-bytes", "--skills-dir", "--docs-dir", "--json"] },
  { name: "dev", category: "lifecycle", summary: "Run desktop or browser app with state-preserving HMR", flags: ["--web", "--port", "--host", "--out"] },
  { name: "start", category: "lifecycle", summary: "Build and open desktop app", flags: [] },
  { name: "build", category: "lifecycle", summary: "Build standalone desktop executable", flags: [] },
  { name: "web", category: "lifecycle", summary: "Bundle app for browsers", flags: ["--out", "--serve", "--watch", "--port", "--host"] },
  { name: "dmg", category: "lifecycle", summary: "Package macOS app as disk image", flags: [] },
  { name: "flags", category: "lifecycle", summary: "Inspect resolved experimental feature flags and dev usage counts", flags: ["--channel", "--json"] },
  { name: "keychain", category: "lifecycle", summary: "Inspect macOS signing, provisioning profile, and prompt-free Keychain backend", flags: ["--json"] },
  { name: "keys", category: "delivery", summary: "Print app Ed25519 public key (PEM or Vein SSH allowed_signers)", flags: ["--ssh"] },
  { name: "server", category: "delivery", summary: "Run update and incident server", flags: ["--port", "--host", "--directory", "--require-receipt"] },
  { name: "publish", category: "delivery", summary: "Compile delta update and push to update server channel", flags: ["--channel", "--receipt", "--require-receipt", "--json"] },
  { name: "promote", category: "delivery", summary: "Promote verified release across channels (e.g. canary -> lkgr)", flags: ["--from", "--to", "--version", "--force", "--json"] },
  { name: "incidents", category: "delivery", summary: "List, export replay recordings from, confirm, or resolve crash incidents", flags: ["--open", "--id", "--save", "--confirm", "--resolve", "--json"] },
  { name: "mcp", category: "agent", summary: "Run MCP server over stdio (compact 5-tool mode by default)", flags: ["--full-tools"] },
  { name: "check", category: "agent", summary: "Run types, AST rules, audit, saved-shape, live-upgrade, feature-cached tests, explore, and optional mutation-gated signed receipt", flags: ["--strict", "--no-cache", "--runs", "--exhaustive", "--max-states", "--max-depth", "--against", "--recording", "--sign-receipt", "--mutation-gate", "--min-mutation-score", "--receipt", "--bundle-id", "--check-name", "--tree-sha", "--test-suite-sha", "--runner-id", "--json"] },
  { name: "test", category: "agent", summary: "Run deterministic .test.ts suite", flags: ["--json"] },
  { name: "explore", category: "agent", summary: "BFS model-check + frontier swarm fuzzing or replay a dm1_ token", flags: ["--runs", "--exhaustive", "--max-states", "--max-depth", "--replay", "--json"] },
  { name: "chaos", category: "agent", summary: "Multi-client sync chaos fuzzer, open-loop herd benchmark, or HTTP/proxy fault injector", flags: ["--runs", "--clients", "--steps", "--seed", "--http", "--herd", "--proxy", "--profile", "--port", "--host", "--json"] },
  { name: "outline", category: "agent", summary: "Show sync schema, features, dependency graph, and dead code", flags: ["--deps", "--dead", "--json"] },
  { name: "map", category: "agent", summary: "Semantic Markdown UI map of controls, state, and actions", flags: ["--at"] },
  { name: "screen", category: "agent", summary: "Compact screen text rendering", flags: ["--at"] },
  { name: "state", category: "agent", summary: "Inspect feature state or synced collections by dot path", flags: ["--at"] },
  { name: "audit", category: "agent", summary: "Audit layout, a11y, contrast, hover shift, and motion stability", flags: ["--at", "--theme", "--motion", "--strict", "--json"] },
  { name: "press", category: "agent", summary: "Press a button by semantic label", flags: ["--in", "--nth"] },
  { name: "type", category: "agent", summary: "Set Input value by semantic label", flags: ["--in", "--nth"] },
  { name: "submit", category: "agent", summary: "Submit an Input control", flags: ["--in", "--nth"] },
  { name: "choose", category: "agent", summary: "Pick a Choice option", flags: ["--in", "--nth"] },
  { name: "draw", category: "agent", summary: "Draw an SVG path on a Canvas", flags: ["--in", "--nth"] },
  { name: "do", category: "agent", summary: "Invoke a feature action directly", flags: [] },
  { name: "interact", category: "agent", summary: "Invoke a transition on a defineInteraction widget instance", flags: [] },
  { name: "navigate", category: "agent", summary: "Navigate a createRouter() route path", flags: ["--replace"] },
  { name: "query", category: "agent", summary: "Search visible controls, interactions, and options by text, role, or id", flags: ["--role", "--id", "--at", "--json"] },
  { name: "set", category: "agent", summary: "Inject feature state values", flags: [] },
  { name: "wait", category: "agent", summary: "Advance simulated time and fire timers", flags: [] },
  { name: "sleep", category: "agent", summary: "Simulate computer sleep; timers fire once late", flags: [] },
  { name: "assert", category: "agent", summary: "Assert visible text and record for save-test", flags: ["--in"] },
  { name: "save-test", category: "agent", summary: "Export recorded steps to a deterministic .test.ts file", flags: [] },
  { name: "log", category: "agent", summary: "Inspect replayable event history and diffs", flags: ["--last"] },
  { name: "rewind", category: "agent", summary: "Rewind headless session to step N", flags: [] },
  { name: "reset", category: "agent", summary: "Reset headless session to fresh launch", flags: [] },
  { name: "open", category: "agent", summary: "Load a crash or run recording for replay", flags: [] },
  { name: "sync", category: "agent", summary: "Inspect sync status, cookie, outbox, rejections, and peers", flags: ["--at"] },
  { name: "offline", category: "agent", summary: "Simulate offline state", flags: [] },
  { name: "online", category: "agent", summary: "Restore online state and flush outbox", flags: [] },
  { name: "push", category: "agent", summary: "Push outbox mutations to simulated server", flags: [] },
  { name: "pull", category: "agent", summary: "Pull deltas from simulated server", flags: [] },
  { name: "reject", category: "agent", summary: "Inject server rejection on next mutator push", flags: [] },
  { name: "data", category: "agent", summary: "Inspect or edit simulated sync server collections", flags: [] },
  { name: "shot", category: "agent", summary: "Render PNG/JPEG screenshot at any tick", flags: ["--at", "--theme"] },
  { name: "clip", category: "agent", summary: "Render animated GIF across ticks", flags: ["--from", "--to", "--fps", "--theme"] },
  { name: "motion", category: "agent", summary: "Render Motion X-Ray and kinematic choreography report", flags: ["--at", "--theme", "--json"] },
  { name: "motion-gallery", category: "agent", summary: "Compare motion preset personalities", flags: ["--at", "--theme", "--json"] },
  { name: "drive", category: "drive", summary: "Control or inspect a running `doomed start`/`dev` window", flags: ["--in", "--nth", "--pace", "--revision", "--since", "--timeout", "--text", "--no-text", "--idle", "--synced", "--json"] },
];

export const KNOWN_DOOMED_COMMANDS = new Set(CLI_COMMAND_SCHEMA.map((c) => c.name));

export function listGuideTopics(): GuideTopicMeta[] {
  return GUIDE_TOPICS;
}

export function getGuideTopic(topicId: string): GuideTopicDoc | undefined {
  const meta = GUIDE_TOPICS.find((t) => t.id === topicId);
  if (!meta) return undefined;
  const fullPath = resolve(GUIDE_DIR, `${meta.id}.md`);
  if (!existsSync(fullPath)) return undefined;
  return { ...meta, content: readFileSync(fullPath, "utf8").trimEnd() };
}

export function runGuideCommand(args: string[], options: { json?: boolean; schema?: boolean } = {}): boolean {
  const topicArg = args[0];

  if (options.schema || topicArg === "schema") {
    const payload = {
      ok: true,
      command: "guide",
      mode: "schema",
      commands: CLI_COMMAND_SCHEMA,
      topics: GUIDE_TOPICS.map(({ id, title, summary }) => ({ id, title, summary })),
      next_actions: [
        { command: "doomed guide delivery --json", description: "Read signed receipt & Vein landing workflow" },
        { command: "doomed check --json", description: "Run full verification on the current app" },
      ] satisfies NextAction[],
    };
    if (options.json) {
      console.log(JSON.stringify(payload, null, 2));
    } else {
      console.log("Doomed CLI Command Schema:");
      for (const c of CLI_COMMAND_SCHEMA) {
        const flags = c.flags.length > 0 ? ` [${c.flags.join(" ")}]` : "";
        console.log(`  ${c.name.padEnd(15)} (${c.category}) ${c.summary}${flags}`);
      }
    }
    return true;
  }

  if (!topicArg || topicArg === "list") {
    const nextActions: NextAction[] = [
      { command: "doomed guide sync --json", description: "Read sync/collections/mutators/presence guide" },
      { command: "doomed guide delivery --json", description: "Read receipts, canary->lkgr channels, and Vein landing" },
      { command: "doomed guide --schema --json", description: "Inspect machine-readable command & flag schema" },
    ];
    if (options.json) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            command: "guide",
            topics: GUIDE_TOPICS.map(({ id, title, summary, file }) => ({ id, title, summary, file })),
            next_actions: nextActions,
          },
          null,
          2,
        ),
      );
    } else {
      console.log("Doomed self-teaching guide topics (run `doomed guide <topic>` or add `--json`):\n");
      for (const t of GUIDE_TOPICS) {
        console.log(`  ${t.id.padEnd(11)} ${t.title} — ${t.summary}`);
      }
      console.log("\nAlso try: doomed guide --schema --json | doomed guide all");
    }
    return true;
  }

  if (topicArg === "all") {
    const docs = GUIDE_TOPICS.map((t) => getGuideTopic(t.id)).filter((d): d is GuideTopicDoc => Boolean(d));
    if (options.json) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            command: "guide",
            topic: "all",
            topics: docs.map(({ id, title, content }) => ({ id, title, content })),
            next_actions: [{ command: "doomed check --json", description: "Verify app after reading guides" }],
          },
          null,
          2,
        ),
      );
    } else {
      console.log(docs.map((d) => d.content).join("\n\n---\n\n"));
    }
    return true;
  }

  const doc = getGuideTopic(topicArg);
  if (!doc) {
    const valid = GUIDE_TOPICS.map((t) => t.id).join(", ");
    const errPayload = {
      ok: false,
      command: "guide",
      error_code: "unknown_topic",
      message: `Unknown guide topic: ${topicArg}`,
      remediation: `Choose one of: ${valid} (or "all" / "--schema").`,
      next_actions: [
        { command: "doomed guide --json", description: "List all available guide topics" },
        { command: "doomed guide --schema --json", description: "Inspect full CLI command schema" },
      ] satisfies NextAction[],
    };
    if (options.json) console.log(JSON.stringify(errPayload, null, 2));
    else console.error(`${errPayload.message}\n${errPayload.remediation}`);
    return false;
  }

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          command: "guide",
          topic: doc.id,
          title: doc.title,
          file: doc.file,
          content: doc.content,
          next_actions: doc.nextActions,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(doc.content);
  }
  return true;
}
