# `@doomed/sync`

Opinionated offline-first sync engine with normalized collections, optimistic rebase-on-sync mutators, live presence, Range-Based Set Reconciliation (RBSR), server SDKs, and durable storage. Depends on `@doomed/protocol` and `@doomed/window` (for macOS Keychain FFI and IPC message types).

## Facade + subfolders (`src/`)

| Path | Role |
| :--- | :--- |
| `storage.ts` + `storage/` | Durable client storage contract beside `storage/sqlite.ts` (desktop `bun:sqlite` WAL) and `storage/idb.ts` (browser IndexedDB / OPFS SQLite + multi-tab leader) |
| `server.ts` + `server/` | Reference `doomed/server` facade beside `server/core.ts` (runtime-agnostic engine), `server/sqlite.ts` (`bun:sqlite` WAL), `server/durable-object.ts` (Cloudflare DO SQLite + Hibernatable WS), and `server/edge.ts` (`doomed/server/edge`, zero `bun:*`/`node:*` imports) |

## Core modules (`src/`)

- **Schema & client engine:** `schema.ts` (`collection`, `defineSync`), `rbsr.ts` (zero-clear Range-Based Set Reconciliation), `store.ts` (confirmed base + O(k) optimistic overlay), `presence.ts` (ephemeral peer state), `transport.ts` (universal HTTP push/pull + WS/SSE live client), plus re-exports `protocol.ts` and `richtext.ts` from `@doomed/protocol`.
- **Security:** `keychain-macos.ts` (prompt-free macOS Data Protection Keychain via FFI).
