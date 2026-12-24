# `packages/doomed/src/window`

Native desktop window contract, GPU/bitmap rendering hosts, shared-memory canvas batches, and scroll/display pacing.

## Platform hosts

| Path | Role |
| :--- | :--- |
| `macos.ts` + `macos/` | macOS AppKit host facade beside `macos/{a11y,draw,files,glyphs,gpu,gpu-worker,picture,text,wait}.ts` (Metal GPU + CoreText + VoiceOver) |
| `objc.ts`, `appearance.ts` | Objective-C FFI bindings and macOS dark-mode / reduced-motion queries |
| `windows.ts` + `windows/{direct2d,text}.ts` | Win32 host that draws with Direct2D (GDI fallback) and measures text with DirectWrite |
| `linux.ts` + `linux/clipboard.ts` | X11 + Cairo host (Xlib fallback), copy and paste between apps |
| `cairo.ts` + `cairo/` | Draws shapes and measures text with Cairo, in the Linux window and for `doomed shot` without a window |

## Shared window kernel

- `index.ts` — `Shape`, `Page`, `A11yNode`, `InputEvent`, `AppWindow` contract and platform loader.
- `batch.ts`, `shm.ts` — Packed binary shape batches and `mmap` zero-copy shared memory.
- `viewport.ts`, `scroll.ts`, `changes.ts`, `pace.ts`, `platform-maps.ts` — GPU scroll viewport, dirty-rect diffing, display pacing, and cross-platform role/cursor maps.
- `glass.ts` — Which boxes are see-through in a Mac window: only the lowest ones, since the Mac blurs what is behind the window, not what is in it.

> When adding or moving files stubbed out of browser builds, keep the regex filter in `packages/doomed/cli/web.ts` in sync.
