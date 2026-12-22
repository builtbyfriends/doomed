import type { SignedRelease } from "./release";

const FIRST_RETRY_MS = 500;
const LONGEST_RETRY_MS = 30_000;
// The server sends something every 15 seconds. Silence means that the connection
// is dead, which nothing else reports after a computer wakes up or changes network.
const LONGEST_SILENCE_MS = 40_000;

export interface ReleaseListener {
  /** The version that the app has. The server only sends newer ones. */
  currentVersion(): number;
  onDownloadStart(): void;
  onDownloadEnd(release: SignedRelease): void;
  /** The connection was lost during a download. It starts again after reconnecting. */
  onDownloadLost(): void;
}

/** Stays connected to the update server, and downloads each release that it pushes. */
export async function listenForReleases(
  server: string,
  listener: ReleaseListener,
  signal: AbortSignal,
): Promise<void> {
  let retry = FIRST_RETRY_MS;
  while (!signal.aborted) {
    const connection = new AbortController();
    const hangUp = () => connection.abort(new Error("The update server went silent"));
    let silence = setTimeout(hangUp, LONGEST_SILENCE_MS);
    let downloading = false;
    try {
      const response = await fetch(`${server}/updates?after=${listener.currentVersion()}`, { signal: AbortSignal.any([signal, connection.signal]) });
      if (!response.ok || !response.body) throw new Error(`The update server answered ${response.status}`);
      const decoder = new TextDecoder();
      // The pieces of the line that is still arriving. A large update comes in many.
      let pieces: string[] = [];
      for await (const chunk of response.body) {
        clearTimeout(silence);
        silence = setTimeout(hangUp, LONGEST_SILENCE_MS);
        retry = FIRST_RETRY_MS;
        const [first, ...rest] = decoder.decode(chunk, { stream: true }).split("\n");
        pieces.push(first!);
        for (const next of rest) {
          const line = pieces.join("");
          pieces = [next];
          if (line.startsWith("data: ")) {
            downloading = false;
            listener.onDownloadEnd(JSON.parse(line.slice("data: ".length)));
          } else if (line === "event: release") {
            downloading = true;
            listener.onDownloadStart();
          }
        }
      }
    } catch (error) {
      if (!signal.aborted) console.error(`Not connected to ${server}: ${error}`);
    } finally {
      clearTimeout(silence);
      if (downloading) listener.onDownloadLost();
    }
    if (signal.aborted) return;
    // The random part keeps every app from coming back at once after the server restarts.
    await Bun.sleep(retry * (0.5 + Math.random() / 2));
    retry = Math.min(retry * 2, LONGEST_RETRY_MS);
  }
}
