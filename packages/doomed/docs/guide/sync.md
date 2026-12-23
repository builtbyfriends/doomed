# Sync, Collections, Mutators & Presence (`defineSync`)

## Feature State vs Synced Collections
- **Feature `state`** is device-local UI state (`query`, `selected`, `draft`). Field constructors: `text()`, `secret()` (redacted everywhere), `number()`, `flag()`, `choice([...])`, `optional(...)`, `list(...)`, `map(...)`, `record({ ... })`, and collaborative `richText()` (opt-in Eg-walker + FugueMax CRDT). Compute derived values in `view` rather than storing them.
- **Synced `collections`** (`defineSync`) hold normalized server-synced domain records. Every record has a string primary key `id: text()`. Declare indexes with `collection("issues", { title: text(), status: choice(...) }, { indexes: { byStatus: ["status"] } })`.
- Read collections via `db.<col>.get(id)`, `.has(id)`, `.all()`, `.count()`, `.by(index, ...keys)` (O(1)), and `.hasPending(id)`.

## Optimistic Mutators & Rejections
- Mutators are pure synchronous functions `(tx, input, { now, actor }) => void` applied optimistically in 0 ms via a copy-on-write overlay, persisted immediately to SQLite WAL (desktop) or IndexedDB / `OpfsSqliteSyncStorage` (web), pushed idempotently over `POST /sync/push`, and rebased cleanly on `POST /sync/pull`.
- Optional `coalesceKey` coalesces consecutive unsent mutations; optional `inverse: (tx, input, ctx) => ({ name, input }) | null` enables origin-scoped collaborative `sync.undo()` / `sync.redo()` (`db.sync.canUndo`, `db.sync.canRedo`).
- Permanent server rejections (`throw reject(code, msg)`) roll back the optimistic edit automatically without blocking subsequent outbox mutations and invoke `onRejected(state, rejection, ctx)` on features.
- Read sync status via `db.sync` (`{ status, online, bootstrapped, pendingCount, lastSyncedAt, error, rejections, canUndo, canRedo }`).

## Actions, Timers, Checks & Presence
- **Actions** are the only code that mutates state: `run(s, input, { now, random, uid, db, mutate, sync, presence, uses })`. `uid()` generates a deterministic sortable ID identical across replay and server execution. Exceptions roll back state + optimistic mutations atomically.
- **Timers**: `timers: { tick: { every: (s, db) => s.running ? 1000 : null, run: (s, { now, mutate }) => { ... } } }`. Return `"frame"` for display-refresh ticks or `null` to stop.
- **Checks**: `(s, db, uses) => boolean` invariants enforced after every step (including optimistic/offline) and stripped from production builds.
- **Uses**: share features cleanly via `uses: { Other }` (`uses.Other.state`, `uses.Other.actions`).
- **Presence**: set `presence: { cursors: true, state: { name: text("User"), color: choice([...]) } }` for automatic 120 FPS spring-interpolated multiplayer cursors. Read `db.presence.peers` and update via `presence.set(...)` inside actions.
