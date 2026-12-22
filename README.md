# Square POC

A native window with one square in it, written only in TypeScript, that takes new versions of the app while it runs. There is no webview and no Rust, Swift or C to build.

## Run

Needs Bun 1.5 or later (`bun upgrade`), on macOS, Linux with X11 or XWayland, or Windows.

```sh
bun run start    # build dist/square and open it
bun run update   # in another terminal: send the current src/app.ts to the running app
bun run dev      # run the TypeScript directly, without compiling it
bun run test     # needs a desktop; without one on Linux, use xvfb-run bun test
```

`dist/square` is one file that runs without Bun installed.

## How updates work

`src/app.ts` is the part that updates replace. `bun run update` bundles it into one JavaScript file, which is the same for every platform. The running app watches that file. When it changes, the app loads the new version, stops the old one and starts the new one in the same process and window.

- `state` is passed from each version to the next.
- `start` can return a function that undoes what it started, such as timers.
- If an update can't be loaded or throws while it starts, the version before it keeps running.
- An app that opens later starts with the latest update.

## How it fits together

| File | Role |
| --- | --- |
| `src/app.ts` | The app: square position and color |
| `src/live.ts` | Loads updates and swaps versions |
| `src/main.ts` | Opens the window and starts the app. Changes here need a new build |
| `src/window/` | Window, events and drawing: AppKit on macOS, X11 on Linux, Win32 on Windows |
| `test/` | Builds the app, opens it, and watches its window from outside the process |

TypeScript checks for window events 60 times a second. Between checks, JavaScript timers and I/O keep running.

## Limits

- Bun interprets updated code instead of running it as machine code. In one test, a tight arithmetic loop ran about 18 times slower, and creating and sorting objects about 1.4 times slower.
- Updates come from a local file. Nothing downloads them or checks who made them yet.
- Changes to `src/main.ts`, `src/live.ts` or `src/window/` need a new build and a restart.
- Every version that was loaded stays in memory until the app closes.
- TypeScript can't check calls into the operating system. A wrong signature can crash the app instead of throwing an error.
- On macOS and Windows, JavaScript timers and updates wait while a window is being resized or a menu is open.
- `bun compile` is experimental and builds only for the platform it runs on.
- The app supports one window and one square.
