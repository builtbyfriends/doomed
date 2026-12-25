// Child app-process entrypoint for `doomed dev`.
// Runs the project's TypeScript/TSX entry directly under Bun (zero AOT compile), preserving the
// exact same IPC + shared-memory + SQLite WAL protocol used by production hot-swaps.
import { pathToFileURL } from "node:url";
import { runProgram } from "@doomed/ui/program";
import type { AppOptions } from "@doomed/ui/start";

const entryPath = process.env.DOOMED_DEV_ENTRY;
const optionsRaw = process.env.DOOMED_DEV_OPTIONS;
delete process.env.DOOMED_DEV_ENTRY;
delete process.env.DOOMED_DEV_OPTIONS;

if (!entryPath || !optionsRaw) {
  console.error("Missing DOOMED_DEV_ENTRY or DOOMED_DEV_OPTIONS");
  process.exit(1);
}

const options = JSON.parse(optionsRaw) as AppOptions;

try {
  const entry = await import(pathToFileURL(entryPath).href);
  runProgram(entry, options);
} catch (error) {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exit(1);
}
