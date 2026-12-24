# Tools

Repository maintenance scripts and mechanical governance tables (kept outside shipped package exports).

| File | Role |
| :--- | :--- |
| [`check-structure.ts`](check-structure.ts) | Enforces progressive-disclosure folder-shape rules (breadth, prefix folding, no stutter/catch-alls) and `docs-budget.tsv` byte ceilings (`bun run check:structure`) |
| [`check-experiments.ts`](check-experiments.ts) | Red-flag governance gate: enforces `FLAG_REGISTRY` ↔ `experiments.tsv` parity, `stable-surface.tsv` lock, bypass/dead-flag scans, git diff feature gate (`--diff` / `--staged`), `--sync`, and `--graduate` |
| [`docs-budget.tsv`](docs-budget.tsv) | Per-file byte ceilings for `AGENTS.md`, `SKILL.md`, `docs/guide/*.md`, and directory `README.md` signposts |
| [`experiments.tsv`](experiments.tsv) | Repo-resident metadata and dev usage ledger (`mode`, `ui`, `owner`, `added`, `target`, `static_sites`, `dev_uses`) for active feature flags |
| [`stable-surface.tsv`](stable-surface.tsv) | Locked stable export & CLI command manifest with `grandfathered` or `graduated:<flag>` provenance (blocks features from skipping experiments) |
| [`run-tests.ts`](run-tests.ts) | Tiered test runner separating pure headless suites (`bun run test:headless`) from OS-window, native-FFI, and AOT-binary suites (`bun run test:window`) |
