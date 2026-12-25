# Sync, State Model, Derived, Scoped Features & Events

## Feature State, `derived`, `scoped` & `defineEvents`
- **Feature `state`** is device-local UI state (`query`, `selected`, `draft`). Field constructors: `text()`, `secret()` (redacted everywhere), `number()`, `flag()`, `choice([...])`, `optional(...)`, `list(...)`, `map(...)`, `record({ ... })`, and collaborative `richText()` (opt-in Eg-walker + FugueMax CRDT).
- **Incremental `derived`** (Salsa DAG): declare `derived: { visible: (s, db, uses, d) => ... }` on a feature instead of filtering/sorting inline in `view`. Dependencies are tracked per state field, collection, and upstream derived cell with `deepEquals` early-cutoff. Read via the 5th arg of `view`/`shortcuts`, 4th arg of `checks`, `context.derived`, and `uses.<as>.derived`.
- **Scoped multi-instance features (`scoped: true`)**: mount 0..N isolated instances with `<Editor key={id} id={id} ...props />` (addressed as `"editor:<id>.<action>"`). Instances get full `state`, `derived`, `sync`, `uses`, `timers`, `checks`, `on`, `onRejected`, `context.scopeId`, and automatic unmount GC (set `keepAlive: true` to retain state while sleeping timers).
- **Pass a used feature to a component**: `const Page = ({ state, actions }: Used<typeof Inbox>) => ...` and `<Page {...uses.Inbox} />`.
- **Typed synchronous events (`defineEvents`)**: decouple cross-feature communication without circular `uses`: declare `const events = defineEvents({ orderPlaced: { orderId: text() } })`, attach `events` to features, emit via `context.emit.orderPlaced(...)`, and handle via `on: { orderPlaced: (s, payload, ctx) => ... }` (atomic rollback with emitter, delivered to singletons and mounted scoped instances).

## Synced Collections, Mutators & Rejections (`defineSync`)
- **Synced `collections`** hold normalized server-synced records (`id: text()` primary key). Declare indexes with `collection("issues", { title: text(), status: choice(...) }, { indexes: { byStatus: ["status"] } })`. Read via `db.<col>.get(id)`, `.has(id)`, `.all()`, `.count()`, `.by(index, ...keys)` (O(1)), and `.hasPending(id)`. Views track exact collections, `db.sync`, and `db.presence` accessed.
- **Optimistic mutators** are pure synchronous `(tx, input, { now, actor }) => void` applied in 0 ms via a copy-on-write overlay, persisted to SQLite WAL (desktop) or IndexedDB / `OpfsSqliteSyncStorage` (web), pushed idempotently over `POST /sync/push`, and rebased on `POST /sync/pull`. With client view records (`cvr`, on with `scopeFilter`), a restarted server sends only differences (RBSR). Without them, one that lost its data sends all rows again.
- Optional `coalesceKey` coalesces unsent tail mutations; optional `inverse` enables origin-scoped `sync.undo()` / `sync.redo()`.
- **Mutation-bound optimistic UI**: `mutate.<name>(input)` returns the pending `mutationId: number`. Bind local rollback with `sync.revertOnReject(mid, { draft: prev, open: true })` (serializable across hot-swaps, auto-applied before `onRejected` on permanent rejection, auto-pruned on confirmation).
- **Rejections**: in a server mutator, `throw reject(code, message)` if a change isn't allowed. The client rolls it back and runs `onRejected`. After any other error, the client tries again. The 5th time (`maxMutationAttempts`), the change is rejected with the code `"failed"`. Backend errors don't count.
- **Rich text**: records in a `list()` with `richText()` need an `id`, so that merges match them. `compactRichText(doc)` drops old history.
- **Sync server adapters**: `"doomed/server"` provides `createSyncServer` with `memorySyncBackend` and `sqliteSyncBackend`; `"doomed/server/edge"` (zero Node/Bun imports) provides `durableObjectSyncBackend` + `createDurableObjectSyncAdapter` for Cloudflare Durable Objects SQLite + Hibernatable WebSockets.

## Actions, Timers, Checks & Presence
- **Actions**: `run(s, input, { now, random, uid, scopeId, db, mutate, sync, presence, derived, emit, ui, uses })`. Exceptions roll back state, emitted listeners, pending reverts, and optimistic mutations atomically.
- **Timers**: `every: (s, db) => number | "frame" | null`, `run: (s, ctx) => void`.
- **Checks**: `(s, db, uses, derived) => boolean` invariants enforced after every step and stripped from production builds.
- **Presence**: `presence: { cursors: true, state: { ... } }` drives 120 FPS spring-interpolated remote cursors (`db.presence.peers`, `presence.set(...)`). `scopeFilter` only checks rows, so a server with it, `authenticate`, and presence needs `canJoin: (scopes, actor) => boolean` to say who sees and sends presence.
