# `@doomed/protocol`

Leaf contract package with zero internal dependencies. Shared by `@doomed/window`, `@doomed/sync`, `@doomed/ui`, `@doomed/updater`, `@doomed/web`, and `@doomed/cli`.

| File / Folder | Role |
| :--- | :--- |
| `src/tokens.ts` + `src/tokens/` | Design tokens, OKLCH color math (`color-math.ts`), `fromPalette` (`palette.ts`), and W3C DTCG (`dtcg.ts`) |
| `src/fields.ts` | Serializable state field schemas (`text`, `number`, `flag`, `choice`, `list`, `map`, `record`, `optional`, `secret`, `richText`, `was`) |
| `src/richtext.ts` | Eg-walker + FugueMax collaborative CRDT rich text |
| `src/sync.ts` | Wire sync protocol types (`SyncCookie`, `PushResponse`, `PullResponse`, `PeerPresence`, `AuthCredentials`, RBSR frames) |
| `src/recorder.ts` | Immutable proxy helpers (`readOnly`, `Recorder`, `unwrap`) shared by sync and UI engines |
| `src/config.ts` | `DoomedConfig`, `SyncConfig`, `MacOsConfig`, `MacKeychainMode`, `MacKeychainConfig`, and `defineConfig` |
| `src/data-directory.ts` | OS-specific persistent app data directory lookup |
