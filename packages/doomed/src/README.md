# `packages/doomed/src`

Thin public re-export surface for app authors importing `doomed`, composing the underlying workspace packages:

- [`@doomed/protocol`](../../protocol/README.md) — tokens, fields, flags, config, rich text, wire sync protocol
- [`@doomed/window`](../../window/README.md) — OS window hosts, shm batches, text metrics, two-process IPC
- [`@doomed/sync`](../../sync/README.md) — normalized sync store, server/edge SDK, SQLite/IDB storage, macOS Keychain
- [`@doomed/ui`](../../ui/README.md) — five-layer UI engine, kit, motion, inspect, `jsx-runtime`, `program`, `test`
- [`@doomed/updater`](../../updater/README.md) — signed binary-delta live updates and window-host runtime
- [`@doomed/web`](../../web/README.md) — standalone browser renderer and WebMCP mount
- [`@doomed/cli`](../../cli/README.md) — CLI commands, HMR dev server, AOT compiler, MCP server, and agent tools

## Entrypoints

- `index.ts` (`doomed`) & `experimental.ts` (`doomed/experimental`)
- `server.ts` (`doomed/server`) & `server-edge.ts` (`doomed/server/edge`)
- `test.ts` (`doomed/test`)
- `jsx-runtime.ts` (`doomed/jsx-runtime` & `doomed/jsx-dev-runtime`)
