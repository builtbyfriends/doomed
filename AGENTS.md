# Doomed (Contributor Guide)

Native desktop & web app framework written in TypeScript for Bun. **This file is for working on Doomed itself.** For building an app *with* Doomed, read [`packages/doomed/AGENTS.md`](packages/doomed/AGENTS.md).

## Route

Packages follow a strict directed DAG (leaf contracts → platform/sync → UI/updater/web → CLI → umbrella/add-ons):

- **Umbrella & app-author contract:** [`packages/doomed/README.md`](packages/doomed/README.md) · [`packages/doomed/src/README.md`](packages/doomed/src/README.md) · [`packages/doomed/test/README.md`](packages/doomed/test/README.md)
- **Leaf contracts (`@doomed/protocol`):** [`packages/protocol/README.md`](packages/protocol/README.md) — tokens, fields, config, rich text, wire sync protocol
- **Native OS windows & IPC (`@doomed/window`):** [`packages/window/README.md`](packages/window/README.md) — Metal/D2D/X11 hosts, shm batches, text metrics, two-process IPC
- **Sync engine & storage (`@doomed/sync`):** [`packages/sync/README.md`](packages/sync/README.md) — normalized store, server/edge SDK, SQLite/IDB storage, macOS Keychain
- **UI engine, kit, motion & inspect (`@doomed/ui`):** [`packages/ui/README.md`](packages/ui/README.md) — five-layer UI engine, `program`, `test`, `jsx-runtime`, chaos fuzzer
- **Live updater & runtime (`@doomed/updater`):** [`packages/updater/README.md`](packages/updater/README.md) — signed binary deltas, launch handoff, window-host runtime
- **Browser target (`@doomed/web`):** [`packages/web/README.md`](packages/web/README.md) — standalone zero-dependency web renderer & WebMCP
- **CLI, builds, dev HMR & agent tools (`@doomed/cli`):** [`packages/cli/README.md`](packages/cli/README.md) · [`packages/cli/src/agent/README.md`](packages/cli/src/agent/README.md)
- **Diffs, file tree & code colors (`@doomed/code`):** [`packages/code/README.md`](packages/code/README.md)
- **App-author docs & skills:** [`packages/doomed/AGENTS.md`](packages/doomed/AGENTS.md), [`packages/doomed/docs/guide/README.md`](packages/doomed/docs/guide/README.md), `packages/doomed/skills/`
- **Architecture & examples:** [`docs/README.md`](docs/README.md), [`examples/README.md`](examples/README.md), [`bench/README.md`](bench/README.md)

## Workflow

```sh
bun install
bun run test:headless                         # fast zero-window suite (~11s)
bun run test:window                           # OS-window (needs Screen Recording; use Mothership, one file at a time), native FFI/GPU & AOT binary suites
bun test                                      # full suite (macOS opens windows in front: use Mothership, one file at a time)
bun test packages/doomed/test/surface.test.tsx # targeted inner loop
bun run typecheck                             # type-check every workspace package in DAG order
bun run doc:lint                              # AGENTS.md, SKILL.md, and guide drift/budget/Unicode check
bun run check:structure                       # folder-shape & doc-budget check (tools/docs-budget.tsv)
bun run pack                                  # pack raw-TS tarballs to dist/packages/ (supports --url / --registry; no npm)
bun run check:experiments                     # red-flag gate: registry <-> experiments.tsv, stable-surface lock, bypass & dead-flag checks
bun run check:feature-gate                    # git diff gate vs origin/main: catches ungated new files, feat commits & unearned promotions
bun run experiments:sync                      # refresh static call-site counts & merge dev usage into tools/experiments.tsv
bun run experiments:graduate -- <key>         # remove graduated flag row & promote new exports/CLI commands in tools/stable-surface.tsv
bun run bench:headless                        # ~2s zero-window state, reactivity, sync & 5k-row perf benchmark
bun run bench:fast                            # ~17s AOT Metal benchmark (--save updates baseline)
```

## Folder-Shape & Progressive-Disclosure Invariants

Enforced mechanically by `bun run check:structure` ([`tools/check-structure.ts`](tools/check-structure.ts) + [`tools/docs-budget.tsv`](tools/docs-budget.tsv)):

- **Strict package DAG:** keep dependencies directed `@doomed/protocol` → `@doomed/window` → `@doomed/sync` → `@doomed/ui` → `@doomed/updater` / `@doomed/web` → `@doomed/cli` → `doomed`. Optional add-ons (`@doomed/code`) take `doomed` as a `peerDependency`.
- **Raw TypeScript source exports:** workspace packages export `./src/*.ts` directly (zero build step in dev/test; `bun run pack` packs raw `.ts` tarballs without npmjs.org).
- **Facade beside folder (`foo.ts` + `foo/`):** expose a subsystem's main entrypoint at `foo.ts` next to its internal `foo/` folder (e.g. `window/src/macos.ts` + `window/src/macos/`, `sync/src/storage.ts` + `sync/src/storage/`, `ui/src/{kit,motion,inspect}.ts` + `ui/src/{kit,motion,inspect}/`). Never stutter (`foo/foo.ts`).
- **Fold prefix clusters:** 3+ `x-*.ts` files, or `x.ts` + 2+ `x-*.ts` files, belong inside `x/` with the prefix stripped.
- **Directory breadth:** aim for ~15 non-test source files per directory under `packages/*/src/`; review above 25, fail above 40.
- **No catch-all folders:** never create `util/`, `utils/`, `misc/`, `helpers/`, or `common/`.
- **Doc freshness & budgets:** keep root `AGENTS.md` <= 8 KiB, keep every tracked doc within [`tools/docs-budget.tsv`](tools/docs-budget.tsv), never put `file:line` references or duplicated symbol inventories in markdown, and update `packages/cli/src/web.ts` stub filters and `packages/cli/src/compile.ts` `windowContract()` if native or IPC files move.

## Experiments & Feature Flags

Binary lifecycle (no alpha/beta stages) enforced mechanically by `bun run check:experiments`:

- **When to flag:** Gate new user-visible behavior, risky core changes, or multi-PR work; fixes, refactors, docs, and tests do not need flags.
- **Single registry + repo ledger:** Register one line in `packages/protocol/src/flags/registry.ts` (`FLAG_REGISTRY`) and one matching metadata row in [`tools/experiments.tsv`](tools/experiments.tsv). Read flags in O(1) via `flagEnabled("<key>")` from `@doomed/protocol/flags` (`FlagFastTable` bitset & dev hit counter).
- **Channel defaults & overrides:** Normal flags default **ON** in `local`/`dev` builds and **OFF** in releases (`canary`, `lkgr`, `stable`). Use `OPT_IN_ONLY` for half-landed multi-PR work and `LOCAL_ONLY` for dev-only internals. Precedence: `LOCAL_ONLY` guard → `DOOMED_FLAGS` (`all,-<key>`) → `doomed.config.ts` `experimental.<key>` / `allFlags: true` → channel default.
- **Experimental public APIs & surface lock:** New unstable APIs live under `doomed/experimental` (`packages/doomed/src/experimental.ts`), never `packages/doomed/src/index.ts`. [`tools/stable-surface.tsv`](tools/stable-surface.tsv) locks stable exports and CLI commands (enable `.githooks/pre-commit` with `bun run hooks:install`).
- **Graduate or kill:** Delete the key from `FLAG_REGISTRY`, drop flag-off branches, move graduated APIs to `packages/doomed/src/index.ts`, and run `bun run experiments:graduate -- <key>`. Run `bun run experiments:sync` to refresh `static_sites` and dev usage.
