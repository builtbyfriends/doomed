# `packages/doomed/src/updater`

Live-update pipeline paired with the [`../updater.ts`](../updater.ts) facade. Handles signed binary deltas, background executable patching, launch handoff, trial rollback, receipts, incidents, and the update server.

| File | Role |
| :--- | :--- |
| `delta.ts`, `release.ts` | Binary executable diff/patch (zstd) and signed release envelope format |
| `store.ts`, `stream.ts` | Persisted downloaded executables (`saved.json`) and live release stream client |
| `rebuild.ts`, `rebuild-worker.ts` | Off-thread executable patching and signature verification |
| `launch.ts` | Next-launch handoff to the latest verified executable with crash rollback |
| `receipt.ts`, `incidents.ts` | Ed25519/SSHSIG check receipt verification and rollback crash incident capture |
| `server.ts` | Update, release-channel (`canary`/`lkgr`), and incident ingestion HTTP server |
