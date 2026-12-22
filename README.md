# Square POC

A native app that installs from a `.dmg` and then updates itself while it is open: no button, no download prompt, no restart. It draws one square, and is written only in TypeScript. There is no webview and no Rust, Swift or C to build.

## Run

Needs Bun 1.5 or later (`bun upgrade`), on macOS, Linux with X11 or XWayland, or Windows.

```sh
bun run dmg      # build dist/Square.dmg (macOS only). Open it and drag the app to Applications
bun run server   # push updates to the apps that are open
bun run update   # in another terminal: release the current src/app.ts
bun run test     # needs a desktop; without one on Linux, use xvfb-run bun test
```

On every platform, `bun run start` builds the same app as one file, `dist/square`, and opens it. `bun run dev` runs the TypeScript without compiling it and without updates.

`burger.config.ts` has the app's name and the address where it looks for updates. The address becomes part of the app, so set it before you build one for other people.

## How updates work

`src/app.ts` is the part that updates replace. `bun run update` bundles it into one JavaScript module, which is the same for every platform, signs it, and sends it to the server. Every open app keeps a connection to the server, so it gets the update at once. It stops the old version and starts the new one in the same process and window.

- `state` is passed from each version to the next.
- `start` can return a function that undoes what it started, such as timers.
- An app that was closed or offline gets the latest update when it connects again. Until then it opens with the last update it had.
- **Broken updates are undone.** If an update can't load, or has an error in its first 5 seconds, the version before it comes back. If it takes the whole app down in that time, the next launch skips it.
- **Only you can send updates.** The first build makes a key pair in `keys/`, which git ignores. Apps only run updates signed with that private key. The server only has the public key, so someone who breaks into it still can't send code to your users.

**Back up `keys/update-private.pem`.** Installed apps can't be updated without it.

## Releasing for macOS

By default the app is signed without a certificate, so macOS blocks it on other Macs until the user allows it in System Settings. For a release that opens normally, with a Developer ID certificate from a paid Apple Developer account:

```sh
xcrun notarytool store-credentials burger   # once
MAC_SIGN_IDENTITY="Developer ID Application: …" MAC_NOTARY_PROFILE=burger bun run dmg
```

Updates don't change the `.app`, so they need no new signature or notarization from Apple.

## How it fits together

| File | Role |
| --- | --- |
| `src/app.ts` | The app: square position and color |
| `src/main.ts` | Opens the window and starts the app. Changes here need a new build |
| `src/updater.ts` | Checks, starts, keeps and undoes updates |
| `src/live.ts` | Swaps one version for another |
| `src/window/` | Window, events and drawing: AppKit on macOS, X11 on Linux, Win32 on Windows |
| `server/` | Keeps the latest release and pushes it |
| `scripts/` | Build, package and publish |
| `test/` | Builds the app, opens it, and watches its window from outside the process |

TypeScript checks for window events 60 times a second. Between checks, JavaScript timers and I/O keep running.

## Limits

- Bun interprets updated code instead of running it as machine code. In one test, a tight arithmetic loop ran about 18 times slower, and creating and sorting objects about 1.4 times slower.
- Only `src/app.ts` and what it imports update live. Everything else in the app, and Bun itself, needs a new build and a restart.
- Every open app gets each update at once. There are no gradual releases yet.
- An update that freezes the app, or crashes it after its first 5 seconds, isn't undone. The fix for a late crash still arrives while the app is open.
- The server is one process that keeps one release. It has no HTTPS, so put it behind a proxy that does.
- The `.dmg` only runs on the kind of Mac that built it, Apple silicon or Intel.
- Every version that was loaded stays in memory until the app closes.
- TypeScript can't check calls into the operating system. A wrong signature can crash the app instead of throwing an error.
- On macOS and Windows, JavaScript timers and updates wait while a window is being resized or a menu is open.
- `bun compile` is experimental and builds only for the platform it runs on.
- The app supports one window and one square.
