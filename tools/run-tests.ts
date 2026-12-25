// Tiered test runner separating pure headless suites from OS-window / native-FFI / AOT-binary suites.
//   bun tools/run-tests.ts headless   -> all zero-window, zero-FFI suites (fast inner loop)
//   bun tools/run-tests.ts window     -> OS-window, macOS native FFI, and compiled-binary suites
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const PKG_DIR = join(ROOT, "packages", "doomed");
const TEST_DIR = join(PKG_DIR, "test");

/** Suites that launch real OS windows, exercise macOS native FFI/Metal/AppKit, or compile standalone AOT binaries. */
export const WINDOW_AND_NATIVE_SUITES = new Set([
  // Real native OS window suites
  "window.test.ts",
  "system-window.test.ts",
  "whole-app.test.ts",
  "updates.test.ts",
  "install.test.ts",
  // macOS GPU / CoreText / AppKit / CoreGraphics native FFI suites
  "gpu.test.ts",
  "text.test.ts",
  "macos-native.test.tsx",
  // Slow standalone AOT compiled-binary suites (no window, but compiles full executables)
  "compiled-binary.test.ts",
  "delivery-pipeline.test.tsx",
]);

const mode = process.argv[2] ?? "headless";
if (mode !== "headless" && mode !== "window") {
  console.error(`Usage: bun tools/run-tests.ts <headless|window> [extra bun test args...]`);
  process.exit(1);
}

const allTests = readdirSync(TEST_DIR)
  .filter((name) => /\.test\.tsx?$/.test(name))
  .sort();

const selected =
  mode === "headless"
    ? allTests.filter((name) => !WINDOW_AND_NATIVE_SUITES.has(name))
    : allTests.filter((name) => WINDOW_AND_NATIVE_SUITES.has(name));

const extraArgs = process.argv.slice(3);
console.log(`Running ${selected.length} ${mode} test suite(s)...`);

const proc = Bun.spawn([process.execPath, "test", ...selected.map((f) => join("test", f)), ...extraArgs], {
  cwd: PKG_DIR,
  stdout: "inherit",
  stderr: "inherit",
  stdin: "inherit",
});
const code = await proc.exited;
process.exit(code);
