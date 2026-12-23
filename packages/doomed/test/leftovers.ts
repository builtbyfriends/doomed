/** Ends every process that runs from this folder, also those that macOS opened and that aren't ours to wait for. */
export async function endProcessesIn(directory: string): Promise<void> {
  if (process.platform === "win32") return;
  await Bun.$`pkill -KILL -f ${directory}`.nothrow().quiet();
}

/**
 * Does the same if the tests end without cleaning up, such as when they time out or are killed. It runs in the background
 * of a shell that is already gone, because Bun ends the processes that a test started when that test times out.
 */
export function endProcessesWithTests(directory: string): void {
  if (process.platform === "win32") return;
  const watch = `trap '' INT HUP; (while kill -0 "$1" && [ -d "$2" ]; do sleep 1; done; pkill -KILL -f "$2") 2>/dev/null &`;
  Bun.spawnSync(["sh", "-c", watch, "sh", `${process.pid}`, directory], { stdio: ["ignore", "ignore", "ignore"] });
}
