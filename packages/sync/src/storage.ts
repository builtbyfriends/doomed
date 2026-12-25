// Platform-agnostic durable local storage contract for Doomed's sync engine.
// Implemented by `storage/sqlite.ts` (desktop `bun:sqlite` WAL) and `storage/idb.ts` (browser IndexedDB).
import type { AuthCredentials, MutationRejection, OutboxMutation, PatchOp, PersistedSyncData, SyncCookie } from "@doomed/protocol/sync";

export interface PullPersistBatch {
  cookie: SyncCookie;
  scopesHash: string | null;
  schemaHash: string;
  lastSyncedAt: number;
  confirmedOps: PatchOp[];
  prunedMutationIds: number[];
  newRejections: MutationRejection[];
}

export interface SyncStorage {
  load(): Promise<PersistedSyncData> | PersistedSyncData;
  enqueueMutation(mutation: OutboxMutation, nextMutationId: number): void;
  replaceMutation(mutation: OutboxMutation): void;
  commitPull(batch: PullPersistBatch): void;
  recordRejections(rejections: readonly MutationRejection[], rejectedIds: readonly number[]): void;
  dismissRejection(mutationId: number): void;
  saveFeatureState(version: number, state: Record<string, any>): void;
  loadFeatureState(version: number): Promise<Record<string, any> | undefined> | Record<string, any> | undefined;
  /** For `signOut()`. What comes next belongs to the new client group. */
  clearSyncData(clientGroupId?: string): void;
  flush?(): Promise<void>;
  close(): void;
}

export interface AuthStorage {
  load(): AuthCredentials | null;
  save(credentials: AuthCredentials | null): void;
}
