# Square POC

A native macOS window with one square in it, written only in TypeScript. There is no webview and no Rust, Swift or C to build.

## Run

Needs macOS and Bun 1.5 or later (`bun upgrade`).

```sh
bun run start   # build dist/square and open it
bun run dev     # run the TypeScript directly, without compiling it
```

`dist/square` is one file that runs without Bun installed.

## How it fits together

| File | Role |
| --- | --- |
| `src/main.ts` | The app: window size, square position and colors |
| `src/window.ts` | Window, events and drawing, using AppKit |
| `src/objc.ts` | Bridge from TypeScript to AppKit, through `bun:ffi` |

macOS keeps the square on screen and redraws it. TypeScript only says where it is and what color it has.

TypeScript checks for window events 60 times a second. Between checks, JavaScript timers and I/O keep running.

## Limits

- Each platform needs its own version of `src/window.ts`. Only macOS exists.
- TypeScript can't check calls into macOS. A wrong signature in `message()` can crash the app instead of throwing an error.
- While a window is being resized or a menu is open, macOS holds the main thread and JavaScript timers wait.
- `bun compile` is experimental and builds only for the platform it runs on.
- The app supports one window and one square.
