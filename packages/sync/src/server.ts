// Reference Sync Server SDK (`doomed/server`):
// Facade re-exporting runtime-agnostic sync server core, Bun SQLite WAL backend, Cloudflare Durable Object
// SQLite + Hibernatable WS adapter, RBSR cold recovery, and chaos tooling.
export {
  createSyncServer,
  memorySyncBackend,
  reject,
  SYNC_CORS_HEADERS,
  syncJsonResponse,
  SyncRejectError,
  syncScopeKeyOf,
  type LiveSubscriber,
  type ServerMutatorContext,
  type ServerMutatorOverrides,
  type SyncBackend,
  type SyncServer,
  type SyncServerCheckpoint,
  type SyncServerOptions,
  type SyncServerStats,
} from "./server/core";
export { sqliteSyncBackend } from "./server/sqlite";
export {
  createDurableObjectSyncAdapter,
  durableObjectSyncBackend,
  type DurableObjectBackendOptions,
  type DurableObjectSqlCursor,
  type DurableObjectSqlStorage,
  type DurableObjectStateLike,
  type DurableObjectStorageLike,
  type DurableObjectSyncAdapter,
  type DurableObjectSyncAdapterOptions,
  type DurableObjectWebSocketLike,
} from "./server/durable-object";
export {
  buildRbsrClientMessage,
  canonicalJson,
  compareRbsrKeys,
  fingerprintRecord,
  RBSR_DEFAULT_BRANCH_FACTOR,
  RBSR_DEFAULT_LEAF_LIMIT,
  RBSR_MAX_ROUNDS,
  RBSR_ZERO_FP,
  rbsrKey,
  reconcileRbsrServerStep,
  splitRbsrKey,
  xorFingerprint,
  type RbsrEntry,
  type RbsrServerEntry,
  type RbsrServerStepOptions,
  type RbsrServerStepResult,
} from "./rbsr";
