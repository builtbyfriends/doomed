import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripChecksPlugin, stripFeatureChecks } from "@doomed/cli/strip-checks";

test("stripFeatureChecks removes checks objects including nested braces, strings, and comments", () => {
  const source = `
import { feature, number } from "doomed";
export const Cart = feature("cart", {
  state: { count: number() },
  actions: { add: { run: (s) => { s.count++; } } },
  checks: {
    "never negative {with braces}": (s) => {
      // comment with }
      const note = \`value \${s.count}\`;
      return s.count >= 0 && note.length > 0;
    },
  },
  view: () => null,
});
const unrelated = { checks: 42 };
`;
  const stripped = stripFeatureChecks(source);
  expect(stripped).toContain("checks: undefined");
  expect(stripped).not.toContain("never negative {with braces}");
  expect(stripped).toContain("const unrelated = { checks: 42 };");
  expect(stripped).toContain("view: () => null");
});

test("stripChecksPlugin eliminates check strings and code from bundled output", async () => {
  const dir = mkdtempSync(join(tmpdir(), "doomed-strip-test-"));
  try {
    const file = join(dir, "app.ts");
    writeFileSync(
      file,
      `
export const Demo = {
  feature: "demo",
  definition: {
    state: {},
    checks: { "SECRET_INVARIANT_STRING": () => false },
    actions: {},
    view: () => null,
  },
};
`,
    );
    const res = await Bun.build({
      entrypoints: [file],
      target: "bun",
      plugins: [stripChecksPlugin(dir)],
    });
    expect(res.success).toBe(true);
    const out = await res.outputs[0]!.text();
    expect(out).not.toContain("SECRET_INVARIANT_STRING");
    expect(out).toContain("checks: undefined");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("stripFeatureChecks preserves non-feature objects, TypeScript types, and destructuring named checks", () => {
  const source = `
import { feature, number } from "doomed";

type Report = {
  ok: boolean,
  checks: { lint: boolean; types: boolean };
};

export function summarize(report: Report) {
  const { ok, checks: { lint } } = report;
  const fallback = { ok, checks: { lint: true, types: true } };
  return { lint, fallback };
}

export const Counter = feature("counter", {
  state: { count: number() },
  actions: {},
  checks: { "COUNTER_INVARIANT": (s) => s.count >= 0 },
  view: () => null,
});
`;
  const stripped = stripFeatureChecks(source);
  expect(stripped).not.toContain("COUNTER_INVARIANT");
  expect(stripped).toContain("checks: { lint: boolean; types: boolean };");
  expect(stripped).toContain("const { ok, checks: { lint } } = report;");
  expect(stripped).toContain("const fallback = { ok, checks: { lint: true, types: true } };");
});

test("stripFeatureChecks handles regex literals, JSX apostrophes, and comments before checks", () => {
  const source = `
import { feature, Text, text } from "doomed";

export const Notes = feature("notes", {
  state: { body: text() },
  actions: {},
  // Invariants stripped in production builds
  checks: {
    "no closing brace": (s) => !/}/.test(s.body) && !/['"]/.test(s.body),
  },
  view: () => <Text>Don't forget to save</Text>,
});

export const Second = feature("second", {
  state: { body: text() },
  actions: {},
  /* block comment */
  checks: {
    "SECOND_INVARIANT": (s) => s.body.length >= 0,
  },
  view: () => <Text>It's ready</Text>,
});
`;
  const stripped = stripFeatureChecks(source);
  expect(stripped).not.toContain("no closing brace");
  expect(stripped).not.toContain("SECOND_INVARIANT");
  expect(stripped).toContain("<Text>Don't forget to save</Text>");
  expect(stripped).toContain("<Text>It's ready</Text>");
});

test("stripChecksPlugin does not strip files in sibling directories sharing rootDir prefix", async () => {
  const base = mkdtempSync(join(tmpdir(), "doomed-strip-prefix-"));
  const rootDir = join(base, "app");
  const siblingDir = join(base, "app-sibling");
  try {
    await Bun.write(
      join(rootDir, "main.ts"),
      `import { ext } from "../app-sibling/lib";\nexport const x = ext;\n`,
    );
    await Bun.write(
      join(siblingDir, "lib.ts"),
      `export const ext = { feature: "external", checks: { KEEP_ME: () => true } };\n`,
    );
    const res = await Bun.build({
      entrypoints: [join(rootDir, "main.ts")],
      target: "bun",
      plugins: [stripChecksPlugin(rootDir)],
    });
    expect(res.success).toBe(true);
    const out = await res.outputs[0]!.text();
    expect(out).toContain("KEEP_ME");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
