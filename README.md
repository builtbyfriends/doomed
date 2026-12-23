# Doomed

[![Doomed intro video](docs/media/doomed-ink.webp)](docs/media/doomed-ink.mp4)

[Watch with audio](docs/media/doomed-ink.mp4)

A native desktop app framework written in TypeScript for Bun. Apps compile ahead of time to native machine code (no webview, no Rust, Swift, or C toolchain), ship as a standard `.dmg`, and apply signed live updates in place without restarting.

Requires Bun 1.5 or later (`bun upgrade`).

Live update demo: `examples/growing-shop` upgrading from v1 to v10 in place without closing the window or losing state ([video](docs/media/shop-v1-to-v10.mp4)):

[![Shop app applying nine live updates in place without closing the window](docs/media/shop-v1-to-v10.webp)](docs/media/shop-v1-to-v10.mp4)

## Benchmarks

Identical app (two text inputs and a 5,000-row filterable list) across frameworks, measured from display capture on an Apple M5 Pro (120 Hz). Lower is better except FPS; best per row is bold.

| Metric | Doomed | Electron | Tauri | Electrobun | SwiftUI | Rune | Blood |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Launch | 199 ms | 308 ms | 352 ms | 391 ms | 385 ms | 274 ms | **189 ms** |
| Key press to screen (p50) | 20 ms | 19 ms | 22 ms | 24 ms | 24 ms | **17 ms** | **17 ms** |
| Key press to screen (p95) | 28 ms | 21 ms | 27 ms | 26 ms | 28 ms | **20 ms** | 21 ms |
| Filter 5,000 rows | 19 ms | 25 ms | 24 ms | 26 ms | 36 ms | 20 ms | **17 ms** |
| Scrolling (FPS) | **120** | **120** | 116 | 117 | 116 | 116 | 119 |
| Scrolling (late frames) | **0%** | 0.4% | 3.7% | 2.8% | 3.2% | 3.2% | 0.7% |
| Scrolling CPU | 33% | 54% | 63% | 55% | 30% | 27% | **15%** |
| Memory after use | 94 MB | 260 MB | 385 MB | 384 MB | **35 MB** | 168 MB | 169 MB |
| Download (`.dmg`) | 18.9 MB | 130.6 MB | 1.9 MB | 33.5 MB | **0.07 MB** | 15.3 MB | 1.0 MB |

For dense animations, packed `Canvas` batches (`rects`, `circles`, `lines`) write directly into zero-copy shared memory rendered via Metal instancing, holding 120 FPS up through 128,000 moving squares (`bun run bench:fast`).

Blood was captured in a separate run, and differences of a few milliseconds are within display-capture noise. See [bench/README.md](bench/README.md) for methodology and [bench/results/](bench/results) for raw runs.

## Getting started

An app consists of a `doomed.config.ts` file and an entry module exporting a default `app(...)`. See `examples/shop` for a full CRUD app with a backend, `examples/board` for a long list and interactive canvas, and [AGENTS.md](packages/doomed/AGENTS.md) for the programming model.

```ts
// doomed.config.ts
import { defineConfig } from "doomed";

export default defineConfig({
  id: "com.example.hello",
  name: "Hello",
  version: "1.0.0",
  entry: "src/app.tsx",
  server: "https://api.example.com",
  window: { width: 640, height: 480 },
  updates: { server: "https://updates.example.com" },
});
```

```tsx
// src/app.tsx
import { app, feature, number, Press } from "doomed";

const Counter = feature("counter", {
  state: { count: number() },
  actions: { increment: { run: (s) => { s.count++; } } },
  view: (s, a) => <Press label={`Count: ${s.count}`} onPress={() => a.increment()} />,
});

export default app({ title: "Hello", features: [Counter], view: () => <Counter /> });
```

Apps compose from design tokens up through foundations, components, features, and screens (see [docs/design.md](docs/design.md)):

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/layers-dark.svg">
  <img src="docs/images/layers-light.svg" alt="Architecture layers: design tokens, foundations, components, features, and screens.">
</picture>

Humans, agents, and screen readers interact with the same semantic labels:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/views-dark.svg">
  <img src="docs/images/views-light.svg" alt="Shared semantic representation across the rendered UI, agent output, and screen reader labels.">
</picture>

Configure `tsconfig.json` with `"jsx": "react-jsx"` and `"jsxImportSource": "doomed"`.

| Command | Description |
| --- | --- |
| `doomed start` | Compile and launch the app |
| `doomed build` | Compile a standalone executable into `dist/` |
| `doomed dmg` | Package a macOS `.dmg` installer into `dist/` |
| `doomed server` | Run the update server |
| `doomed publish` | Build, sign, and publish a binary delta update |
| `doomed check` | Run type checking, lint rules, tests, and randomized exploration |

Run `doomed` with no arguments to see all headless inspection and driving commands. See [docs/features.md](docs/features.md) for the full feature list.

## Examples & testing

Run the shop sample across separate terminals:

```sh
bun install
cd examples/shop
bun run api              # mock backend API
bun run server           # update server
bun run start            # build and launch the app
bun run publish-update   # push a live update after editing src/
```

Other examples:

- `examples/growing-shop`: ten sequential versions of a shop app; `bun run record` launches v1, streams all updates to it, and captures screenshots on macOS.
- `examples/square`: minimal canvas app (`bun run dmg` builds a `.dmg`).

Testing & benchmarks:

- `bun run test`: runs the test suite (requires a desktop session). On macOS, test windows open off-screen without a Dock icon or focus; set `DOOMED_HIDDEN=0` to show them. On Linux, run under `xvfb-run bun test`.
- `bun packages/doomed/test/measure.ts`: measures update payload sizes and swap latency.
- `bun run bench:fast`: ~17s AOT benchmark covering launch, typing, 5k-row filtering, 120 Hz scrolling, 250–128k moving squares, idle CPU, and memory (`--save` updates the saved baseline).

## How live updates work

A running Doomed app splits into two processes:

- **Window host**: owns the native OS window, rendering (CoreGraphics + Metal on macOS), input handling, and HTTP requests. Runs unchanged until the app exits.
- **App process**: runs the AOT-compiled application code, state engine, and layout, sending draw lists and zero-copy shared memory batches to the window host.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/update-dark.svg">
  <img src="docs/images/update-light.svg" alt="Live update lifecycle across the window host and app process.">
</picture>

When you run `doomed publish`:

1. The CLI compiles the next AOT executable, computes a binary delta from the previous release, signs it, and uploads it to the update server.
2. Connected apps receive the delta immediately, patch their local binary in the background, write the new executable to the app data directory, and verify its signature.
3. The window host spawns the new executable headlessly. Once ready, the previous app process hands off its state and exits, and the new process takes over the live window.

On the next launch, the installed bundle boots directly into the latest downloaded executable, updating the window host, framework, `doomed.config.ts`, and Bun runtime together without modifying the installed `.app` bundle. Executables trim unused Bun features automatically, and updates pull in newly needed ones.

Key guarantees:

- **Sequential deltas with full fallback**: updates chain version-to-version; clients behind by multiple versions apply deltas in order, or download the full executable if it is smaller or no delta path exists.
- **Hot swap vs. restart**: app code updates apply live immediately; changes to the Bun version or the window/app IPC contract wait for the next launch.
- **Preserved state**: feature state, cached reads, in-flight requests, and active text input carry across swaps.
- **Automatic rollback**: if an update fails to boot, exceeds a 3-second startup timeout, or crashes within 5 seconds (live or on launch), Doomed reverts to the previous version.
- **Offline safe**: dropped connections leave the current version running and resume when reconnected.
- **Signed binaries**: the first build generates a key pair under `keys/`. Clients verify updates against the embedded public key; the update server never holds the private key.
- **Silent by default**: set `updates.showSteps: true` in `doomed.config.ts` to show update progress in the title bar.

> **Important:** Back up `keys/update-private.pem` and `releases/`, and never commit the private key. `releases/` stores prior release executables (~20 MB each, used to compute binary deltas) and `state.json` (used to validate schema migrations). Old release binaries that no clients run can be pruned to speed up publishing, but losing the private key permanently prevents updating installed clients.

## State persistence

State is persisted to the app data directory within 250 ms of changes and flushed on exit. `doomed publish` validates state compatibility against every prior built or published release and blocks publishing if existing user state would be dropped, listing the affected fields and migration helpers (see [AGENTS.md](packages/doomed/AGENTS.md#saved-state)).

## macOS signing & notarization

Default builds are ad-hoc signed, so Gatekeeper will block them on other Macs until explicitly allowed. To sign and notarize with an Apple Developer ID certificate:

```sh
xcrun notarytool store-credentials doomed   # one-time setup
MAC_SIGN_IDENTITY="Developer ID Application: …" MAC_NOTARY_PROFILE=doomed doomed dmg
```

Set `MAC_SIGN_IDENTITY` when running `doomed publish` so live updates are signed with the same identity.

## Constraints

- **Host-platform compilation**: Bun AOT compiles for the host OS/architecture, so publish separately from each target platform (e.g., Apple Silicon macOS, Linux).
- **Stable identity**: never change `id` in `doomed.config.ts` or rotate signing keys after release; clients reject mismatched updates.
- **HTTPS**: deploy the update server behind a TLS-terminating reverse proxy.
- **Strict AOT builds**: avoid `eval`, `new Function`, and `Function.prototype.toString()` in app code. Builds strip the JS interpreter and function source strings.
