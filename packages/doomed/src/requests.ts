// Sends the app's requests from the process with the window, so that an update doesn't lose the replies.

export interface HttpRequest {
  method: "GET" | "POST";
  url: string;
  body?: string;
}

export type Reply = { ok: true; value: unknown } | { ok: false; error: string };

const TIMEOUT_MS = 30_000;
/** Longer than an update can take to fail, because the version before it then asks for the same replies. */
const KEEP_MS = 30_000;

export class Requests {
  /** Without a reply while it is on its way. */
  private readonly sent = new Map<string, Reply | undefined>();

  constructor(private readonly onReply: (id: number, reply: Reply) => void) {}

  /** Sends a request, unless another version of the app already did. This version then gets that reply. */
  send(id: number, request: HttpRequest): void {
    const key = `${id} ${JSON.stringify(request)}`;
    const reply = this.sent.get(key);
    if (reply) this.onReply(id, reply);
    if (this.sent.has(key)) return;
    this.sent.set(key, undefined);
    void fetchReply(request).then((reply) => {
      this.sent.set(key, reply);
      setTimeout(() => this.sent.delete(key), KEEP_MS);
      this.onReply(id, reply);
    });
  }
}

async function fetchReply({ method, url, body }: HttpRequest): Promise<Reply> {
  try {
    const response = await fetch(url, {
      method,
      body,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const value: any = await response.json().catch(() => null);
    if (response.ok) return { ok: true, value };
    return { ok: false, error: typeof value?.error === "string" ? value.error : `The server replied with HTTP ${response.status}` };
  } catch (error) {
    return { ok: false, error: (error as Error).name === "TimeoutError" ? "The server took too long" : "No connection" };
  }
}
