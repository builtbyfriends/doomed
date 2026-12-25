# `packages/doomed/src`

Core framework implementation. Top-level files hold the package exports and the two-process runtime bridge; each major subsystem lives in a domain folder (with a facade file beside it where applicable).

## Subsystems

| Path | Role |
| :--- | :--- |
| [`ui/`](ui/README.md) | Five-layer UI engine, layout, tokens, UI kit (`kit/`), motion (`motion/`), and inspection/testing (`inspect/`) |
| [`window/`](window/README.md) | Cross-platform window contract, shared-memory batching, and native macOS (`macos/`), Windows, and Linux hosts |
| [`sync/`](sync/README.md) | Normalized sync store, optimistic mutators, presence, CRDT `richText`, server SDK, and durable `storage/` |
| [`updater.ts`](updater.ts) + [`updater/`](updater/README.md) | Signed binary-delta live updates, release store, stream client, worker rebuild, launch handoff, receipts, incidents, and update server |
| `flags.ts` + `flags/` | Single-registry feature flags, channel/override resolution, and O(1) bitset + dev usage counter table (`FlagFastTable`) |
| `web/` | Standalone browser renderer (`index.ts`, `glide.ts`), CSS token emitter, and WebMCP mount (`doomed web`) |

## Root entrypoints & process bridge

- **Package exports:** `index.ts` (`doomed`), `experimental.ts` (`doomed/experimental`), `jsx-runtime.ts` (`doomed/jsx-runtime`), `test.ts` (`doomed/test`), `text.ts` (text metrics contract).
- **Two-process runtime:** `runtime.ts` (window-host process), `program.ts` (hot-swappable app process), `app-process.ts` (child lifecycle), `messages.ts` (IPC contract), `drawings.ts` (frame pacing), `drive-socket.ts` (live agent IPC), `data-directory.ts`, `replace-process.ts`, `watchdog.ts`.
