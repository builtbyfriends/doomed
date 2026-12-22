import { waitFor } from "./wait";

/** The network between apps and their update server. It counts what apps download, and can go wrong on request. */
export class UpdateProxy {
  /** How many bytes apps have downloaded. */
  downloaded = 0;
  /** When the last update came by, and when an app last connected, in milliseconds since 1970. */
  lastUpdateAt = 0;
  lastConnectionAt = 0;
  private bytesUntilCut = Infinity;
  private corruptNext = false;
  private readonly downloads = new Set<AbortController>();
  private readonly proxy: Bun.Server<undefined>;

  constructor(readonly serverPort: number) {
    this.proxy = Bun.serve({ port: 0, hostname: "localhost", idleTimeout: 0, fetch: (request) => this.forward(request) });
  }

  get url(): string {
    return `http://localhost:${this.proxy.port}`;
  }

  get isCut(): boolean {
    return this.bytesUntilCut <= 0;
  }

  /** Lets this many more bytes through, then drops every connection until `repair`. */
  cutAfter(bytes: number): void {
    this.bytesUntilCut = bytes;
  }

  repair(): void {
    this.bytesUntilCut = Infinity;
  }

  /** Changes one byte in the middle of the next update. */
  corruptNextUpdate(): void {
    this.corruptNext = true;
  }

  get hasCorrupted(): boolean {
    return !this.corruptNext;
  }

  private async forward(request: Request): Promise<Response> {
    const { pathname, search } = new URL(request.url);
    const target = `http://localhost:${this.serverPort}${pathname}${search}`;
    if (request.method !== "GET") {
      return fetch(target, { method: request.method, body: await request.arrayBuffer() });
    }
    if (this.isCut) return new Response("The network is down", { status: 503 });

    this.lastConnectionAt = performance.timeOrigin + performance.now();
    const connection = new AbortController();
    request.signal.addEventListener("abort", () => connection.abort());
    this.downloads.add(connection);
    const response = await fetch(target, { signal: connection.signal }).catch(() => undefined);
    if (!response?.body) return new Response("The server is down", { status: 502 });
    return new Response(this.passOn(response.body, connection), { headers: response.headers });
  }

  private async *passOn(body: ReadableStream<Uint8Array>, connection: AbortController): AsyncGenerator<Uint8Array> {
    try {
      for await (let chunk of body) {
        // Anything shorter only keeps the connection open.
        const isUpdate = chunk.length > 300;
        if (isUpdate) this.lastUpdateAt = performance.timeOrigin + performance.now();
        if (this.corruptNext && isUpdate) {
          chunk = chunk.slice();
          chunk[chunk.length >> 1]! ^= 1;
          this.corruptNext = false;
        }
        const allowed = chunk.subarray(0, this.bytesUntilCut);
        this.bytesUntilCut -= allowed.length;
        this.downloaded += allowed.length;
        yield allowed;
        if (this.isCut) {
          for (const download of this.downloads) download.abort();
          return;
        }
      }
    } catch (error) {
      if (!connection.signal.aborted) throw error;
    } finally {
      this.downloads.delete(connection);
      connection.abort();
    }
  }

  async waitForServer(): Promise<void> {
    await waitFor("the update server to start", () =>
      fetch(`http://localhost:${this.serverPort}/`).then(() => true, () => undefined),
    );
  }

  async stop(): Promise<void> {
    await this.proxy.stop(true);
  }
}
