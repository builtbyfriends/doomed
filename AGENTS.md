# Doomed (Contributor Guide)

Native desktop & web app framework written in TypeScript for Bun. **This file is for working on Doomed itself.** For building an app *with* Doomed, read [`packages/doomed/AGENTS.md`](packages/doomed/AGENTS.md).

## Route

- **Framework overview & subsystems:** [`packages/doomed/README.md`](packages/doomed/README.md)
  - Runtime, entrypoints & live updater: [`packages/doomed/src/README.md`](packages/doomed/src/README.md) · [`packages/doomed/src/updater/README.md`](packages/doomed/src/updater/README.md)
  - UI engine, kit, motion & inspection: [`packages/doomed/src/ui/README.md`](packages/doomed/src/ui/README.md)
  - Native OS windows & Metal/D2D/X11 hosts: [`packages/doomed/src/window/README.md`](packages/doomed/src/window/README.md)
  - Sync engine, storage & Keychain: [`packages/doomed/src/sync/README.md`](packages/doomed/src/sync/README.md)
  - CLI, builds, dev HMR & agent tools: [`packages/doomed/cli/README.md`](packages/doomed/cli/README.md) · [`packages/doomed/cli/agent/README.md`](packages/doomed/cli/agent/README.md)
  - Test harness & suites: [`packages/doomed/test/README.md`](packages/doomed/test/README.md)
- **Diffs, file tree & code colors:** [`packages/code/README.md`](packages/code/README.md)
- **App-author docs & skills:** [`packages/doomed/AGENTS.md`](packages/doomed/AGENTS.md), [`packages/doomed/docs/guide/README.md`](packages/doomed/docs/guide/README.md), `packages/doomed/skills/`
- **Architecture & examples:** [`docs/README.md`](docs/README.md), [`examples/README.md`](examples/README.md), [`bench/README.md`](bench/README.md)

## Workflow

```sh
bun install
bun run test:headless                         # fast zero-window suite (~12s)
bun run test:window                           # OS-window (needs Screen Recording; use Mothership, one file at a time), native FFI/GPU & AOT binary suites
bun test                                      # full suite (macOS opens windows in front: use Mothership, one file at a time)
bun test packages/doomed/test/surface.test.tsx # targeted inner loop
bun run doc:lint                              # AGENTS.md, SKILL.md, and guide drift/budget/Unicode check
bun run check:structure                       # folder-shape & doc-budget check (tools/docs-budget.tsv)
bun run bench:headless                        # ~2s zero-window state, reactivity, sync & 5k-row perf benchmark
bun run bench:fast                            # ~17s AOT Metal benchmark (--save updates baseline)
```

## Folder-Shape & Progressive-Disclosure Invariants

Enforced mechanically by `bun run check:structure` ([`tools/check-structure.ts`](tools/check-structure.ts) + [`tools/docs-budget.tsv`](tools/docs-budget.tsv)):

- **Facade beside folder (`foo.ts` + `foo/`):** expose a subsystem's main entrypoint at `foo.ts` next to its internal `foo/` folder (e.g. `window/macos.ts` + `window/macos/`, `sync/storage.ts` + `sync/storage/`, `updater.ts` + `updater/`, `ui/{kit,motion,inspect}.ts` + `ui/{kit,motion,inspect}/`). Never stutter (`foo/foo.ts`).
- **Fold prefix clusters:** 3+ `x-*.ts` files, or `x.ts` + 2+ `x-*.ts` files, belong inside `x/` with the prefix stripped.
- **Directory breadth:** aim for ~15 non-test source files per directory under `packages/doomed/src/` and `packages/doomed/cli/`; review above 25, fail above 40.
- **No catch-all folders:** never create `util/`, `utils/`, `misc/`, `helpers/`, or `common/`.
- **Doc freshness & budgets:** keep root `AGENTS.md` <= 8 KiB, keep every tracked doc within [`tools/docs-budget.tsv`](tools/docs-budget.tsv), never put `file:line` references or duplicated symbol inventories in markdown, and update `packages/doomed/cli/web.ts` stub filters and `packages/doomed/cli/compile.ts` `windowContract()` if native or IPC files move.
