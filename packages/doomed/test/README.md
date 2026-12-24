# `packages/doomed/test`

Bun test suites for the Doomed framework (`bun run test:headless` for fast zero-window suites, `bun run test:window` for OS-window / native-FFI / compiled-binary suites, or `bun test` for all). On macOS, desktop tests run with hidden off-screen windows by default (`DOOMED_HIDDEN=0` to show them).

## Harness helpers

| Path | Role |
| :--- | :--- |
| `app.ts`, `project.ts`, `proxy.ts` | End-to-end compiled app runner, temp project scaffold, and fault-injecting update proxy |
| `desktop/` | Platform window drivers (`macos.ts`, `linux.ts`, `windows.ts`, `index.ts`) |
| `fixtures/` | Shared test fixtures (`rare-problem.tsx`) |
| `leftovers.ts`, `wait.ts`, `measure.ts` | Process cleanup, polling helpers, and update-payload benchmark script |

## Suites

Test files (`*.test.ts`, `*.test.tsx`) cover UI layout/tokens/a11y/motion/kit, desktop window/GPU/scroll/text, web renderer, sync store/storage/transport/chaos, live updates/signing/Keychain, delivery pipeline, dev HMR, MCP media, and agent instruction/doc-lint contracts.
