# Vein Control Plane (Doomed App)

Native desktop & web operator console for viewing and interacting with **Vein** (`builtbyfriends/vein`) built on latest **Doomed**.

## Hard Boundaries
- **1 feature = 1 file** under `src/` (**≤300 lines**); pure views live in `src/components/` without `feature()` or `defineSync()`.
- All Vein state (`domains`, `bundles`, `receipts`, `ticks`, `serverMeta`) lives in `src/sync.ts`; `src/api.ts` implements Vein's formal `apply_quarantine_action` state machine deterministically for offline dev & tests.
- Live Vein HTTP integration (`GET /train/status`, `/quarantine`, `/quarantine/{id}/handoff`, `POST /train/tick`, `/quarantine/{id}/transition`, `/incidents/doomed`, `/releases/link`) lives strictly in `api-server.ts` (never call `fetch` inside `src/`).

## Do-Confirm Gate
1. `bun run outline` — verify 0 dead actions/state/mutators/collections.
2. `bun run check` — verify types, AST rules, a11y/contrast/ARIA audit, saved-shape, tests, and `explore`.
3. `bun run doc:lint` — verify `AGENTS.md` budget, local paths, and Unicode hygiene.

## Self-Teaching Docs
- `doomed guide <topic> --json` (`sync`, `ui`, `testing`, `evolution`, `delivery`, `drive`, `cli`, `mcp`)
- `vein guide <topic> --json` (`workflow`, `land`, `receipts`, `config`, `quarantine`, `incidents`, `cli`)
