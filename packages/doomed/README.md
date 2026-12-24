# `packages/doomed`

The `doomed` framework package (`doomed`, `doomed/server`, `doomed/test`, `doomed/jsx-runtime`, and the `doomed` CLI binary).

| Directory / File | Role |
| :--- | :--- |
| [`AGENTS.md`](AGENTS.md) | Compact app-author contract, worked example, and guide topic index (enforced by `bun run doc:lint`) |
| [`src/`](src/README.md) | Framework runtime, two-process updater, UI engine, OS window hosts, sync engine, and web renderer |
| [`cli/`](cli/README.md) | `doomed` CLI commands (`dev`, `build`, `web`, `dmg`, `publish`, `mcp`, `check`, `drive`, `guide`) |
| [`test/`](test/README.md) | Deterministic unit, desktop, sync, update, MCP, and doc-drift test suites |
| [`docs/guide/`](docs/guide/README.md) | On-demand topic cards served by `doomed guide <topic>` |
| `skills/` | Task-scoped `SKILL.md` playbooks (`doomed-feature-loop`, `doomed-interactions`, `vein-delivery-loop`, `doomed-incident-triage`) |
