# Square POC

A native window with one square in it. TypeScript describes the square, Rust opens the window and paints it. There is no webview.

## Run

Needs Bun 1.5 or later (`bun upgrade`) and [Rust](https://rustup.rs) 1.88 or later.

```sh
bun run start   # build dist/square and open it
bun run dev     # run the TypeScript directly, without compiling it
```

`dist/square` is one file. It contains the Rust library and runs without Bun or Rust installed.

## How it fits together

| File | Role |
| --- | --- |
| `src/main.ts` | The app: window size, square position and colors |
| `src/window.ts` | TypeScript API over the Rust library, through `bun:ffi` |
| `native/src/lib.rs` | Window, events and painting (`winit` and `softbuffer`) |
| `scripts/build-native.ts` | Builds the Rust library and puts it where `window.ts` embeds it |

`bun compile` turns the TypeScript into machine code and writes an executable. It does not produce a library that a Rust program could link, so the executable is the program and Rust is a library inside it.

TypeScript checks for window events 60 times a second. Between checks, JavaScript timers and I/O keep running.

## Limits

- Painting is done on the CPU. Animation or complex scenes will need a GPU renderer.
- `bun compile` is experimental and builds only for the platform it runs on.
- The executable is about 77 MB on Linux, nearly all of it the Bun runtime.
- The app supports one window and one square.
