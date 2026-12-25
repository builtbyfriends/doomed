# `@doomed/ui`

Headless, deterministic UI engine composed in five layers (Tokens → Foundations → Components → Features → Screens), plus `jsx-runtime`, the hot-swappable `program` runner, `test` harness, and sync/UI chaos fuzzer. Depends on `@doomed/protocol`, `@doomed/window`, and `@doomed/sync`.

## Facade + subfolder pairs (`src/`)

| Facade | Folder | Contents |
| :--- | :--- | :--- |
| `kit.ts` | `kit/` | Layer 2 `behaviors.ts`, anchored `positioning.ts`, `icons.ts`, `icon-path.ts` (SVG paths to parts), `path.ts`, `spans.ts`, `boxes.ts`, `match.ts`, `color.ts`, and Layer 3 `primitives.ts` / `primitives-extra.ts` / `pointer-controls.ts` |
| `motion.ts` | `motion/` | Post-layout `animator.ts`, multiplayer `cursors.ts`, drag velocity `gesture.ts`, `spring-point.ts`, biomechanical `pointer.ts`, and motion telemetry `inspect.ts` |
| `inspect.ts` | `inspect/` | `audit.ts`, WAI-ARIA `conformance.ts`, `agent-bridge.ts`, `chaos.ts`, `chaos-proxy.ts`, `drive.ts`, `marks.ts`, `perf.ts`, `recording.ts`, `redact.ts`, `simulation.ts`, `use.ts` |

## Core root modules (`src/`)

- **Model & JSX:** `feature.ts` (Layer 1 foundations, `feature()` with `derived`/`scoped`, `defineEvents()`, `app()`), `router.ts` (`screen()`, `createRouter()`), `jsx-runtime.ts`.
- **Execution & rendering:** `engine.ts` (deterministic state/sync engine, Salsa incremental `derived`), `components.ts` (prop memoization), `reuse.ts`, `layout.ts` / `bento.ts` / `fold.ts`, `focus.ts`, `surface.ts`, `screen.ts`, `start.ts`, `tidy.ts`.
- **App-process & testing:** `program.ts` + `watchdog.ts`, `drive-socket.ts`, `test.ts` (`AppTest` headless harness).
