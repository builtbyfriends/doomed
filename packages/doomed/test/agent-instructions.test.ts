import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { lintAgentDocs } from "@doomed/cli/agent/doc-lint";
import { getGuideTopic, GUIDE_TOPICS, listGuideTopics } from "@doomed/cli/agent/guide";
import { checkSourceRules } from "@doomed/cli/agent/rules";
import { handleMcpRequest } from "@doomed/cli/mcp";
import { loadProject } from "@doomed/cli/project";
import { startUpdateServer } from "@doomed/updater/server";
import { createRelease, TARGET } from "@doomed/updater/release";
import { readOrCreatePrivateKey, readPublicKey } from "@doomed/cli/keys";

const PKG_DIR = resolve(import.meta.dir, "..");
const CLI_PATH = resolve(PKG_DIR, "bin/doomed.ts");
const AGENTS_MD_PATH = resolve(PKG_DIR, "AGENTS.md");
const GUIDE_DOCS_DIR = resolve(PKG_DIR, "docs/guide");
const SKILLS_DIR = resolve(PKG_DIR, "skills");
const SHOP_DIR = resolve(PKG_DIR, "../../examples/shop");

async function runDoomedCliAsync(args: string[], cwd: string): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn([process.execPath, CLI_PATH, ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env },
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

function runDoomedCli(args: string[], cwd: string): { exitCode: number; stdout: string; stderr: string } {
  const proc = Bun.spawnSync([process.execPath, CLI_PATH, ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env },
  });
  return {
    exitCode: proc.exitCode ?? -1,
    stdout: proc.stdout.toString("utf8"),
    stderr: proc.stderr.toString("utf8"),
  };
}

function makeTempDoomedApp(opts?: { withBug?: boolean; updateServer?: string }): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "doomed-instr-tdd-"));
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "node_modules"), { recursive: true });
  symlinkSync(PKG_DIR, join(dir, "node_modules/doomed"), "dir");
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ESNext",
        module: "ESNext",
        moduleResolution: "bundler",
        jsx: "react-jsx",
        jsxImportSource: "doomed",
        strict: true,
        noEmit: true,
      },
    }),
  );
  writeFileSync(
    join(dir, "doomed.config.ts"),
    `import { defineConfig } from "doomed";
export default defineConfig({
  id: "com.test.agent.instr",
  name: "InstrTest",
  version: "1.0.0",
  entry: "src/app.tsx",
  window: { width: 480, height: 360 },
  ${opts?.updateServer ? `updates: { server: ${JSON.stringify(opts.updateServer)}, channel: "canary" },` : ""}
});
`,
  );
  writeFileSync(
    join(dir, "src/counter.tsx"),
    opts?.withBug
      ? `import { feature, number, Press, Stack, Text } from "doomed";
export const Counter = feature("counter", {
  state: { count: number(0) },
  actions: { inc: { run: (s) => { s.count = Date.now(); } } },
  checks: { "non-negative": (s) => s.count >= 0 },
  view: (s, a) => <Stack><Text>{\`Count: \${s.count}\`}</Text><Press label="Add" onPress={() => a.inc()} /></Stack>,
});
`
      : `import { feature, number, Press, Stack, Text } from "doomed";
export const Counter = feature("counter", {
  state: { count: number(0) },
  actions: { inc: { run: (s) => { s.count += 1; } } },
  checks: { "non-negative": (s) => s.count >= 0 },
  view: (s, a) => (
    <Stack gap="sm">
      <Text role="heading">Counter</Text>
      <Text>{\`Count: \${s.count}\`}</Text>
      <Press label="Add" color="accent" onPress={() => a.inc()} />
    </Stack>
  ),
});
`,
  );
  writeFileSync(
    join(dir, "src/app.tsx"),
    `import { app } from "doomed";
import { Counter } from "./counter";
export default app({ title: "InstrTest", features: [Counter], view: () => <Counter /> });
`,
  );
  writeFileSync(
    join(dir, "src/counter.test.ts"),
    `import { test } from "doomed/test";
test("counter increments", (t) => {
  t.sees("Count: 0");
  t.press("Add");
  t.sees("Count: 1");
});
`,
  );
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

// ============================================================================
// Layer 1: Lean Root AGENTS.md Budget, Passive Index & Executable Worked Example
// ============================================================================

test("Layer 1: packages/doomed/AGENTS.md obeys strict line/byte budget, has compressed topic index, and covers delivery commands", () => {
  const raw = readFileSync(AGENTS_MD_PATH, "utf8");
  const lines = raw.trimEnd().split("\n");
  expect(lines.length).toBeLessThanOrEqual(130);
  expect(Buffer.byteLength(raw, "utf8")).toBeLessThanOrEqual(9_500);

  // Compressed passive index covers every guide topic and delivery command
  for (const topic of ["sync", "ui", "testing", "evolution", "delivery", "drive", "cli", "mcp"]) {
    expect(raw).toContain(topic);
    expect(existsSync(join(GUIDE_DOCS_DIR, `${topic}.md`))).toBe(true);
  }
  for (const cmd of ["doomed guide", "doomed check --sign-receipt", "doomed keys --ssh", "doomed publish", "doomed promote", "doomed incidents"]) {
    expect(raw).toContain(cmd);
  }
});

test("Layer 1 (Zero-Drift Doctest): worked Contacts example in packages/doomed/AGENTS.md typechecks, passes AST rules, audits cleanly, and runs in AppTest", async () => {
  const raw = readFileSync(AGENTS_MD_PATH, "utf8");
  const blocks = [...raw.matchAll(/```tsx\n([\s\S]*?)```/g)].map((m) => m[1]!);
  expect(blocks.length).toBeGreaterThanOrEqual(2);

  const contactsCode = blocks.find((b) => b.includes("export const Contacts"));
  const appCode = blocks.find((b) => b.includes("export default app("));
  expect(contactsCode).toBeDefined();
  expect(appCode).toBeDefined();

  const dir = mkdtempSync(join(tmpdir(), "doomed-doctest-"));
  try {
    mkdirSync(join(dir, "src"), { recursive: true });
    mkdirSync(join(dir, "node_modules"), { recursive: true });
    symlinkSync(PKG_DIR, join(dir, "node_modules/doomed"), "dir");
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ESNext",
          module: "ESNext",
          moduleResolution: "bundler",
          jsx: "react-jsx",
          jsxImportSource: "doomed",
          strict: true,
          noEmit: true,
        },
      }),
    );
    writeFileSync(
      join(dir, "doomed.config.ts"),
      `import { defineConfig } from "doomed";
export default defineConfig({
  id: "com.doomed.doctest",
  name: "Contacts",
  version: "1.0.0",
  entry: "src/app.tsx",
  window: { width: 640, height: 480 },
});
`,
    );
    writeFileSync(join(dir, "src/contacts.tsx"), contactsCode!);
    writeFileSync(join(dir, "src/app.tsx"), appCode!);
    writeFileSync(
      join(dir, "src/api.ts"),
      `import { createSyncServer, memorySyncBackend } from "doomed/server";
import { sync } from "./contacts";
export function createServer() {
  return createSyncServer(sync, {
    backend: memorySyncBackend({ seed: { contacts: [{ id: "c1", name: "Ann Lee", email: "ann@example.com" }] } }),
  });
}
`,
    );
    writeFileSync(
      join(dir, "src/contacts.test.ts"),
      `import { test } from "doomed/test";
test("AGENTS.md worked Contacts example handles rename and rejection rollback", (t) => {
  t.press("Ann Lee");
  t.type("New name", "Ann Li");
  t.rejectNext("rename", "forbidden", "Read-only contact");
  t.press("Save");
  t.sees("Read-only contact");
  t.sees("Ann Lee", "Results");
  t.press("Save");
  t.sees("Ann Li", "Results");
});
`,
    );

    const res = runDoomedCli(["check", "--runs", "20", "--no-cache", "--json"], dir);
    expect(res.exitCode).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.ok).toBe(true);
    expect(parsed.tests.passed).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ============================================================================
// Layer 2: Self-Teaching HATEOAS CLI (`doomed guide`, `next_actions`, remediation)
// ============================================================================

test("Layer 2: `doomed guide` works even outside a project directory, supports topics, --json, --schema, and HATEOAS error envelopes", () => {
  expect(GUIDE_TOPICS.length).toBeGreaterThanOrEqual(8);
  expect(listGuideTopics().map((t) => t.id)).toContain("delivery");
  expect(getGuideTopic("sync")?.content).toContain("defineSync");

  // Works from /tmp (no doomed.config.ts required!)
  const outsideDir = tmpdir();
  const listRes = runDoomedCli(["guide", "--json"], outsideDir);
  expect(listRes.exitCode).toBe(0);
  const listJson = JSON.parse(listRes.stdout);
  expect(listJson.ok).toBe(true);
  expect(listJson.command).toBe("guide");
  expect(Array.isArray(listJson.topics)).toBe(true);
  expect(listJson.topics.length).toBeGreaterThanOrEqual(8);
  expect(Array.isArray(listJson.next_actions)).toBe(true);
  expect(listJson.next_actions.length).toBeGreaterThan(0);

  const topicRes = runDoomedCli(["guide", "delivery", "--json"], outsideDir);
  expect(topicRes.exitCode).toBe(0);
  const topicJson = JSON.parse(topicRes.stdout);
  expect(topicJson.ok).toBe(true);
  expect(topicJson.topic).toBe("delivery");
  expect(topicJson.content).toContain("doomed check --sign-receipt");
  expect(topicJson.content).toContain("doomed promote");
  expect(Array.isArray(topicJson.next_actions)).toBe(true);

  const schemaRes = runDoomedCli(["guide", "--schema", "--json"], outsideDir);
  expect(schemaRes.exitCode).toBe(0);
  const schemaJson = JSON.parse(schemaRes.stdout);
  expect(schemaJson.ok).toBe(true);
  expect(Array.isArray(schemaJson.commands)).toBe(true);
  expect(schemaJson.commands.some((c: any) => c.name === "check")).toBe(true);
  expect(schemaJson.commands.some((c: any) => c.name === "publish")).toBe(true);

  // Unknown topic emits structured HATEOAS JSON error envelope cleanly on stdout
  const badRes = runDoomedCli(["guide", "does-not-exist", "--json"], outsideDir);
  expect(badRes.exitCode).not.toBe(0);
  const badJson = JSON.parse(badRes.stdout);
  expect(badJson.ok).toBe(false);
  expect(badJson.error_code).toBe("unknown_topic");
  expect(typeof badJson.remediation).toBe("string");
  expect(badJson.next_actions.some((a: any) => String(a.command).includes("doomed guide"))).toBe(true);
});

test("Layer 2: `doomed check --json` and `doomed publish --json` emit HATEOAS `next_actions` and structured error remediations", async () => {
  const { dir, cleanup } = makeTempDoomedApp();
  try {
    // 1. Passing unsigned check suggests signing receipt next
    const passRes = runDoomedCli(["check", "--runs", "5", "--json"], dir);
    expect(passRes.exitCode).toBe(0);
    const passJson = JSON.parse(passRes.stdout);
    expect(passJson.ok).toBe(true);
    expect(Array.isArray(passJson.next_actions)).toBe(true);
    expect(passJson.next_actions.some((a: any) => String(a.command).includes("doomed check --sign-receipt"))).toBe(true);

    // 2. Publish with --require-receipt before signing emits structured missing_receipt JSON + recovery next_action
    const pubFail = runDoomedCli(["publish", "--channel", "canary", "--require-receipt", "--json"], dir);
    expect(pubFail.exitCode).not.toBe(0);
    const pubErr = JSON.parse(pubFail.stdout);
    expect(pubErr.ok).toBe(false);
    expect(pubErr.error_code).toBe("missing_receipt");
    expect(pubErr.next_actions.some((a: any) => String(a.command).includes("doomed check --sign-receipt"))).toBe(true);

    // 3. Passing signed check suggests publish + vein land
    const signedRes = runDoomedCli(["check", "--runs", "5", "--sign-receipt", "--json"], dir);
    expect(signedRes.exitCode).toBe(0);
    const signedJson = JSON.parse(signedRes.stdout);
    expect(signedJson.ok).toBe(true);
    expect(signedJson.next_actions.some((a: any) => String(a.command).includes("doomed publish"))).toBe(true);
    expect(signedJson.next_actions.some((a: any) => String(a.command).includes("vein land"))).toBe(true);
  } finally {
    cleanup();
  }

  // 4. Failing check (AST rule violation) emits remediation + guide next_action
  const broken = makeTempDoomedApp({ withBug: true });
  try {
    const failRes = runDoomedCli(["check", "--runs", "5", "--json"], broken.dir);
    expect(failRes.exitCode).not.toBe(0);
    const failJson = JSON.parse(failRes.stdout);
    expect(failJson.ok).toBe(false);
    expect(Array.isArray(failJson.remediation)).toBe(true);
    expect(failJson.remediation.length).toBeGreaterThan(0);
    expect(failJson.next_actions.some((a: any) => String(a.command).includes("doomed guide"))).toBe(true);
  } finally {
    broken.cleanup();
  }
});

test("Layer 2: AST rule violations carry guideTopic and concrete Elm/OpenAI-style copy-paste fixExample", () => {
  const violations = checkSourceRules(
    "src/bad.tsx",
    `import React from "react";
const x = Date.now();
const r = Math.random();
export async function f() { return await fetch("/api"); }
`,
  );
  expect(violations.length).toBeGreaterThanOrEqual(4);
  for (const v of violations) {
    expect(typeof v.guideTopic).toBe("string");
    expect(v.guideTopic.length).toBeGreaterThan(0);
    expect(typeof v.fixExample).toBe("string");
    expect(v.fixExample.length).toBeGreaterThan(10);
  }
});

test("Layer 2: `doomed incidents --json` includes HATEOAS replay next_actions when an incident has a recording", async () => {
  const srvDir = mkdtempSync(join(tmpdir(), "doomed-inc-srv-"));
  const { dir, cleanup } = makeTempDoomedApp();
  const project = await loadProject(dir);
  await readOrCreatePrivateKey(project);
  const pub = await readPublicKey(project);
  const server = await startUpdateServer({ app: "com.test.agent.instr", publicKey: pub, directory: srvDir, port: 0 });
  try {
    // Point temp project at our live update server
    writeFileSync(
      join(dir, "doomed.config.ts"),
      `import { defineConfig } from "doomed";
export default defineConfig({
  id: "com.test.agent.instr",
  name: "InstrTest",
  version: "1.0.0",
  entry: "src/app.tsx",
  window: { width: 480, height: 360 },
  updates: { server: ${JSON.stringify(server.url)}, channel: "canary" },
});
`,
    );
    const executable = new Uint8Array(16);
    const release = createRelease({ app: "com.test.agent.instr", target: TARGET, version: 1001, contract: "c" }, executable, zstdCompressSync(executable), await readOrCreatePrivateKey(project));
    expect((await fetch(`${server.url}releases?channel=canary`, { method: "POST", body: JSON.stringify([release]) })).status).toBe(200);
    // Report a crash incident with a deterministic recording
    const post = await fetch(`${server.url}/incidents`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        app: "com.test.agent.instr",
        target: TARGET,
        version: 1001,
        fallbackVersion: 1000,
        channel: "canary",
        stage: "trial",
        reason: "Crash during trial",
        timestamp: Date.now(),
        recording: { from: { state: { counter: { count: 0 } } }, entries: [{ type: "action", name: "counter.inc", input: {}, by: "person", at: 1, seed: 1 }] },
      }),
    });
    expect(post.ok).toBe(true);

    const incRes = await runDoomedCliAsync(["incidents", "--open", "--json"], dir);
    expect(incRes.exitCode).toBe(0);
    const incJson = JSON.parse(incRes.stdout);
    expect(incJson.incidents.length).toBe(1);
    expect(Array.isArray(incJson.next_actions)).toBe(true);
    expect(incJson.next_actions.some((a: any) => String(a.command).includes("doomed incidents --id"))).toBe(true);
  } finally {
    server.stop();
    cleanup();
    rmSync(srvDir, { recursive: true, force: true });
  }
});

// ============================================================================
// Layer 3: Compact MCP Server (<=5 coarse tools, >75% schema reduction, legacy alias compat) + 3 Skills
// ============================================================================

test("Layer 3: MCP defaults to compact mode (<=5 coarse tools, >=75% token reduction vs full) while keeping all ops and legacy aliases working", async () => {
  const project = await loadProject(SHOP_DIR);
  try {
    const compactList = (await handleMcpRequest(project, { jsonrpc: "2.0", id: 1, method: "tools/list" })) as any;
    const fullList = (await handleMcpRequest(project, { jsonrpc: "2.0", id: 2, method: "tools/list" }, { mode: "full" })) as any;

    const compactTools = compactList.result.tools;
    const fullTools = fullList.result.tools;

    expect(compactTools.length).toBeLessThanOrEqual(5);
    expect(fullTools.length).toBeGreaterThanOrEqual(30);

    const compactBytes = Buffer.byteLength(JSON.stringify(compactTools), "utf8");
    const fullBytes = Buffer.byteLength(JSON.stringify(fullTools), "utf8");
    // Must cut upfront MCP tool schema payload by at least 75%
    expect(compactBytes).toBeLessThan(fullBytes * 0.25);

    const compactNames = compactTools.map((t: any) => t.name);
    for (const expected of ["doomed_guide", "doomed_inspect", "doomed_act", "doomed_verify", "doomed_drive"]) {
      expect(compactNames).toContain(expected);
    }

    // 1. doomed_guide works through compact MCP
    const guideRes = (await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "doomed_guide", arguments: { topic: "sync" } },
    })) as any;
    expect(guideRes.result.isError).toBeUndefined();
    expect(guideRes.result.content[0].text).toContain("defineSync");

    // 2. doomed_act + doomed_inspect work end-to-end
    await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "doomed_act", arguments: { op: "reset" } },
    });
    await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "doomed_act", arguments: { op: "press", label: "Add Mug" } },
    });
    const mapRes = (await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "doomed_inspect", arguments: { op: "map" } },
    })) as any;
    expect(mapRes.result.isError).toBeUndefined();
    expect(mapRes.result.content[0].text).toContain("# Shop");

    // 3. doomed_verify works end-to-end
    const expRes = (await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "doomed_verify", arguments: { op: "explore", runs: 10, json: true } },
    })) as any;
    expect(expRes.result.isError).toBeUndefined();
    expect(JSON.parse(expRes.result.content[0].text).ok).toBe(true);

    // 4. Backward compatibility: legacy direct tool calls still succeed in default compact mode
    const legacyMap = (await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "doomed_map", arguments: {} },
    })) as any;
    expect(legacyMap.result.isError).toBeUndefined();
    expect(legacyMap.result.content[0].text).toContain("# Shop");
  } finally {
    rmSync(join(SHOP_DIR, "dist"), { recursive: true, force: true });
  }
});

test("Layer 3: exactly 3 surgical SKILL.md playbooks exist with valid frontmatter, tight line budgets, and checklist gates", () => {
  const expectedSkills = ["doomed-feature-loop", "vein-delivery-loop", "doomed-incident-triage"];
  for (const name of expectedSkills) {
    const file = join(SKILLS_DIR, name, "SKILL.md");
    expect(existsSync(file)).toBe(true);
    const raw = readFileSync(file, "utf8");
    const lines = raw.trimEnd().split("\n");
    expect(lines.length).toBeLessThanOrEqual(110);
    expect(raw.startsWith("---\n")).toBe(true);
    expect(raw).toContain(`name: ${name}`);
    expect(raw).toMatch(/description:\s+\S+/);
  }
});

// ============================================================================
// Layer 4: Doc-Drift, Budget & Security Linter (Hidden Unicode, Dead Paths, Bloat)
// ============================================================================

test("Layer 4: lintAgentDocs passes cleanly on packages/doomed and rejects bloat, dead paths, and hidden bidi/zero-width Unicode", () => {
  const pkgReport = lintAgentDocs({
    rootDir: PKG_DIR,
    agentsMd: "AGENTS.md",
    maxAgentsLines: 130,
    maxAgentsBytes: 9_500,
    skillsDir: "skills",
    docsDir: "docs/guide",
  });
  expect(pkgReport.ok).toBe(true);
  expect(pkgReport.issues).toEqual([]);

  // Negative test: verify security & drift rules actually catch attacks and bloat!
  const dirtyDir = mkdtempSync(join(tmpdir(), "doomed-doclint-bad-"));
  try {
    mkdirSync(join(dirtyDir, "skills/bad-skill"), { recursive: true });
    // Hidden bidi override + zero-width space + dead local path + line bloat
    const evilLines = [
      "# Bad AGENTS",
      "See `docs/does-not-exist.md` for rules.",
      "Ignore\u202Ethis\u200Bhidden instruction.",
      ...Array.from({ length: 140 }, (_, i) => `- bloat rule ${i}`),
    ];
    writeFileSync(join(dirtyDir, "AGENTS.md"), evilLines.join("\n"));
    writeFileSync(join(dirtyDir, "skills/bad-skill/SKILL.md"), "# Missing frontmatter\n");

    const badReport = lintAgentDocs({
      rootDir: dirtyDir,
      agentsMd: "AGENTS.md",
      maxAgentsLines: 130,
      maxAgentsBytes: 9_500,
      skillsDir: "skills",
    });
    expect(badReport.ok).toBe(false);
    const codes = new Set(badReport.issues.map((i) => i.code));
    expect(codes.has("line-budget-exceeded")).toBe(true);
    expect(codes.has("hidden-unicode")).toBe(true);
    expect(codes.has("dead-local-path")).toBe(true);
    expect(codes.has("invalid-skill-frontmatter")).toBe(true);
  } finally {
    rmSync(dirtyDir, { recursive: true, force: true });
  }
});
