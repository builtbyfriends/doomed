# Doomed

A framework for native desktop apps, written only in TypeScript for Bun. An app installs from a `.dmg` and then updates itself while it is open: no button, no download prompt, no restart. The app's code is machine code, both as installed and after every update. There is no webview and no Rust, Swift or C to build.

It needs Bun 1.5 or later (`bun upgrade`).

## Making an app

An app is a config file and a module with a `start` function. `examples/square` is a complete one.

```ts
// doomed.config.ts
import { defineConfig } from "doomed";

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
import type { AppContext } from "doomed";

export function start({ window, state }: AppContext) {
  window.draw([{ x: 220, y: 140, width: 200, height: 200, color: 0xff5a36 }]);
}
```

| Command | |
| --- | --- |
| `doomed start` | Build the app and open it |
| `doomed build` | Build the app as one executable in `dist/` |
| `doomed dmg` | Package the app for macOS as a disk image in `dist/` |
| `doomed server` | Run the update server |
| `doomed publish` | Push what changed in the app's code to every installed app |

## Trying the sample

```sh
bun install
cd examples/square
bun run dmg              # open dist/Square.dmg and drag Square to Applications
bun run server           # leave this running, and open Square
bun run publish-update   # in another terminal, after changing src/app.ts
```

On Linux, use `bun run start` instead of the `.dmg`.

`bun run test` in the main folder needs a desktop. On macOS the windows open far off screen, without a Dock icon or taking focus, so nothing gets in your way. `DOOMED_HIDDEN=0 bun run test` shows them. On Linux, `xvfb-run bun test` keeps the windows off your screen. `bun packages/doomed/test/measure.ts` prints the size and speed of updates.

## How updates work

An open app is two processes. One has the window and never changes. The other runs the app's code, compiled ahead of time, and tells the first what to draw.

1. `doomed publish` compiles the app's next executable, and signs and sends only the difference from the one before it.
2. The app keeps a connection to the server, so it gets the difference at once. In the background it makes the next executable from the one it has, saves it next to the app's data, and checks that it is exactly what was signed.
3. It starts the new executable as a second process, without a window. Once that is ready, the old code stops, hands over its `state`, and the new code continues in the same window.

The installed app itself is never replaced or changed. An executable only has the parts of Bun that the app uses, and an update brings along any others that it needs.

- **Updates apply in order.** Each only fits the version before it. An app that is several versions behind downloads each one, and then runs the last.
- **`state` is carried over.** It can hold anything that `structuredClone` can copy, such as maps and dates, but not functions or open connections.
- **Broken updates are undone.** If an update can't load, takes over 3 seconds to start, or has an error or crashes in its first 5 seconds, the version before it comes back. The next update still applies.
- **A bad connection changes nothing.** The app keeps running what it has, and continues when it reconnects.
- **Only you can send updates.** An app's first build makes a key pair in `keys/`. Apps only run code signed with that private key. The server only has the public key, so someone who breaks into it still can't send code to your users.
- Nothing announces an update, unless `updates.showSteps` is on, as in the sample. Then the title bar shows each step for long enough to read.

**Back up `keys/update-private.pem` and `releases/`, and keep the key out of git.** `releases/` has the executables that the next update is the difference from, about 20 MB each. If you know that nobody has a build, you can delete its file there, which makes publishing faster. Without either of them, installed apps can't be updated.

## Releasing for macOS

By default the app is signed without a certificate, so macOS blocks it on other Macs until the user allows it in System Settings. For a release that opens normally, with a Developer ID certificate from a paid Apple Developer account:

```sh
xcrun notarytool store-credentials doomed   # once
MAC_SIGN_IDENTITY="Developer ID Application: …" MAC_NOTARY_PROFILE=doomed doomed dmg
```

Set `MAC_SIGN_IDENTITY` for `doomed publish` too, so that updates are signed like the app.

## Rules for publishing and app code

- Publish from each kind of computer that has the app, such as Apple silicon Macs and Linux. Bun only compiles for the kind it runs on.
- Publish with the same version of Bun that the installed app was built with. A new Bun, and changes to the framework or `doomed.config.ts`, need a new installer.
- Put the update server behind a proxy that has HTTPS.
- Don't use `eval` or `new Function` in app code, because code that is made while the app runs is slow. Don't use `toString()` of a function either, because apps don't contain source text.
