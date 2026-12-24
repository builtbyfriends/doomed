# `packages/doomed/src/ui`

Headless, deterministic UI engine composed in five layers (Tokens → Foundations → Components → Features → Screens).

## Facade + subfolder pairs

| Facade | Folder | Contents |
| :--- | :--- | :--- |
| `tokens.ts` | `tokens/` | Typed semantic core, `defineColor`/`definePalette`, `design.controls`, `color-math.ts` (OKLCH/P3), `palette.ts` (`fromPalette`), `dtcg.ts` (`fromDTCG`), `apca.ts` (APCA contrast & halation), and `cvd.ts` (Machado CVD) |
| `kit.ts` | `kit/` | Layer 2 `behaviors.ts`, anchored `positioning.ts`, `icons.ts`, `icon-path.ts` (SVG paths to parts), `path.ts`, `spans.ts`, `boxes.ts`, `match.ts`, `color.ts`, and Layer 3 `primitives.ts` / `primitives-extra.ts` / `pointer-controls.ts` (held, dragged and flicked) |
| `motion.ts` | `motion/` | Post-layout `animator.ts`, multiplayer `cursors.ts`, drag velocity `gesture.ts`, `spring-point.ts`, biomechanical `pointer.ts`, and motion telemetry `inspect.ts` |
| `inspect.ts` | `inspect/` | `audit.ts`, `design.ts` (`auditDesign`), `geometry.ts`, WAI-ARIA `conformance.ts`, `agent-bridge.ts`, `drive.ts`, `marks.ts`, `perf.ts`, `recorder.ts`, `recording.ts`, `simulation.ts`, `use.ts` |

## Core root modules

- **Model & schemas:** `fields.ts` (typed schemas & migrations), `feature.ts` (Layer 1 foundations, `feature()` with `derived`/`scoped`, `defineEvents()`, `app()`), `router.ts` (`screen()`, `createRouter()`).
- **Execution & rendering:** `engine.ts` (deterministic state/sync engine, Salsa incremental `derived` with early-cutoff, field/collection/widget read tracking, scoped/widget GC, typed events, `revertOnReject`), `components.ts` (prop memoization), `reuse.ts` (keyed element-tree diffing), `layout.ts` / `bento.ts` / `fold.ts` (layout, bento packing & narrow-window sidebar folding), `focus.ts` (roving/overlay focus routing), `surface.ts` (screen interaction & compositing), `screen.ts` (semantic control tree), `start.ts` (desktop process runner), `tidy.ts` (idle GC).
