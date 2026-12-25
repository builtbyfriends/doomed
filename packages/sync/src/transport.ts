// Universal SyncTransport (zero Bun/Node imports — runs identically in Desktop window process and Web browsers).
// Handles:
// - Durable HTTP `POST /sync/push` (single-flight, idempotent retry + backoff, optional 1-RTT inline pull)
// - Durable HTTP `POST /sync/pull` (coalesced single-flight delta sync)
// - Live WebSocket `/sync/live` (60 Hz zero-overhead presence & pokes, instant disconnect cleanup)
// - Automatic HTTP+SSE fallback (`GET /sync/stream` + coalesced `POST /sync/presence` + `DELETE /sync/presence`)
// - Bearer auth headers, 401 single-flight refresh, and hot-swap connection continuity.
import type { SyncCommand, SyncEvent } from "@doomed/window/messages";
import {
  PROTOCOL_VERSION,
  type AuthCredentials,
  type CursorPoint,
  type LiveClientFrame,
  type LiveServerFrame,
  type PullRequest,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  type RbsrClientMessage,
  type SyncCookie,
  type PendingMutation,
} from "@doomed/protocol/sync";
import type { AuthStorage } from "./storage";

const HTTP_TIMEOUT_MS = 30_000;
const FIRST_RETRY_MS = 250;
const MAX_RETRY_MS = 30_000;
const HEARTBEAT_MS = 15_000;
const SILENCE_MS = 40_000;
/** The server's own limit for one push. */
const MAX_PUSH = 500;

/** Parses an HTTP `Retry-After` header (delta-seconds or HTTP-date) into milliseconds, or `null` if invalid/absent. */
export function parseRetryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const secs = Number(trimmed);
    return Number.isFinite(secs) ? Math.max(0, Math.ceil(secs * 1000)) : null;
  }
  const ts = Date.parse(trimmed);
  return Number.isFinite(ts) ? Math.max(0, ts - now) : null;
}

class HttpRetryError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterMs: number | null,
  ) {
    super(message);
    this.name = "HttpRetryError";
  }
}

function nextRetryDelayMs(currentCapMs: number, retryAfterMs: number | null): number {
  const fullJitter = Math.max(50, Math.floor(Math.random() * currentCapMs));
  if (retryAfterMs === null) return fullJitter;
  return Math.min(MAX_RETRY_MS, Math.max(retryAfterMs, fullJitter));
}

interface Configured {
  url: string;
  schemaHash: string;
  clientGroupId: string;
  clientId: string;
  cookie: SyncCookie;
  scopes: Record<string, unknown> | null;
  authRefreshPath?: string;
  hasPresence: boolean;
  lastPresence?: { cursor: CursorPoint | null; state: Record<string, any> };
  pendingReconcile?: RbsrClientMessage;
}

const liveKeyOf = ({ url, clientGroupId, clientId, scopes }: Pick<Configured, "url" | "clientGroupId" | "clientId" | "scopes">): string =>
  `${url}|${clientGroupId}|${clientId}|${JSON.stringify(scopes)}`;

export class SyncTransport {
  private config: Configured | undefined;
  private credentials: AuthCredentials | null = null;
  private disposed = false;

  // Durable push/pull state
  private pendingPush: PendingMutation[] = [];
  /** How many mutations to send at once. Smaller after a server refused that many. */
  private maxPush = MAX_PUSH;
  /** Clients whose mutations this transport sends, so that pulls confirm them. */
  private clientIds = new Set<string>();
  /** Goes up when someone signs out. An answer to a request from before that is ignored. */
  private epoch = 0;
  private pushing = false;
  private pulling = false;
  private pullQueued = false;
  private pushRetryMs = FIRST_RETRY_MS;
  private pullRetryMs = FIRST_RETRY_MS;
  private pushTimer: ReturnType<typeof setTimeout> | undefined;
  private pullTimer: ReturnType<typeof setTimeout> | undefined;
  private refreshingAuth: Promise<boolean> | undefined;
  private authPaused = false;
  private isOnline = true;

  // Live channel state (WebSocket primary -> automatic SSE+POST fallback)
  private liveMode: "ws" | "sse" = "ws";
  private ws: WebSocket | undefined;
  private wsOpened = false;
  private wsHeartbeat: ReturnType<typeof setInterval> | undefined;
  private sseAbort: AbortController | undefined;
  private liveReconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private liveRetryMs = FIRST_RETRY_MS;
  private liveKey = "";

  // HTTP-fallback coalesced presence sender
  private presenceInFlight = false;
  private queuedPresence: { seq: number; cursor?: CursorPoint | null; state?: Record<string, any> } | undefined;

  constructor(
    private readonly onEvent: (event: SyncEvent) => void,
    private readonly authStorage?: AuthStorage,
    private readonly options: { heartbeatMs?: number } = {},
  ) {
    this.credentials = authStorage?.load() ?? null;
  }

  handle(command: SyncCommand): void {
    if (this.disposed) return;
    switch (command.type) {
      case "configure": {
        const nextUrl = command.url.replace(/\/$/, "");
        const nextKey = liveKeyOf({ ...command, url: nextUrl });
        const sameLive = this.config && this.liveKey === nextKey && (this.ws || this.sseAbort);
        this.config = {
          url: nextUrl,
          schemaHash: command.schemaHash,
          clientGroupId: command.clientGroupId,
          clientId: command.clientId,
          cookie: command.cookie,
          scopes: command.scopes,
          authRefreshPath: command.authRefreshPath,
          hasPresence: command.hasPresence,
          lastPresence: command.presence,
          pendingReconcile: command.reconcile,
        };
        for (const id of [command.clientId, ...(command.clientIds ?? [])]) this.clientIds.add(id);
        if (!sameLive) {
          this.liveKey = nextKey;
          this.connectLive();
        }
        this.requestPull();
        return;
      }
      case "push": {
        if (!this.config) return;
        this.config.cookie = command.cookie;
        this.config.scopes = command.scopes;
        this.pendingPush = command.mutations;
        for (const { clientId } of command.mutations) if (clientId) this.clientIds.add(clientId);
        this.schedulePush(0);
        return;
      }
      case "pull": {
        if (!this.config) return;
        this.config.cookie = command.cookie;
        this.config.scopes = command.scopes;
        if (command.reconcile !== undefined) this.config.pendingReconcile = command.reconcile;
        this.requestPull();
        return;
      }
      case "scopes": {
        if (!this.config) return;
        this.config.scopes = command.scopes;
        this.config.cookie = command.cookie;
        if (command.reconcile !== undefined) this.config.pendingReconcile = command.reconcile;
        const nextKey = liveKeyOf(this.config);
        if (nextKey !== this.liveKey) {
          this.liveKey = nextKey;
          this.connectLive();
        }
        this.requestPull();
        return;
      }
      case "presence": {
        if (!this.config) return;
        this.config.lastPresence = {
          cursor: command.cursor !== undefined ? command.cursor : (this.config.lastPresence?.cursor ?? null),
          state: command.state !== undefined ? command.state : (this.config.lastPresence?.state ?? {}),
        };
        this.sendPresence(command.seq, command.cursor, command.state);
        return;
      }
      case "auth": {
        this.credentials = command.credentials;
        this.authStorage?.save(command.credentials);
        if (command.credentials === null) {
          this.signOut(command.clientGroupId);
        } else {
          this.authPaused = false;
          this.pushRetryMs = FIRST_RETRY_MS;
          this.pullRetryMs = FIRST_RETRY_MS;
          this.liveRetryMs = FIRST_RETRY_MS;
          this.connectLive();
          if (this.pendingPush.length > 0) this.schedulePush(0);
          this.requestPull();
        }
        return;
      }
      case "retry": {
        this.authPaused = false;
        this.pushRetryMs = FIRST_RETRY_MS;
        this.pullRetryMs = FIRST_RETRY_MS;
        this.liveRetryMs = FIRST_RETRY_MS;
        if (!this.ws && !this.sseAbort) this.connectLive();
        if (this.pendingPush.length > 0) this.schedulePush(0);
        this.requestPull();
        return;
      }
    }
  }

  /** Forgets the last person, and ignores the answers to their requests that are still on the way. */
  private signOut(clientGroupId: string | undefined): void {
    this.disconnectLive(true);
    clearTimeout(this.pushTimer);
    clearTimeout(this.pullTimer);
    this.epoch++;
    this.pendingPush = [];
    this.pushing = this.pulling = this.pullQueued = false;
    this.refreshingAuth = undefined;
    this.queuedPresence = undefined;
    this.authPaused = false;
    if (this.config) {
      this.clientIds = new Set([this.config.clientId]);
      this.config = { ...this.config, clientGroupId: clientGroupId ?? this.config.clientGroupId, cookie: null, pendingReconcile: undefined };
      this.liveKey = liveKeyOf(this.config);
    }
    this.emitStatus({ syncing: false });
  }

  close(): void {
    this.disposed = true;
    clearTimeout(this.pushTimer);
    clearTimeout(this.pullTimer);
    clearTimeout(this.liveReconnectTimer);
    this.disconnectLive(true);
  }

  // ---- Auth & HTTP helpers ----

  private headers(): Record<string, string> {
    const h: Record<string, string> = {
      "content-type": "application/json",
      "x-doomed-protocol": String(PROTOCOL_VERSION),
    };
    if (this.config) h["x-doomed-schema"] = this.config.schemaHash;
    if (this.credentials?.token) h.authorization = `Bearer ${this.credentials.token}`;
    return h;
  }

  private async handleUnauthorized(failedToken?: string | null): Promise<boolean> {
    // Another concurrent request/socket already refreshed past the failed token!
    if (failedToken !== undefined && this.credentials?.token && this.credentials.token !== failedToken) {
      this.authPaused = false;
      return true;
    }
    if (!this.config?.authRefreshPath || !this.credentials?.refreshToken) {
      this.authPaused = true;
      this.emitStatus({ syncing: false, authRequired: true, error: "Authentication required" });
      return false;
    }
    if (this.refreshingAuth) return this.refreshingAuth;
    const { epoch } = this;
    const refreshing = (async () => {
      try {
        const refreshUrl = this.config!.authRefreshPath!.startsWith("http")
          ? this.config!.authRefreshPath!
          : new URL(this.config!.authRefreshPath!, this.config!.url).toString();
        const res = await fetch(refreshUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ refreshToken: this.credentials!.refreshToken }),
          signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as Partial<AuthCredentials>;
        if (this.epoch !== epoch) return false;
        if (!data.token) throw new Error("Missing token in refresh response");
        this.credentials = { token: data.token, refreshToken: data.refreshToken ?? this.credentials!.refreshToken };
        this.authStorage?.save(this.credentials);
        this.authPaused = false;
        return true;
      } catch {
        if (this.epoch !== epoch) return false;
        this.authPaused = true;
        this.emitStatus({ syncing: false, authRequired: true, error: "Session expired" });
        return false;
      } finally {
        if (this.epoch === epoch) this.refreshingAuth = undefined;
      }
    })();
    this.refreshingAuth = refreshing;
    return refreshing;
  }

  private emitStatus(patch: Omit<Extract<SyncEvent, { type: "status" }>, "type">): void {
    if (patch.online !== undefined) this.isOnline = patch.online;
    this.onEvent({ type: "status", ...patch });
  }

  private markOnline(): void {
    if (!this.isOnline) this.emitStatus({ online: true, error: null });
  }

  // ---- Durable Push ----

  private schedulePush(delayMs: number): void {
    if (this.disposed || this.authPaused) return;
    clearTimeout(this.pushTimer);
    if (delayMs <= 0) {
      void this.runPush();
      return;
    }
    this.pushTimer = setTimeout(() => void this.runPush(), delayMs);
  }

  /** The next mutations to send, in order. One request has mutations of only one client. */
  private nextBatch(own: string): { clientId: string; mutations: PushRequest["mutations"] } {
    const clientId = this.pendingPush[0]!.clientId ?? own;
    const end = this.pendingPush.findIndex((m) => (m.clientId ?? own) !== clientId);
    const batch = this.pendingPush.slice(0, Math.min(this.maxPush, end === -1 ? Infinity : end));
    return { clientId, mutations: batch.map(({ id, name, input, timestamp }) => ({ id, name, input, timestamp })) };
  }

  private async runPush(): Promise<void> {
    if (this.disposed || this.authPaused || this.pushing || !this.config || this.pendingPush.length === 0) return;
    this.pushing = true;
    this.emitStatus({ syncing: true, error: null });
    const { epoch } = this;
    const { clientGroupId, clientId: own } = this.config;
    const { clientId, mutations } = this.nextBatch(own);
    const body: PushRequest = {
      protocolVersion: PROTOCOL_VERSION,
      schemaHash: this.config.schemaHash,
      clientGroupId,
      clientId,
      mutations,
      cookie: this.config.cookie,
      scopes: this.config.scopes,
      clientIds: [...this.clientIds],
    };

    const usedToken = this.credentials?.token ?? null;
    try {
      const res = await fetch(`${this.config.url}/push`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
      if (this.epoch !== epoch) return;
      if (res.status === 413 && mutations.length > 1) {
        this.maxPush = Math.ceil(mutations.length / 2);
        this.pushing = false;
        this.schedulePush(0);
        return;
      }
      if (res.status === 401) {
        this.pushing = false;
        if (await this.handleUnauthorized(usedToken)) this.schedulePush(0);
        return;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        const retryAfterMs = res.status === 429 || res.status === 503 ? parseRetryAfterMs(res.headers.get("retry-after")) : null;
        throw new HttpRetryError(text || `Push failed with HTTP ${res.status}`, res.status, retryAfterMs);
      }
      const data = (await res.json()) as PushResponse;
      if (this.epoch !== epoch) return;
      this.markOnline();
      this.pushRetryMs = FIRST_RETRY_MS;
      this.pendingPush = this.pendingPush.filter((m) => (m.clientId ?? own) !== clientId || m.id > data.lastMutationId);
      if (data.pull) this.config.cookie = data.pull.cookie;
      this.onEvent({ type: "pushed", response: data, clientGroupId, clientId });
      if (!data.pull) this.requestPull();
      this.pushing = false;
      if (this.pendingPush.length > 0) this.schedulePush(0);
      else if (!this.pulling) this.emitStatus({ syncing: false, error: null });
    } catch (err) {
      if (this.epoch !== epoch) return;
      this.pushing = false;
      const isNetwork = err instanceof TypeError || (err as Error)?.name === "TimeoutError";
      const retryAfterMs = err instanceof HttpRetryError ? err.retryAfterMs : null;
      const message = err instanceof Error ? err.message : String(err);
      this.emitStatus({ online: isNetwork ? false : this.isOnline, syncing: false, error: message });
      const delay = nextRetryDelayMs(this.pushRetryMs, retryAfterMs);
      this.pushRetryMs = Math.min(this.pushRetryMs * 2, MAX_RETRY_MS);
      this.schedulePush(delay);
    }
  }

  // ---- Durable Pull ----

  private requestPull(): void {
    if (this.disposed || this.authPaused || !this.config) return;
    if (this.pulling) {
      this.pullQueued = true;
      return;
    }
    clearTimeout(this.pullTimer);
    void this.runPull();
  }

  private async runPull(): Promise<void> {
    if (this.disposed || this.authPaused || this.pulling || !this.config) return;
    this.pulling = true;
    this.pullQueued = false;
    this.emitStatus({ syncing: true });
    const { epoch } = this;
    const { clientGroupId, pendingReconcile: reconcile } = this.config;
    const body: PullRequest = {
      protocolVersion: PROTOCOL_VERSION,
      schemaHash: this.config.schemaHash,
      clientGroupId,
      clientId: this.config.clientId,
      cookie: this.config.cookie,
      scopes: this.config.scopes,
      clientIds: [...this.clientIds],
      ...(reconcile && { reconcile }),
    };

    const usedToken = this.credentials?.token ?? null;
    try {
      const res = await fetch(`${this.config.url}/pull`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
      if (this.epoch !== epoch) return;
      if (res.status === 401) {
        this.pulling = false;
        if (await this.handleUnauthorized(usedToken)) this.requestPull();
        return;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        const retryAfterMs = res.status === 429 || res.status === 503 ? parseRetryAfterMs(res.headers.get("retry-after")) : null;
        throw new HttpRetryError(text || `Pull failed with HTTP ${res.status}`, res.status, retryAfterMs);
      }
      const data = (await res.json()) as PullResponse;
      if (this.epoch !== epoch) return;
      this.markOnline();
      this.pullRetryMs = FIRST_RETRY_MS;
      if (this.config.pendingReconcile === reconcile) this.config.pendingReconcile = undefined;
      if (!data.reconcile || data.reconcile.done) this.config.cookie = data.cookie;
      this.onEvent({ type: "pulled", response: data, clientGroupId });
      this.pulling = false;
      if (this.pullQueued) this.requestPull();
      else if (!this.pushing) this.emitStatus({ syncing: false, error: null });
    } catch (err) {
      if (this.epoch !== epoch) return;
      this.pulling = false;
      const isNetwork = err instanceof TypeError || (err as Error)?.name === "TimeoutError";
      const retryAfterMs = err instanceof HttpRetryError ? err.retryAfterMs : null;
      const message = err instanceof Error ? err.message : String(err);
      this.emitStatus({ online: isNetwork ? false : this.isOnline, syncing: false, error: message });
      const delay = nextRetryDelayMs(this.pullRetryMs, retryAfterMs);
      this.pullRetryMs = Math.min(this.pullRetryMs * 2, MAX_RETRY_MS);
      this.pullTimer = setTimeout(() => this.requestPull(), delay);
    }
  }

  // ---- Realtime Channel: WebSocket Primary -> Automatic HTTP+SSE Fallback ----

  private connectLive(): void {
    this.disconnectLive(false);
    if (this.disposed || this.authPaused || !this.config) return;
    if (this.liveMode === "ws" && typeof WebSocket !== "undefined") {
      this.connectWebSocket();
    } else {
      void this.connectSse();
    }
  }

  private disconnectLive(sendLeave: boolean): void {
    clearTimeout(this.liveReconnectTimer);
    clearInterval(this.wsHeartbeat);
    this.wsHeartbeat = undefined;
    if (this.ws) {
      const sock = this.ws;
      this.ws = undefined;
      try {
        sock.onopen = null;
        sock.onmessage = null;
        sock.onerror = null;
        sock.onclose = null;
        sock.close();
      } catch {}
    }
    if (this.sseAbort) {
      this.sseAbort.abort();
      this.sseAbort = undefined;
    }
    if (sendLeave && this.liveMode === "sse" && this.config?.hasPresence) {
      const qs = new URLSearchParams({ clientId: this.config.clientId });
      if (this.config.scopes) qs.set("scopes", JSON.stringify(this.config.scopes));
      void fetch(`${this.config.url}/presence?${qs}`, { method: "DELETE", headers: this.headers() }).catch(() => {});
    }
  }

  private connectWebSocket(): void {
    if (!this.config || this.disposed) return;
    const wsUrl = `${this.config.url.replace(/^http/, "ws")}/live`;
    this.wsOpened = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      this.liveMode = "sse";
      void this.connectSse();
      return;
    }
    this.ws = ws;
    let wsAuthToken: string | null = null;
    let isWaiting = false;

    ws.onopen = () => {
      if (this.ws !== ws || !this.config) return;
      this.wsOpened = true;
      this.markOnline();
      wsAuthToken = this.credentials?.token ?? null;
      if (wsAuthToken) {
        ws.send(JSON.stringify({ type: "auth", token: wsAuthToken } satisfies LiveClientFrame));
      }
      ws.send(
        JSON.stringify({
          type: "join",
          clientGroupId: this.config.clientGroupId,
          clientId: this.config.clientId,
          scopes: this.config.scopes,
          ...(this.config.lastPresence && { presence: this.config.lastPresence }),
        } satisfies LiveClientFrame),
      );
      this.wsHeartbeat = setInterval(() => {
        if (isWaiting) {
          // Nothing came since the last ping, so the connection is dead, even if it still looks open.
          this.disconnectLive(false);
          this.scheduleLiveReconnect();
          return;
        }
        isWaiting = true;
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping" } satisfies LiveClientFrame));
      }, this.options.heartbeatMs ?? HEARTBEAT_MS);
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      isWaiting = false;
      this.liveRetryMs = FIRST_RETRY_MS;
      try {
        const frame = JSON.parse(String(event.data)) as LiveServerFrame;
        this.handleLiveFrame(frame, wsAuthToken);
      } catch {}
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = undefined;
      clearInterval(this.wsHeartbeat);
      this.wsHeartbeat = undefined;
      if (this.disposed || this.authPaused) return;
      if (ev.code === 4401) {
        void this.handleUnauthorized(wsAuthToken).then((ok) => {
          if (ok) this.connectLive();
        });
        return;
      }
      // If WS failed before ever opening (e.g., HTTP-only proxy / no WS upgrade), seamlessly fall back to SSE!
      if (!this.wsOpened) {
        this.liveMode = "sse";
        void this.connectSse();
        return;
      }
      this.scheduleLiveReconnect();
    };

    ws.onerror = () => {
      // `onclose` follows immediately and handles fallback/reconnect.
    };
  }

  private async connectSse(): Promise<void> {
    if (!this.config || this.disposed || this.authPaused) return;
    const abort = new AbortController();
    this.sseAbort = abort;
    let silenceTimer: ReturnType<typeof setTimeout> | undefined;
    const resetSilence = () => {
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => abort.abort(new Error("SSE silence timeout")), SILENCE_MS);
    };

    const usedToken = this.credentials?.token ?? null;
    let isReplaced = false;
    let sseRetryAfterMs: number | null = null;
    try {
      resetSilence();
      const qs = new URLSearchParams({ clientId: this.config.clientId });
      if (this.config.scopes) qs.set("scopes", JSON.stringify(this.config.scopes));
      const res = await fetch(`${this.config.url}/stream?${qs}`, {
        headers: this.headers(),
        signal: abort.signal,
      });
      if (res.status === 401) {
        clearTimeout(silenceTimer);
        if (this.sseAbort === abort && (await this.handleUnauthorized(usedToken))) this.connectLive();
        return;
      }
      if (!res.ok || !res.body) {
        if (res.status === 429 || res.status === 503) sseRetryAfterMs = parseRetryAfterMs(res.headers.get("retry-after"));
        throw new Error(`SSE stream HTTP ${res.status}`);
      }
      this.liveRetryMs = FIRST_RETRY_MS;
      this.markOnline();

      const decoder = new TextDecoder();
      let eventName = "";
      let pieces: string[] = [];
      for await (const chunk of res.body as any) {
        resetSilence();
        const [first, ...rest] = decoder.decode(chunk, { stream: true }).split("\n");
        pieces.push(first!);
        for (const next of rest) {
          const line = pieces.join("").replace(/\r$/, "");
          pieces = [next];
          if (line.startsWith("event: ")) eventName = line.slice(7);
          else if (line.startsWith("data: ")) {
            try {
              const payload = JSON.parse(line.slice(6));
              const frame: LiveServerFrame = payload.type ? payload : { type: eventName, ...payload };
              this.handleLiveFrame(frame);
            } catch {}
          }
        }
      }
    } catch {
      // Handled below via reconnect backoff.
    } finally {
      clearTimeout(silenceTimer);
      isReplaced = this.sseAbort !== abort;
      if (!isReplaced) this.sseAbort = undefined;
    }

    // Closed on purpose, and there can be a newer connection by now.
    if (isReplaced) return;
    if (!this.disposed && !this.authPaused) this.scheduleLiveReconnect(sseRetryAfterMs);
  }

  private scheduleLiveReconnect(retryAfterMs: number | null = null): void {
    clearTimeout(this.liveReconnectTimer);
    const delay = nextRetryDelayMs(this.liveRetryMs, retryAfterMs);
    this.liveRetryMs = Math.min(this.liveRetryMs * 2, MAX_RETRY_MS);
    this.liveReconnectTimer = setTimeout(() => {
      if (this.disposed || this.authPaused) return;
      // Periodically retry WebSocket upgrade on reconnect in case the server came back up.
      this.liveMode = "ws";
      this.connectLive();
      this.requestPull();
    }, delay);
  }

  private handleLiveFrame(frame: LiveServerFrame, usedToken?: string | null): void {
    if (frame.type === "poke") {
      const localVersion =
        typeof this.config?.cookie === "object" && this.config.cookie !== null
          ? (this.config.cookie as any).version
          : this.config?.cookie;
      if (frame.cookie === undefined || frame.cookie !== localVersion) {
        this.requestPull();
      }
      return;
    }
    if (frame.type === "auth_required") {
      void this.handleUnauthorized(usedToken).then((ok) => {
        if (ok) this.connectLive();
      });
      return;
    }
    if (frame.type === "presence:snapshot") {
      this.onEvent({ type: "presence:snapshot", peers: frame.peers });
      return;
    }
    if (frame.type === "presence:update") {
      this.onEvent({
        type: "presence:update",
        clientId: frame.clientId,
        seq: frame.seq,
        cursor: frame.cursor,
        state: frame.state,
        updatedAt: frame.updatedAt,
      });
      return;
    }
    if (frame.type === "presence:leave") {
      this.onEvent({ type: "presence:leave", clientId: frame.clientId });
    }
  }

  // ---- Upstream Presence (WS zero-overhead frame OR coalesced HTTP POST fallback) ----

  private sendPresence(seq: number, cursor?: CursorPoint | null, state?: Record<string, any>): void {
    if (!this.config || this.disposed || this.authPaused) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const frame: LiveClientFrame = {
        type: "presence",
        seq,
        ...(cursor !== undefined && { cursor }),
        ...(state !== undefined && { state }),
      };
      try {
        this.ws.send(JSON.stringify(frame));
        return;
      } catch {}
    }

    // Coalesced single-flight HTTP fallback (`POST /sync/presence`)
    this.queuedPresence = {
      seq,
      cursor: cursor !== undefined ? cursor : this.queuedPresence?.cursor,
      state: state !== undefined ? state : this.queuedPresence?.state,
    };
    if (!this.presenceInFlight) void this.flushPresenceHttp();
  }

  private async flushPresenceHttp(): Promise<void> {
    if (this.presenceInFlight || !this.queuedPresence || !this.config || this.disposed) return;
    this.presenceInFlight = true;
    const payload = this.queuedPresence;
    this.queuedPresence = undefined;
    try {
      await fetch(`${this.config.url}/presence`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({
          clientId: this.config.clientId,
          scopes: this.config.scopes,
          ...payload,
        }),
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      // Ephemeral presence drops silently if offline; latest state resends on next move/reconnect.
    } finally {
      this.presenceInFlight = false;
      if (this.queuedPresence && !this.disposed) void this.flushPresenceHttp();
    }
  }
}
