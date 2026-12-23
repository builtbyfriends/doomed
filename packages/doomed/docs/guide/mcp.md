# Compact MCP Server (`doomed mcp`)

`doomed mcp` speaks newline-delimited JSON-RPC 2.0 over `stdio` and defaults to **compact mode** (5 coarse tools, >80% fewer upfront schema tokens than the 34-tool legacy catalog).

## The 5 Default Tools
1. **`doomed_guide`**: `{ topic?: "list"|"sync"|"ui"|"testing"|"evolution"|"delivery"|"drive"|"cli"|"mcp"|"all", json?: boolean }` — pull version-matched topic docs without leaving MCP.
2. **`doomed_inspect`**: `{ op: "map"|"screen"|"state"|"outline"|"audit"|"log"|"sync"|"shot"|"clip"|"motion"|"motion_gallery", ... }` — headless UI maps, diffs, audits, inline base64 JPEG/PNG snapshots, and Motion X-Ray galleries.
3. **`doomed_act`**: `{ op: "press"|"type"|"submit"|"choose"|"draw"|"do"|"set"|"wait"|"offline"|"online"|"push"|"pull"|"reject"|"data"|"open"|"rewind"|"reset"|"assert"|"save_test", ... }` — drive headless state, offline/rejection simulation, replay, and test export.
4. **`doomed_verify`**: `{ op: "check"|"explore"|"chaos", runs?, strict?, replay?, clients?, steps?, seed?, json? }` — run full verification, invariant fuzzing, and sync chaos.
5. **`doomed_drive`**: `{ command, args?, in?, nth?, pace?, revision?, sinceRevision?, timeout?, text?, noText?, idle?, synced?, format?, file?, json? }` — control a live desktop window with revision fencing and inline screenshots.

## Compatibility & Safety
- All 34 legacy tool names (`doomed_map`, `doomed_shot`, `doomed_press`, etc.) remain callable via `tools/call` even in default compact mode.
- Pass `doomed mcp --full-tools` only if an older MCP host requires all 34 schemas eagerly in `tools/list`.
- All file-writing tools (`save_test`, `shot`, `clip`, `motion`) enforce `resolveInsideProject` to reject path traversal and symlinks escaping `project.directory`, and warm-reload edited app sources automatically.
