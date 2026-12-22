import type { Release } from "./release";

export interface RebuildTask {
  release: Release;
  content: string;
  /** The executable of the version that the release starts from, if it starts from one. */
  from?: string;
  /** Where the new one goes. */
  to: string;
}

export interface RebuildResult {
  error?: string;
}

/**
 * Makes the executable that a release leads to. It takes about a tenth of a second, so it happens
 * in another thread, where it can't hold up the window. That also gives back its memory right after.
 */
export async function rebuild(task: RebuildTask): Promise<void> {
  const worker = new Worker(new URL("./rebuild-worker.ts", import.meta.url).href);
  try {
    const { error } = await new Promise<RebuildResult>((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = ({ message }) => reject(new Error(message));
      worker.postMessage(task);
    });
    if (error) throw new Error(error);
  } finally {
    worker.terminate();
  }
}
