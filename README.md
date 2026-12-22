# Burger

A framework for native desktop apps, written only in TypeScript for Bun. An app installs from a `.dmg` and then updates itself while it is open: no button, no download prompt, no restart. There is no webview and no Rust, Swift or C to build.

It runs on macOS, Linux with X11 or XWayland, and Windows, and needs Bun 1.5 or later (`bun upgrade`).

## Making an app

An app is a config file and a module with a `start` function. `examples/square` is a complete one, and is what the tests run.

```ts
// burger.config.ts
import { defineConfig } from "burger";

export default defineConfig({
  id: "com.example.hello",
  name: "Hello",
  version: "1.0.0",
  entry: "src/app.ts",
  window: { width: 640, height: 480, background: 0x14141a },
  updates: { server: "https://updates.example.com" },
});
```

```ts
// src/app.ts
import type { AppContext } from "burger";

export function start({ window }: AppContext) {
  window.draw([{ x: 220, y: 140, width: 200, height: 200, color: 0xff5a36 }]);
}
```

| Command | |
| --- | --- |
| `burger dev` | Run the app from its TypeScript, without updates |
| `burger start` | Build the app and open it |
| `burger build` | Compile the app to one executable in `dist/` |
| `burger dmg` | Package the app for macOS as a disk image in `dist/` |
| `burger server` | Run the update server |
| `burger publish` | Push the app's current code to every installed app |

## Trying the sample

```sh
bun install
cd examples/square
bun run dmg              # open dist/Square.dmg and drag Square to Applications
bun run server           # leave this running, and open Square
bun run publish-update   # in another terminal, after changing src/app.ts
```

On Linux and Windows, use `bun run start` instead of the `.dmg`.

`bun run test` in the main folder needs a desktop. Without one on Linux, use `xvfb-run bun test`.

## How updates work

The `entry` module is the part that updates replace. `burger publish` bundles it into one JavaScript module, which is the same for every platform, signs it, and sends it to the server. Every open app keeps a connection to the server, so it gets the update at once. It stops the old version and starts the new one in the same process and window.

- Nothing announces an update, unless `updates.showSteps` is on. Then the title bar shows it downloading, installing and done, and each step is held for a second so that you can follow it. The sample has this on.
- `state` is passed from each version to the next.
- `start` can return a function that undoes what it started, such as timers.
- An app that was closed or offline gets the latest update when it connects again. Until then it opens with the last update it had.
- **Broken updates are undone.** If an update can't load, or has an error in its first 5 seconds, the version before it comes back. If it takes the whole app down in that time, the next launch skips it.
- **Only you can send updates.** An app's first build makes a key pair in `keys/`. Keep that folder out of git. Apps only run updates signed with that private key. The server only has the public key, so someone who breaks into it still can't send code to your users.

**Back up `keys/update-private.pem`.** Installed apps can't be updated without it.

## Releasing for macOS

By default the app is signed without a certificate, so macOS blocks it on other Macs until the user allows it in System Settings. For a release that opens normally, with a Developer ID certificate from a paid Apple Developer account:

```sh
xcrun notarytool store-credentials burger   # once
MAC_SIGN_IDENTITY="Developer ID Application: …" MAC_NOTARY_PROFILE=burger burger dmg
```

Updates don't change the `.app`, so they need no new signature or notarization from Apple.

## How it fits together

| Path | Role |
| --- | --- |
| `packages/burger/src/index.ts` | What apps import |
| `packages/burger/src/runtime.ts` | Opens the window and starts the app |
| `packages/burger/src/updater.ts` | Checks, starts, keeps and undoes updates |
| `packages/burger/src/live.ts` | Swaps one version for another |
| `packages/burger/src/window/` | Window, events and drawing: AppKit on macOS, X11 on Linux, Win32 on Windows |
| `packages/burger/src/server.ts` | Keeps the latest release and pushes it |
| `packages/burger/cli/` | The commands |
| `packages/burger/test/` | Builds the sample, opens it, and watches its window from outside the process |
| `examples/square/` | The sample app |

TypeScript checks for window events 60 times a second. Between checks, JavaScript timers and I/O keep running.

## Limits

- Bun interprets updated code instead of running it as machine code. In one test, a tight arithmetic loop ran about 18 times slower, and creating and sorting objects about 1.4 times slower.
- Only the app's `entry` module and what it imports update live. Changes to `burger.config.ts`, the framework or Bun itself need a new build and a restart.
- Every open app gets each update at once. There are no gradual releases yet.
- An update that freezes the app, or crashes it after its first 5 seconds, isn't undone. The fix for a late crash still arrives while the app is open.
- The server is one process that keeps one release. It has no HTTPS, so put it behind a proxy that does.
- The `.dmg` only runs on the kind of Mac that built it, Apple silicon or Intel.
- Every version that was loaded stays in memory until the app closes.
- TypeScript can't check calls into the operating system. A wrong signature can crash the app instead of throwing an error.
- On macOS and Windows, JavaScript timers and updates wait while a window is being resized or a menu is open.
- `bun compile` is experimental and builds only for the platform it runs on.
- An app has one window and can only draw rectangles.
