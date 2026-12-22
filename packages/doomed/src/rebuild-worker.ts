// Runs in a thread of its own. See `rebuild`.
import { renameSync, readFileSync, writeFileSync } from "node:fs";
import type { RebuildResult, RebuildTask } from "./rebuild";
import { applyRelease } from "./release";

declare const self: Worker;

self.onmessage = ({ data }: MessageEvent<RebuildTask>) => {
  const { release, content, from, to } = data;
  try {
    writeFileSync(`${to}.partial`, applyRelease(release, content, from === undefined ? undefined : readFileSync(from)), { mode: 0o755 });
    // Atomic, so a crash never leaves half a file.
    renameSync(`${to}.partial`, to);
    self.postMessage({} satisfies RebuildResult);
  } catch (error) {
    self.postMessage({ error: `${error}` } satisfies RebuildResult);
  }
};
