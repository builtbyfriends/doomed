// Wire protocol types for Doomed's opinionated sync engine (HTTP push/pull + WebSocket live / SSE fallback).

export const PROTOCOL_VERSION = 1;

/** Opaque server sync position (monotonic integer LSN, string token, or structured CVR cookie). */
export type SyncCookie = string | number | Record<string, unknown> | null;

/** One confirmed-state patch operation delivered by `POST /sync/pull` (or inline in `POST /sync/push`). */
export type PatchOp =
  | { op: "clear" }
  | { op: "clearCollection"; collection: string }
  | { op: "put"; collection: string; value: Record<string, any> }
  | { op: "patch"; collection: string; id: string; fields: Record<string, any> }
  | { op: "del"; collection: string; id: string };

/** One mutation stored in the durable local outbox until confirmed (or permanently rejected) by the server. */
export interface OutboxMutation {
  /** Strictly monotonic per `clientId` (1, 2, 3, ...). */
  id: number;
  clientId: string;
  name: string;
  input: any;
  timestamp: number;
  status: "pending" | "rejected";
  attempts: number;
  lastError: string | null;
  errorCode: string | null;
}

/** One mutation's wire payload inside `POST /sync/push`. */
export interface WireMutation {
  id: number;
  name: string;
  input: unknown;
  timestamp: number;
}

/** A mutation on its way to the server, with the client that made it. The tabs of a browser are separate clients. */
export interface PendingMutation extends WireMutation {
  /** Left out for the client that sends it. */
  clientId?: string;
}

export type MutationResult =
  | { id: number; status: "ok" }
  | { id: number; status: "rejected"; code: string; error: string };

/** Surfaced to views (`db.sync.rejections`) and `onRejected` hooks when the server permanently rejects a mutation. */
export interface MutationRejection {
  mutationId: number;
  name: string;
  input: any;
  code: string;
  error: string;
  at: number;
}

export interface PushRequest {
  protocolVersion: number;
  schemaHash: string;
  clientGroupId: string;
  clientId: string;
  mutations: WireMutation[];
  /** Optional scopes so the server can inline a post-push `pull` response in 1 RTT. */
  scopes?: Record<string, unknown> | null;
  cookie?: SyncCookie;
  /** For the inline `pull`. See `PullRequest`. */
  clientIds?: string[];
}

export interface PushResponse {
  lastMutationId: number;
  results: MutationResult[];
  /** Optional fast-path: server may return the resulting pull delta inline to save an RTT. */
  pull?: PullResponse;
}

export interface RbsrItemHash {
  key: string;
  fp: string;
}

export interface RbsrClientRange {
  lo: string;
  hi: string | null;
  count: number;
  fp: string;
  items?: RbsrItemHash[];
}

export interface RbsrClientMessage {
  round: number;
  baseVersion?: number;
  ranges: RbsrClientRange[];
}

export interface RbsrRangeRequest {
  lo: string;
  hi: string | null;
  mode: "fingerprint" | "items";
}

export interface RbsrServerMessage {
  done: boolean;
  round: number;
  baseVersion?: number;
  ranges?: RbsrRangeRequest[];
  skippedItems: number;
  totalItems: number;
}

export interface PullRequest {
  protocolVersion: number;
  schemaHash: string;
  clientGroupId: string;
  clientId: string;
  cookie: SyncCookie;
  scopes: Record<string, unknown> | null;
  /** The clients whose `lastMutationIds` to answer with. Without it, all clients of the group. */
  clientIds?: string[];
  /** Optional Range-Based Set Reconciliation payload for zero-clear recovery after CVR eviction or restart. */
  reconcile?: RbsrClientMessage;
}

export interface PullResponse {
  cookie: SyncCookie;
  /** Highest processed mutation id per clientId in this clientGroup (accepted or permanently rejected). */
  lastMutationIds: Record<string, number>;
  patch: PatchOp[];
  /** Present when the server used Range-Based Set Reconciliation instead of `{ op: "clear" }`. */
  reconcile?: RbsrServerMessage;
}

/** Semantic UI anchor for projecting a remote peer's cursor accurately across different window widths & scroll offsets. */
export interface CursorAnchor {
  type: string;
  name: string;
  within?: string;
  nth: number;
  /** Normalized `[0..1]` position inside the anchored element's bounding box. */
  rx: number;
  ry: number;
}

/** Ephemeral pointer coordinates for live multiplayer cursors. */
export interface CursorPoint {
  /** Scroll-adjusted page coordinates (universal fallback). */
  x: number;
  y: number;
  /** Exact canvas-local coordinates when hovering a `Canvas`. */
  canvas?: { label: string; x: number; y: number };
  /** Semantic element anchor for layout-independent cursor placement. */
  anchor?: CursorAnchor;
  /** True while the primary pointer button is held down. */
  pressed?: boolean;
}

/** Ephemeral real-time state for one connected client in a sync scope. */
export interface PeerPresence<State = Record<string, any>> {
  clientId: string;
  seq: number;
  cursor: CursorPoint | null;
  state: State;
  updatedAt: number;
}

export type LiveClientFrame =
  | { type: "auth"; token: string }
  | {
      type: "join";
      clientGroupId: string;
      clientId: string;
      scopes: Record<string, unknown> | null;
      presence?: { cursor?: CursorPoint | null; state?: Record<string, any> };
    }
  | { type: "presence"; seq: number; cursor?: CursorPoint | null; state?: Record<string, any> }
  | { type: "ping" };

export type LiveServerFrame =
  | { type: "poke"; cookie: SyncCookie }
  | { type: "presence:snapshot"; peers: PeerPresence[] }
  | { type: "presence:update"; clientId: string; seq: number; cursor?: CursorPoint | null; state?: Record<string, any>; updatedAt: number }
  | { type: "presence:leave"; clientId: string }
  | { type: "pong" }
  | { type: "auth_required"; error?: string };

export type SyncStatusKind = "booting" | "idle" | "syncing" | "offline" | "error" | "auth_required";

export interface SyncStatus {
  status: SyncStatusKind;
  online: boolean;
  bootstrapped: boolean;
  pendingCount: number;
  lastSyncedAt: number | null;
  error: string | null;
  rejections: readonly MutationRejection[];
  /** True when at least one local semantic mutation can be selectively undone without reverting peers' edits. */
  canUndo: boolean;
  /** True when at least one selectively undone local mutation can be reapplied. */
  canRedo: boolean;
}

export interface AuthCredentials {
  token: string;
  refreshToken?: string;
}

/** Persisted snapshot loaded from SQLite (desktop) or IndexedDB (web) on startup. */
export interface PersistedSyncData {
  clientGroupId: string;
  clientId: string;
  nextMutationId: number;
  cookie: SyncCookie;
  scopesHash: string | null;
  schemaHash: string | null;
  lastSyncedAt: number | null;
  /** Confirmed records keyed by collection name -> list of plain records. */
  records: Record<string, Record<string, any>[]>;
  outbox: OutboxMutation[];
  rejections: MutationRejection[];
}
