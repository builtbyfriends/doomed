// Runs a swarm explore slice in a worker thread. See `exploreInThreads` in `../explore.ts`.
import { explorerOf, type Explorer, type ExploreResult, type ExploreTask } from "../explore";
import { loadEntry } from "../load";

declare const self: Worker;

let explorer: Promise<Explorer> | undefined;

self.onmessage = async ({ data: { entry, run } }: MessageEvent<ExploreTask>) => {
  try {
    const perform = await (explorer ??= loadEntry(entry).then(explorerOf));
    const found = perform(run);
    self.postMessage({ run, ...(found.problem && { found }) } satisfies ExploreResult);
  } catch (error) {
    self.postMessage({ run, error: `${error}` } satisfies ExploreResult);
  }
};
