# `packages/doomed`

The public `doomed` umbrella package (`doomed`, `doomed/server`, `doomed/server/edge`, `doomed/test`, `doomed/jsx-runtime`, and the `doomed` CLI binary), composing the layered `@doomed/*` packages.

| Directory / File | Role |
| :--- | :--- |
| [`AGENTS.md`](AGENTS.md) | Compact app-author contract, worked example, and guide topic index (enforced by `bun run doc:lint`) |
| [`src/`](src/README.md) | Thin public re-export entrypoints (`index.ts`, `server.ts`, `server-edge.ts`, `test.ts`, `jsx-runtime.ts`) |
| `bin/doomed.ts` | CLI bin entrypoint delegating to `@doomed/cli` |
| [`test/`](test/README.md) | Deterministic unit, desktop, sync, update, MCP, and doc-drift test suites |
| [`docs/guide/`](docs/guide/README.md) | On-demand topic cards served by `doomed guide <topic>` |
| `skills/` | Task-scoped `SKILL.md` playbooks (`doomed-feature-loop`, `doomed-interactions`, `vein-delivery-loop`, `doomed-incident-triage`) |
