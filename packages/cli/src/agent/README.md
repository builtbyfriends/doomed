# `packages/doomed/cli/agent`

Headless inspection, deterministic fuzzing, live driving, self-teaching guides, and doc-drift linting for AI agents and CI.

| Group | Files |
| :--- | :--- |
| **Session & loading** | `index.ts` (command dispatcher), `load.ts` (entry/API loader), `session.ts` (`dist/session.json` state), `path.ts` (SVG path sampling) |
| **Verification & fuzzing** | `rules.ts` + `rules/` (AST/lexical app rules), `analyze.ts` (`outline --deps --dead`), `feature-cache.ts` (incremental test cache + receipts), `explore.ts` + `explore/` (BFS, swarm DST, universal oracles, worker), `chaos.ts` |
| **Live driving & media** | `drive.ts` (`drive map`/`diff`/`audit`/`perf`/`wait`), `screenshot.ts` (PNG/JPEG/GIF + motion galleries), `picture.ts` (macOS or Linux drawing) |
| **Self-teaching docs** | `guide.ts` (`doomed guide <topic>` + HATEOAS schema), `doc-lint.ts` (`AGENTS.md` / `SKILL.md` / guide linter) |
