# Tools

Repository maintenance scripts and mechanical governance tables (kept outside shipped package exports).

| File | Role |
| :--- | :--- |
| [`check-structure.ts`](check-structure.ts) | Enforces progressive-disclosure folder-shape rules (breadth, prefix folding, no stutter/catch-alls) and `docs-budget.tsv` byte ceilings (`bun run check:structure`) |
| [`docs-budget.tsv`](docs-budget.tsv) | Per-file byte ceilings for `AGENTS.md`, `SKILL.md`, `docs/guide/*.md`, and directory `README.md` signposts |
| [`run-tests.ts`](run-tests.ts) | Tiered test runner separating pure headless suites (`bun run test:headless`) from OS-window, native-FFI, and AOT-binary suites (`bun run test:window`) |
