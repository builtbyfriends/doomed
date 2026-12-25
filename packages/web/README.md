# `@doomed/web`

Standalone zero-dependency browser renderer for Doomed apps (`doomed web` and `doomed dev --web`). Depends on `@doomed/protocol`, `@doomed/window`, `@doomed/sync`, and `@doomed/ui`.

| File | Role |
| :--- | :--- |
| `src/index.ts` | `mountWebApp`, semantic HTML/ARIA + Retina Canvas renderer, `designCss` token emitter, and WebMCP mount |
| `src/sync.ts` | Saves and sends changes, and keeps the browser tabs of an app the same. One tab has the connection |
| `src/glide.ts` | Smooth browser scroll/motion interpolation helpers |
| `src/sound.ts` | Web Audio playback bridge for `Sound` elements |
