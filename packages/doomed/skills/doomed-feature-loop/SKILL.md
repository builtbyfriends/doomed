---
name: doomed-feature-loop
description: End-to-end Doomed feature implementation loop — build a feature with invariants, fuzz with explore, export deterministic tests, and emit a signed check receipt.
---

# Doomed Feature Loop

Use this playbook whenever implementing or modifying a feature in a Doomed app.

## 1. Orient Before Editing
- Inspect current features, dependencies, and dead code:
  ```sh
  doomed outline --deps --dead --json
  ```
- Pull only the guides you need: `doomed guide sync --json` or `doomed guide ui --json`.

## 2. Implement Under Hard Boundaries
- Keep 1 feature = 1 file under `src/` (**≤300 lines**); extract reusable pure JSX into `src/components/`.
- Put shared records and optimistic writes in `defineSync` (`collections` + pure `mutators`), computed projections in `derived`, multi-instance panes in `scoped: true` features, and cross-feature pub/sub in `defineEvents`.
- Add at least one `checks` invariant per feature covering optimistic & offline state.
- If renaming/changing persisted fields or collections, add `was(...)` / `dropped` (`doomed guide evolution --json`).
- Bind optimistic local UI rollback via `sync.revertOnReject(mid, patch)` (plus `onRejected` for user-facing error banners).

## 3. Probe & Export Deterministic Tests
- Exercise the flow headlessly (`doomed map`, `doomed press`, `doomed type`, `doomed assert`) or write `<feature>.test.ts` directly.
- Optional: capture an interactive flow straight to disk via `doomed save-test src/<feature>.test.ts "<promise>"`.
- Run invariant fuzzing and catch edge states early:
  ```sh
  doomed explore --runs 100 --json
  ```
  If `explore` finds a failure, follow its `next_actions` (`doomed explore --replay dm1_...`), turn `testSnippet` into a permanent `.test.ts` test, and fix the bug.

## 4. Look at It
- Bring the app to each screen you changed, then run `doomed shot screen.png` and `doomed shot dark.png --theme dark`, and open the pictures.
- Go through the list "Look at it" in `doomed guide ui`. Fix what you find, and take the pictures again. A test can't see that a screen is ugly.

## 5. Do-Confirm Gate (Before Landing)
Confirm every item passes with `ok: true` and `0` issues:
1. `doomed outline --deps --dead --json` -> `dead: []`
2. `doomed audit --motion --json` -> `ok: true`
3. `doomed check --runs 100 --sign-receipt --json` -> `ok: true`, writes `dist/check-receipt.json`
4. Follow `next_actions` in the JSON output to land via Vein or publish to canary.
