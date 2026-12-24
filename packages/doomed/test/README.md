# `packages/doomed/test`

Bun test suites for the Doomed framework (`bun run test:headless` for fast zero-window suites, `bun run test:window` for OS-window / native-FFI / compiled-binary suites, or `bun test` for all). On macOS the test windows open in front, so run them on a Mac that nobody is using (Mothership, not the MacBook Pro), one test file at a time. On Linux, run them with `xvfb-run -a bun test`.

With `DOOMED_TEST_INPUT=1`, as in these tests, `chooseFiles` opens no file dialog. Post a `files` event instead.

## Harness helpers

| Path | Role |
| :--- | :--- |
| `app.ts`, `project.ts`, `proxy.ts` | End-to-end compiled app runner, temp project scaffold, and fault-injecting update proxy |
| `desktop/` | Platform window drivers (`macos.ts`, `linux.ts`, `windows.ts`, `index.ts`) |
| `fixtures/` | Shared test fixtures (`rare-problem.tsx`) |
| `leftovers.ts`, `wait.ts`, `measure.ts` | Process cleanup, polling helpers, and update-payload benchmark script |

## Suites

Test files (`*.test.ts`, `*.test.tsx`) cover UI layout/tokens/a11y/motion/kit, desktop window/GPU/scroll/text, web renderer, sync store/storage/transport/chaos, live updates/signing/Keychain, delivery pipeline, dev HMR, MCP media, and agent instruction/doc-lint contracts.
