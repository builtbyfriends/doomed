import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { checkRepoStructure } from "../../../tools/check-structure";

const REPO_ROOT = resolve(import.meta.dir, "../../..");

test("repo structure obeys folder-shape rules and tools/docs-budget.tsv caps", () => {
  const report = checkRepoStructure({ rootDir: REPO_ROOT });
  expect(report.issues).toEqual([]);
  expect(report.warnings).toEqual([]);
  expect(report.ok).toBe(true);
  expect(report.stats.maxBreadth).toBeLessThanOrEqual(25);
  expect(report.stats.docsBudgeted).toBeGreaterThanOrEqual(20);
});

test("docs/features.md lists only commands that exist", async () => {
  const usage = await Bun.$`${process.execPath} ${join(REPO_ROOT, "packages/doomed/bin/doomed.ts")}`.quiet().nothrow();
  const known = `${usage.stdout}${usage.stderr}`;
  const features = await Bun.file(join(REPO_ROOT, "docs/features.md")).text();
  const listed = [...features.slice(features.indexOf("## Agent tools")).matchAll(/^\| `([a-z-]+)[^`]*` \|/gm)].map(([, name]) => name!);
  expect(listed.length).toBeGreaterThan(40);
  expect(listed.filter((name) => !new RegExp(`\\b${name}\\b`).test(known))).toEqual([]);
});

test("the README installs this package, not the one with the same name on npm", async () => {
  const readme = await Bun.file(join(REPO_ROOT, "README.md")).text();
  const [, path] = readme.match(/^bun add \.\.\/doomed\/(\S+)$/m) ?? [];
  expect(await Bun.file(join(REPO_ROOT, path ?? "", "package.json")).json()).toMatchObject({ name: "doomed", bin: { doomed: "./bin/doomed.ts" } });
});

test("checkRepoStructure catches prefix clusters, stutter, catch-all dirs, breadth overflow, doc bloat, and broken links", () => {
  const dir = mkdtempSync(join(tmpdir(), "doomed-structure-"));
  try {
    mkdirSync(join(dir, "src/helpers"), { recursive: true });
    mkdirSync(join(dir, "src/foo"), { recursive: true });
    mkdirSync(join(dir, "tools"), { recursive: true });

    // Stutter: src/foo/foo.ts
    writeFileSync(join(dir, "src/foo/foo.ts"), "export const x = 1;\n");
    // Prefix cluster: bar.ts + 2 bar-*.ts
    writeFileSync(join(dir, "src/bar.ts"), "export const b = 1;\n");
    writeFileSync(join(dir, "src/bar-one.ts"), "export const b1 = 1;\n");
    writeFileSync(join(dir, "src/bar-two.ts"), "export const b2 = 1;\n");
    // Budget violation + broken markdown link
    writeFileSync(join(dir, "AGENTS.md"), "# Huge\nSee [missing](docs/nope.md).\n" + "x".repeat(200));
    writeFileSync(join(dir, "tools/docs-budget.tsv"), "AGENTS.md\t100\n");

    const report = checkRepoStructure({
      rootDir: dir,
      sourceRoots: ["src"],
      budgetFile: "tools/docs-budget.tsv",
      breadthWarn: 1,
      breadthFail: 2,
    });
    expect(report.ok).toBe(false);
    const codes = new Set(report.issues.map((i) => i.code));
    expect(codes.has("catch-all-folder")).toBe(true);
    expect(codes.has("folder-stutter")).toBe(true);
    expect(codes.has("prefix-cluster")).toBe(true);
    expect(codes.has("breadth-exceeded")).toBe(true);
    expect(codes.has("doc-budget-exceeded")).toBe(true);
    expect(codes.has("broken-markdown-link")).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
