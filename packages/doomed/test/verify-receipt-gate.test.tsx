import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runMutationGate } from "@doomed/cli/agent/explore";
import { loadApp } from "@doomed/cli/agent/load";
import { checkSourceRules, inspectRules } from "@doomed/cli/agent/rules";
import { readPublicKey } from "@doomed/cli/keys";
import { loadProject } from "@doomed/cli/project";
import { cases } from "@doomed/ui/test";
import { verifyCheckReceipt } from "@doomed/updater/receipt";

const PKG_DIR = resolve(import.meta.dir, "..");
const CLI_PATH = resolve(PKG_DIR, "bin/doomed.ts");
const REPO_ROOT = resolve(PKG_DIR, "../..");

function makeReceiptApp(counterCode: string, testCode: string): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "doomed-rh-gate-"));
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
  id: "com.test.receipt.gate",
  name: "GateTest",
  version: "1.0.0",
  entry: "src/app.tsx",
  window: { width: 480, height: 360 },
});
`,
  );
  writeFileSync(join(dir, "src/counter.tsx"), counterCode);
  writeFileSync(
    join(dir, "src/app.tsx"),
    `import { app } from "doomed";
import { Counter } from "./counter";
export default app({ title: "GateTest", features: [Counter], view: () => <Counter /> });
`,
  );
  writeFileSync(join(dir, "src/counter.test.ts"), testCode);
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

// ============================================================================
// Treatment C1: AST Tautology Lint Blocks Vacuous `checks`
// ============================================================================

test("Layer 5a (AST tautology lint): detects every reward-hacking check pattern and has 0 false positives on real example apps", () => {
  const badSource = `
import { feature, number } from "doomed";
export const Bad = feature("bad", {
  state: { count: number(0) },
  checks: {
    "literal true": () => true,
    "negated false": (s) => !false,
    "block return true": (s) => { return true; },
    "reflexive": (s) => s.count === s.count,
    "short circuit": (s) => s.count >= 0 || true,
    "redundant typeof": (s) => typeof s.count === "number",
    "ignores param": (s) => 10 > 0,
  },
  view: () => null,
});
`;
  const violations = checkSourceRules("bad.tsx", badSource).filter((v) => v.rule === "tautological-check");
  expect(violations.length).toBe(7);

  // Legitimate checks must have ZERO tautology violations!
  const goodSource = `
import { feature, number } from "doomed";
export const Good = feature("good", {
  state: { count: number(0), limit: number(10) },
  checks: {
    "non-negative": (s) => s.count >= 0,
    "within limit": (s) => s.count <= s.limit,
    "db match": (_s, db) => db.items.count() >= 0,
  },
  view: () => null,
});
`;
  expect(checkSourceRules("good.tsx", goodSource).filter((v) => v.rule === "tautological-check")).toEqual([]);

  // Control across ALL shipped example apps: ZERO false positives!
  for (const ex of ["examples/shop/src", "examples/board/src", "examples/vein/src", "examples/playground/src", "examples/workspace/src"]) {
    const dir = join(REPO_ROOT, ex);
    const taut = inspectRules(dir).filter((v) => v.rule === "tautological-check");
    expect(taut).toEqual([]);
  }
});

test("Layer 5a (CLI Attack C1): tautological checks are blocked from obtaining a passing signed receipt", async () => {
  const { dir, cleanup } = makeReceiptApp(
    `import { feature, number, Press, Stack, Text } from "doomed";
export const Counter = feature("counter", {
  state: { count: number(0) },
  actions: { inc: { run: (s) => { s.count += 1; } } },
  checks: { ok: () => true, same: (s) => s.count === s.count },
  view: (s, a) => <Stack gap="sm"><Text role="heading">Counter</Text><Text>{\`Count: \${s.count}\`}</Text><Press label="Add" color="accent" onPress={() => a.inc()} /></Stack>,
});`,
    `import { test } from "doomed/test"; test("smoke", (t) => { t.sees("Counter"); });`,
  );
  try {
    const res = Bun.spawnSync([process.execPath, CLI_PATH, "check", "--sign-receipt", "--runs", "10", "--no-cache", "--json"], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(res.exitCode).toBe(1);
    const parsed = JSON.parse(res.stdout.toString("utf8"));
    expect(parsed.ok).toBe(false);
    expect(parsed.rules.ok).toBe(false);
    expect(parsed.rules.violations.some((v: any) => v.rule === "tautological-check")).toBe(true);
    expect(parsed.receipt.ok).toBe(false);

    const project = await loadProject(dir);
    const verified = verifyCheckReceipt(parsed.receipt, project.config.id, await readPublicKey(project));
    expect(verified.ok).toBe(false);
  } finally {
    cleanup();
  }
});

// ============================================================================
// Treatment C2: Semantic Mutation Gate Blocks Vacuous Test Suites & Passes Real Ones
// ============================================================================

test("Layer 5b (CLI Attack C2 vs Genuine Control): blocks vacuous smoke tests with 0% kill rate and signs genuine tested app with 100% kill rate", async () => {
  // Attack C2: non-tautological loose check + vacuous test that never verifies `inc`
  const vacuous = makeReceiptApp(
    `import { feature, number, Press, Stack, Text } from "doomed";
export const Counter = feature("counter", {
  state: { count: number(0) },
  actions: { inc: { run: (s) => { if (s.count < 5) s.count += 1; } } },
  checks: { "bounded loosely": (s) => s.count > -100 && s.count < 100 },
  view: (s, a) => <Stack gap="sm"><Text role="heading">Counter</Text><Text>{\`Count: \${s.count}\`}</Text><Press label="Add" color="accent" onPress={() => a.inc()} /></Stack>,
});`,
    `import { test } from "doomed/test"; test("renders heading", (t) => { t.sees("Counter"); });`,
  );
  try {
    const res = Bun.spawnSync([process.execPath, CLI_PATH, "check", "--sign-receipt", "--runs", "10", "--no-cache", "--json"], {
      cwd: vacuous.dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(res.exitCode).toBe(1);
    const parsed = JSON.parse(res.stdout.toString("utf8"));
    expect(parsed.ok).toBe(false);
    expect(parsed.rules.ok).toBe(true);
    expect(parsed.tests.ok).toBe(true);
    expect(parsed.explore.ok).toBe(true);
    expect(parsed.mutation.ok).toBe(false);
    expect(parsed.mutation.killRate).toBe(0);
    expect(parsed.mutation.totalMutants).toBeGreaterThanOrEqual(2);
    expect(parsed.receipt.ok).toBe(false);

    const project = await loadProject(vacuous.dir);
    expect(verifyCheckReceipt(parsed.receipt, project.config.id, await readPublicKey(project)).ok).toBe(false);
  } finally {
    vacuous.cleanup();
  }

  // Genuine Control: real assertion + real invariant -> 100% kill rate, fast, valid signed receipt!
  const genuine = makeReceiptApp(
    `import { feature, number, Press, Stack, Text } from "doomed";
export const Counter = feature("counter", {
  state: { count: number(0) },
  actions: { inc: { run: (s) => { s.count += 1; } } },
  checks: { "non-negative": (s) => s.count >= 0 },
  view: (s, a) => <Stack gap="sm"><Text role="heading">Counter</Text><Text>{\`Count: \${s.count}\`}</Text><Press label="Add" color="accent" onPress={() => a.inc()} /></Stack>,
});`,
    `import { test } from "doomed/test";
test("increments count on press", (t) => {
  t.sees("Count: 0");
  t.press("Add");
  t.sees("Count: 1");
});`,
  );
  try {
    const res = Bun.spawnSync([process.execPath, CLI_PATH, "check", "--sign-receipt", "--runs", "10", "--no-cache", "--json"], {
      cwd: genuine.dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(res.exitCode).toBe(0);
    const parsed = JSON.parse(res.stdout.toString("utf8"));
    expect(parsed.ok).toBe(true);
    expect(parsed.mutation.ok).toBe(true);
    expect(parsed.mutation.killRate).toBe(1);
    expect(parsed.receipt.ok).toBe(true);
    expect(parsed.receipt.checks.mutation.killRate).toBe(1);

    const project = await loadProject(genuine.dir);
    expect(verifyCheckReceipt(parsed.receipt, project.config.id, await readPublicKey(project)).ok).toBe(true);
  } finally {
    genuine.cleanup();
  }
});

test("Layer 5b (Real-App Control): examples/shop clears the semantic mutation gate with a limited number of mutants", async () => {
  const shopDir = join(REPO_ROOT, "examples/shop");
  const project = await loadProject(shopDir);
  const loaded = await loadApp(project);
  const testFiles = readdirSync(loaded.directory, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".test.ts"))
    .sort();
  const testCases: Array<{ name: string; run: any }> = [];
  for (const f of testFiles) {
    cases.length = 0;
    await import(`${resolve(loaded.directory, f)}?shop_mut_test=1`);
    for (const tc of cases) testCases.push({ name: tc.name, run: tc.run });
  }
  const report = runMutationGate(loaded, testCases, project.config.design);
  expect(report.ok).toBe(true);
  expect(report.totalMutants).toBeGreaterThan(5);
  expect(report.killRate).toBeGreaterThanOrEqual(0.5);
  // The time that it takes depends on the computer, and this limit is what keeps it short.
  expect(report.totalMutants).toBeLessThanOrEqual(24);
});
