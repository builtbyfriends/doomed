# Durable State & Schema Evolution

## Persistence & Hot-Swap Live Updates
- Doomed persists confirmed synced collections, pending outbox mutations, sync cookies, rejections, and versioned feature UI state to `bun:sqlite` WAL on desktop (and IndexedDB + `BroadcastChannel` multi-tab sync on `doomed web`).
- Offline mutations survive crashes and relaunches and retry idempotently via `(clientId, mutationId)` on reconnect.
- Running apps accept live binary updates without restarting: the window process keeps the live update stream and HTTP/WS sync transport open across hot swaps.

## Migrations with `was(...)` and `dropped`
`doomed check` and `doomed publish` compare feature state, synced collections, and mutator input shapes against prior releases (`releases/state.json`) and block breaking changes unless explicitly migrated:

```ts
import { app, choice, feature, number, text, was } from "doomed";

const Search = feature("search", {
  was: "find",
  state: {
    query: was("text", text()),
    size: was("size", number(), (old) => Number.parseInt(String(old), 10) || 0),
    theme: was(["look", "mode"], choice(["light", "dark"]), (old) => (old === "black" ? "dark" : "light")),
  },
  actions: {},
  view: () => null,
});

export default app({ title: "Search", dropped: ["search.history"], features: [Search], view: () => <Search /> });
```

## Rules
- Keep every `was(...)` and `dropped` entry in future releases because users can skip intermediate versions.
- Conversions run only when an existing stored value does not fit the new schema; if a converter throws or returns an invalid value, the hot-swap trial fails and automatically rolls back to the previous version.
- Any incompatible saved-shape change automatically sets `saved_shape_compatible: false` in signed receipts, signaling Vein to treat the bundle as `irreversible` (hold LKGR instead of blind auto-revert).
