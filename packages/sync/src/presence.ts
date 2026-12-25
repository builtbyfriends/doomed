// Ephemeral real-time presence store (live multiplayer cursors, active selections, typing indicators).
// Never persisted to SQLite/IndexedDB and never enters the durable mutation outbox.
import { carryShape, deepEquals, firstValues, normalize, shapeProblem, type Shape } from "@doomed/protocol/fields";
import { readOnly, unwrap } from "@doomed/protocol/recorder";
import type { CursorPoint, PeerPresence } from "@doomed/protocol/sync";
import type { PresenceView } from "./schema";

export interface PresenceSnapshot {
  clientId: string;
  self: PeerPresence;
  peers: PeerPresence[];
}

export class PresenceStore<State extends Record<string, any> = Record<string, any>> {
  private self: PeerPresence<State>;
  private readonly peers = new Map<string, PeerPresence<State>>();
  private seq = 0;

  /** Bumps when non-cursor presence state or peer membership changes (triggers view updates). */
  stateVersion = 1;
  /** Bumps on every remote cursor change (consumed by 120 FPS CursorOverlay without relayout). */
  cursorVersion = 1;

  private cachedView: PresenceView<State> | undefined;
  private cachedViewKey = "";
  private readonly readable = new WeakMap<object, any>();

  constructor(
    private readonly stateShape: Shape,
    readonly clientId: string,
    from?: PresenceSnapshot,
  ) {
    if (from) {
      this.self = {
        clientId,
        seq: from.self.seq,
        cursor: from.self.cursor ? structuredClone(from.self.cursor) : null,
        state: carryShape(stateShape, from.self.state, "presence") as State,
        updatedAt: from.self.updatedAt,
      };
      this.seq = from.self.seq;
      for (const peer of from.peers) {
        if (peer.clientId === clientId) continue;
        this.peers.set(peer.clientId, {
          clientId: peer.clientId,
          seq: peer.seq,
          cursor: peer.cursor ? structuredClone(peer.cursor) : null,
          state: carryShape(stateShape, peer.state, "presence") as State,
          updatedAt: peer.updatedAt,
        });
      }
    } else {
      this.self = {
        clientId,
        seq: 0,
        cursor: null,
        state: firstValues(stateShape) as State,
        updatedAt: 0,
      };
    }
  }

  snapshot(): PresenceSnapshot {
    return {
      clientId: this.clientId,
      self: structuredClone(this.self),
      peers: [...this.peers.values()].map((p) => structuredClone(p)),
    };
  }

  /** Updates local non-cursor presence fields. Returns `{ seq, state }` if anything changed. */
  setLocalState(partial: Partial<State>, now: number): { seq: number; state: Record<string, any> } | undefined {
    const next = normalize(
      { kind: "record", of: this.stateShape, first: {} },
      { ...(this.self.state as any), ...unwrap(partial) },
    );
    const err = shapeProblem(this.stateShape, next, "presence.state");
    if (err) throw new Error(err);
    if (deepEquals(this.self.state, next)) return undefined;
    this.seq++;
    this.self = { ...this.self, seq: this.seq, state: next as State, updatedAt: now };
    this.stateVersion++;
    this.cachedView = undefined;
    return { seq: this.seq, state: structuredClone(next) };
  }

  /** Updates local cursor point. Returns `{ seq, cursor }` if changed. */
  setLocalCursor(cursor: CursorPoint | null, now: number): { seq: number; cursor: CursorPoint | null } | undefined {
    if (deepEquals(this.self.cursor, cursor)) return undefined;
    this.seq++;
    this.self = { ...this.self, seq: this.seq, cursor: cursor ? structuredClone(cursor) : null, updatedAt: now };
    this.cursorVersion++;
    this.cachedView = undefined;
    return { seq: this.seq, cursor: this.self.cursor };
  }

  /** Replaces all known peers from a server `presence:snapshot` frame. */
  applySnapshot(peers: readonly PeerPresence[]): void {
    this.peers.clear();
    for (const peer of peers) {
      if (peer.clientId === this.clientId) continue;
      this.peers.set(peer.clientId, {
        clientId: peer.clientId,
        seq: peer.seq,
        cursor: peer.cursor ? structuredClone(peer.cursor) : null,
        state: carryShape(this.stateShape, peer.state, "presence") as State,
        updatedAt: peer.updatedAt,
      });
    }
    this.stateVersion++;
    this.cursorVersion++;
    this.cachedView = undefined;
  }

  /**
   * Applies one remote peer update, dropping out-of-order frames (`seq <= peer.seq`).
   * Returns `{ stateChanged, cursorChanged }` so the host knows whether to re-render views vs. only repaint cursors.
   */
  applyRemoteUpdate(
    clientId: string,
    seq: number,
    cursor: CursorPoint | null | undefined,
    state: Record<string, any> | undefined,
    updatedAt: number,
  ): { applied: boolean; stateChanged: boolean; cursorChanged: boolean } {
    if (clientId === this.clientId) return { applied: false, stateChanged: false, cursorChanged: false };
    const existing = this.peers.get(clientId);
    if (existing && seq <= existing.seq) return { applied: false, stateChanged: false, cursorChanged: false };

    const nextState =
      state !== undefined
        ? (carryShape(this.stateShape, { ...(existing?.state as any), ...state }, "presence") as State)
        : existing
          ? existing.state
          : (firstValues(this.stateShape) as State);
    const nextCursor = cursor !== undefined ? (cursor ? structuredClone(cursor) : null) : (existing?.cursor ?? null);

    const isNew = !existing;
    const stateChanged = isNew || !deepEquals(existing.state, nextState);
    const cursorChanged = isNew || !deepEquals(existing.cursor, nextCursor);

    this.peers.set(clientId, {
      clientId,
      seq,
      cursor: nextCursor,
      state: stateChanged ? nextState : existing!.state,
      updatedAt,
    });

    if (stateChanged) this.stateVersion++;
    if (cursorChanged) this.cursorVersion++;
    if (stateChanged || cursorChanged) this.cachedView = undefined;
    return { applied: true, stateChanged, cursorChanged };
  }

  /** Removes a peer immediately on disconnect / `presence:leave`. */
  applyRemoteLeave(clientId: string): boolean {
    if (!this.peers.delete(clientId)) return false;
    this.stateVersion++;
    this.cursorVersion++;
    this.cachedView = undefined;
    return true;
  }

  /** Clears all remote peers (e.g., on offline / sign-out). */
  clearPeers(): boolean {
    if (this.peers.size === 0) return false;
    this.peers.clear();
    this.stateVersion++;
    this.cursorVersion++;
    this.cachedView = undefined;
    return true;
  }

  /** Raw peer list for `CursorOverlay` (zero proxy overhead at 120 FPS). */
  rawPeers(): IterableIterator<PeerPresence<State>> {
    return this.peers.values();
  }

  /** Allocates the next strictly monotonic sequence number for outbound presence frames. */
  nextSeq(): number {
    this.seq++;
    this.self = { ...this.self, seq: this.seq };
    return this.seq;
  }

  /** Local presence payload for `join` frames on reconnect. */
  localPayload(): { seq: number; cursor: CursorPoint | null; state: Record<string, any> } {
    return {
      seq: this.nextSeq(),
      cursor: this.self.cursor ? structuredClone(this.self.cursor) : null,
      state: structuredClone(this.self.state as any),
    };
  }

  /** Read-only view exposed to features via `db.presence`. */
  view(): PresenceView<State> {
    const key = `${this.stateVersion}:${this.cursorVersion}`;
    if (this.cachedView && this.cachedViewKey === key) return this.cachedView;
    const peers = Object.freeze(
      [...this.peers.values()]
        .sort((a, b) => a.clientId.localeCompare(b.clientId))
        .map((p) => readOnly(p, "Presence", this.readable)),
    );
    this.cachedView = Object.freeze({
      self: readOnly(this.self, "Presence", this.readable),
      peers,
    });
    this.cachedViewKey = key;
    return this.cachedView;
  }
}
