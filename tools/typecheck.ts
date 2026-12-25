#!/usr/bin/env bun
// Runs TypeScript type-checking across every workspace package in DAG order.
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const PACKAGES = ["protocol", "window", "sync", "ui", "updater", "web", "cli", "doomed", "code"] as const;
const TSC = resolve(Bun.resolveSync("typescript/package.json", ROOT), "..", "bin", "tsc");

let failed = false;
for (const pkg of PACKAGES) {
  const dir = resolve(ROOT, "packages", pkg);
  const proc = Bun.spawn([process.execPath, TSC, "--noEmit", "-p", resolve(dir, "tsconfig.json")], {
    cwd: dir,
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await proc.exited;
  if (code !== 0) {
    console.error(`typecheck failed: packages/${pkg}`);
    failed = true;
  } else {
    console.log(`typecheck ok: packages/${pkg}`);
  }
}

if (failed) process.exit(1);
