import { TARGET, type SignedRelease } from "./release";

const FIRST_RETRY_MS = 250;
const LONGEST_RETRY_MS = 30_000;
// The server sends something every 15 seconds. Silence means that the connection
// is dead, which nothing else reports after a computer wakes up or changes network.
const LONGEST_SILENCE_MS = 40_000;

export interface ReleaseListener {
  /** The version to continue from. */
  version(): number;
  onDownloadStart(): void;
  /** Called for each release in order, after the one before is done. If it fails, the release is downloaded again. */
  onRelease(release: SignedRelease): Promise<void>;
  /** There is nothing newer than the last release, for now. */
  onNewest(): void;
}

/** Stays connected to the update server, and passes on each release that it sends. */
export async function listenForReleases(
  server: string,
  listener: ReleaseListener,
  signal: AbortSignal,
  channel?: string,
): Promise<void> {
  let retry = FIRST_RETRY_MS;
  while (!signal.aborted) {
    const connection = new AbortController();
    const hangUp = () => connection.abort(new Error("The update server went silent"));
    let silence = setTimeout(hangUp, LONGEST_SILENCE_MS);
    try {
      const base = server.replace(/\/+$/, "");
      const channelParam = channel ? `&channel=${encodeURIComponent(channel)}` : "";
      const url = `${base}/updates?target=${encodeURIComponent(TARGET)}&after=${listener.version()}${channelParam}`;
      const response = await fetch(url, { signal: AbortSignal.any([signal, connection.signal]) });
      if (!response.ok || !response.body) throw new Error(`The update server answered ${response.status}`);
      const decoder = new TextDecoder();
      let event = "";
      // The pieces of the line that is still arriving. A large update comes in many.
      let pieces: string[] = [];
      for await (const chunk of response.body) {
        clearTimeout(silence);
        silence = setTimeout(hangUp, LONGEST_SILENCE_MS);
        const [first, ...rest] = decoder.decode(chunk, { stream: true }).split("\n");
        pieces.push(first!);
        for (const next of rest) {
          const line = pieces.join("").replace(/\r$/, "");
          pieces = [next];
          if (line.startsWith("event: ")) {
            event = line.slice("event: ".length);
            if (event === "release") listener.onDownloadStart();
          } else if (line.startsWith("data: ")) {
            if (event === "release") await listener.onRelease(JSON.parse(line.slice("data: ".length)));
            if (event === "newest") {
              listener.onNewest();
              // Only now is it clear that both the connection and the releases were good.
              retry = FIRST_RETRY_MS;
            }
          }
        }
      }
    } catch (error) {
      if (!signal.aborted) console.error(`Lost the connection to ${server}.`, error);
    } finally {
      clearTimeout(silence);
      connection.abort();
    }
    if (signal.aborted) return;
    // The random part keeps every app from coming back at once after the server restarts.
    await Bun.sleep(retry * (0.5 + Math.random() / 2));
    retry = Math.min(retry * 2, LONGEST_RETRY_MS);
  }
}
