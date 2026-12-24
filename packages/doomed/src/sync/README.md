# `packages/doomed/src/sync`

Opinionated offline-first sync engine with normalized collections, optimistic rebase-on-sync mutators, live presence, and collaborative rich text.

## Facade + subfolder

| Path | Role |
| :--- | :--- |
| `storage.ts` + `storage/` | Durable storage contract beside `storage/sqlite.ts` (desktop `bun:sqlite` WAL + file auth) and `storage/idb.ts` (browser IndexedDB / OPFS SQLite + multi-tab leader) |

## Core modules

- **Schema & client engine:** `schema.ts` (`collection`, `defineSync`), `protocol.ts` (wire types), `store.ts` (confirmed base + O(k) optimistic overlay), `presence.ts` (ephemeral peer state), `richtext.ts` (Eg-walker + FugueMax CRDT), `transport.ts` (universal HTTP push/pull + WS/SSE live client).
- **Server & security:** `server.ts` (reference `doomed/server` SDK), `keychain-macos.ts` (prompt-free macOS Data Protection Keychain via FFI).
- **Chaos testing:** `chaos.ts` (deterministic multi-client fuzzer), `chaos-proxy.ts` (live HTTP/WS fault injector).
