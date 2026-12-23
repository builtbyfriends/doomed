# Vein Control Plane (`examples/vein`)

Native macOS desktop & browser UI built with **Doomed** using the **IBM Carbon Design System v11** (Gray 100 dark / White light, sharp 0px Swiss-grid geometry, Carbon UI Shell) for viewing and operating a live **Vein** (`builtbyfriends/vein`) optimistic branchless trunk server.

## Features
- **Train Overview:** Live KPI metrics, vector Two-Tier Pipeline Topology (`Canvas`), per-domain LKGR cards (`refs/lkgr/*`), one-click Tier-2 `POST /train/tick`, and tick history.
- **Bundles & Receipts Inspector:** Master-detail bundle queue with search, state/domain filters, and 4-tab inspector (`Overview`, `Receipts`, `Handoff & Diff`, `Replay`).
- **Quarantine & HIL Controls:** Enforces Vein's formal `apply_quarantine_action` transitions (`ClaimFix`, `FixPassed`, `FixFailed`, `EscalateHil`, `ParkWaiting`, `ResumeFromWait`, `Abandon`) with optimistic rollback on conflict.
- **Doomed Bridge & Incidents:** Switch live Vein endpoints (`https://vein.buildwithfriends.dev` or local `127.0.0.1:7420`), ingest Doomed canary crash incidents (`POST /incidents/doomed`), and link Doomed releases (`POST /releases/link`).

## Run
```sh
# 1. Start the live Vein-to-Doomed sync bridge (targets https://vein.buildwithfriends.dev by default)
bun run api
# Or run against local mock data: VEIN_MODE=mock bun run api

# 2. Launch desktop or browser app with instant state-preserving HMR
bun run dev
bun run dev:web

# 3. Verify everything (types, AST rules, audit, saved-shape, tests, explore)
bun run check
bun run doc:lint
```
