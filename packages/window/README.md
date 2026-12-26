# `@doomed/window`

Native desktop window contract, GPU/bitmap rendering hosts, shared-memory canvas batches, text metrics, and the two-process IPC bridge. Depends only on `@doomed/protocol`.

## Platform hosts (`src/`)

| Path | Role |
| :--- | :--- |
| `macos.ts` + `macos/` | macOS AppKit host facade beside `macos/{a11y,draw,files,glyphs,gpu,gpu-worker,picture,sound,text,wait}.ts` (Metal GPU + CoreText + VoiceOver) |
| `objc.ts`, `appearance.ts` | Objective-C FFI bindings and macOS dark-mode / reduced-motion queries |
| `windows.ts` + `windows/{direct2d,text}.ts` | Win32 host that draws with Direct2D (GDI fallback) and measures text with DirectWrite |
| `linux.ts` + `linux/clipboard.ts` | X11 + Cairo host (Xlib fallback), copy and paste between apps |
| `cairo.ts` + `cairo/` | Draws shapes and measures text with Cairo, in the Linux window and for `doomed shot` without a window |

## Shared window kernel & IPC (`src/`)

- `index.ts`, `text.ts` — `Shape`, `Page`, `A11yNode`, `InputEvent`, `AppWindow`, `TextMetrics` contract and platform loader.
- `batch.ts`, `shm.ts` — Packed binary shape batches and `mmap` zero-copy shared memory.
- `messages.ts`, `drawings.ts`, `app-process.ts`, `replace-process.ts` — Two-process window/app IPC contract, `AppContext`, `AppVersion`, frame pacing, child lifecycle, and exec handoff.
- `sounds.ts`, `remote.ts` — Which sounds play when (`macos/sound.ts` plays them), and files from the web.
- `viewport.ts`, `scroll.ts`, `changes.ts`, `pace.ts`, `platform-maps.ts`, `glass.ts` — GPU scroll viewport, dirty-rect diffing, display pacing, role/cursor maps, and macOS vibrancy pass-through.

> When adding or moving files stubbed out of browser builds, keep the regex filter in `packages/cli/src/web.ts` and `CONTRACT_MODULES` in `packages/cli/src/compile.ts` in sync.
