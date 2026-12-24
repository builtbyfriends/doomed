# `packages/doomed/src/sync`

Opinionated offline-first sync engine with normalized collections, optimistic rebase-on-sync mutators, live presence, collaborative rich text, and Range-Based Set Reconciliation (RBSR).

## Facade + subfolders

| Path | Role |
| :--- | :--- |
| `storage.ts` + `storage/` | Durable client storage contract beside `storage/sqlite.ts` (desktop `bun:sqlite` WAL) and `storage/idb.ts` (browser IndexedDB / OPFS SQLite + multi-tab leader) |
| `server.ts` + `server/` | Reference `doomed/server` facade beside `server/core.ts` (runtime-agnostic engine), `server/sqlite.ts` (`bun:sqlite` WAL), `server/durable-object.ts` (Cloudflare DO SQLite + Hibernatable WS), and `server/edge.ts` (`doomed/server/edge`, zero `bun:*`/`node:*` imports) |

## Core modules

- **Schema & client engine:** `schema.ts` (`collection`, `defineSync`), `protocol.ts` (wire types), `rbsr.ts` (zero-clear Range-Based Set Reconciliation), `store.ts` (confirmed base + O(k) optimistic overlay), `presence.ts` (ephemeral peer state), `richtext.ts` (Eg-walker + FugueMax CRDT), `transport.ts` (universal HTTP push/pull + WS/SSE live client).
- **Security:** `keychain-macos.ts` (prompt-free macOS Data Protection Keychain via FFI).
- **Chaos & load testing:** `chaos.ts` (deterministic multi-client fuzzer with `ddmin` trace shrinking + mixed-version ghost-device chaos), `chaos-proxy.ts` (live HTTP/WS fault proxy, `HdrLatencyHistogram` with Coordinated Omission correction, and open-loop reconnect-storm benchmark).
