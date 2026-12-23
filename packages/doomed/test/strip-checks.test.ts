import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripChecksPlugin, stripFeatureChecks } from "../cli/strip-checks";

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
