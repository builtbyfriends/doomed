import type { SignedRelease } from "./release";

const FIRST_RETRY_MS = 500;
const LONGEST_RETRY_MS = 30_000;
// The server sends something every 15 seconds. Silence means that the connection
// is dead, which nothing else reports after a computer wakes up or changes network.
const LONGEST_SILENCE_MS = 40_000;

/** Stays connected to the update server, and passes on each release that it pushes. */
export async function listenForReleases(
  server: string,
  onRelease: (release: SignedRelease) => void,
  signal: AbortSignal,
): Promise<void> {
  let retry = FIRST_RETRY_MS;
  while (!signal.aborted) {
    const connection = new AbortController();
    const hangUp = () => connection.abort(new Error("The update server went silent"));
    let silence = setTimeout(hangUp, LONGEST_SILENCE_MS);
    try {
      const response = await fetch(`${server}/updates`, { signal: AbortSignal.any([signal, connection.signal]) });
      if (!response.ok || !response.body) throw new Error(`The update server answered ${response.status}`);
      const decoder = new TextDecoder();
      let unread = "";
      for await (const chunk of response.body) {
        clearTimeout(silence);
        silence = setTimeout(hangUp, LONGEST_SILENCE_MS);
        retry = FIRST_RETRY_MS;
        const lines = (unread + decoder.decode(chunk, { stream: true })).split("\n");
        unread = lines.pop()!;
        for (const line of lines) {
          if (line.startsWith("data: ")) onRelease(JSON.parse(line.slice("data: ".length)));
        }
      }
    } catch (error) {
      if (!signal.aborted) console.error(`Not connected to ${server}: ${error}`);
    } finally {
      clearTimeout(silence);
    }
    if (signal.aborted) return;
    // The random part keeps every app from coming back at once after the server restarts.
    await Bun.sleep(retry * (0.5 + Math.random() / 2));
    retry = Math.min(retry * 2, LONGEST_RETRY_MS);
  }
}
