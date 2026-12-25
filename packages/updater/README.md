# `@doomed/updater`

Live-update pipeline and window-host runtime (`src/index.ts` + `src/runtime.ts`). Handles signed binary deltas, background executable patching, launch handoff, trial rollback, receipts, incidents, and the update server. Depends on `@doomed/protocol`, `@doomed/window`, `@doomed/sync`, and `@doomed/ui`.

| File | Role |
| :--- | :--- |
| `src/index.ts` | `Updater` coordinator for live binary-delta downloads, trial swaps, and automatic rollback |
| `src/runtime.ts` | Long-lived window-host runtime orchestrating `openWindow`, `Updater`, `SyncTransport`, and `launch` |
| `src/delta.ts`, `src/release.ts` | Binary executable diff/patch (zstd) and signed release envelope format |
| `src/store.ts`, `src/stream.ts` | Persisted downloaded executables (`saved.json`) and live release stream client |
| `src/rebuild.ts`, `src/rebuild-worker.ts` | Off-thread executable patching and signature verification |
| `src/launch.ts` | Next-launch handoff to the latest verified executable with crash rollback |
| `src/receipt.ts`, `src/incidents.ts` | Ed25519/SSHSIG check receipt verification and rollback crash incident capture |
| `src/server.ts` | Update, release-channel (`canary`/`lkgr`), and crash report HTTP server. A report moves no channel until it's confirmed |
