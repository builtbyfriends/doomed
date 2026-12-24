# Tests, Exploration, Chaos & Replay

## Writing Deterministic `.test.ts` Tests
Keep one test per product promise in files ending in `.test.ts`. Nothing waits on real wall clocks, so tests run in milliseconds. If `api.ts` next to the entry exports `createServer()` using `createSyncServer(sync, { backend: memorySyncBackend({ seed }), mutators? })` from `"doomed/server"`, tests use it automatically (otherwise Doomed spins up an in-memory sync server from `app.sync`).

```ts
import { test } from "doomed/test";

test("A rejected rename rolls back optimistically and restores the draft", (t) => {
  t.press("Ann Lee");
  t.type("New name", "Ann Li");
  t.rejectNext("rename", "forbidden", "Read-only contact");
  t.press("Save");
  t.sees("Read-only contact");
  t.sees("Ann Lee", "Results");
  t.press("Save");
  t.sees("Ann Li", "Results");
});
```

## `AppTest` (`t`) Surface
- **Interact**: `press`, `type`, `choose`, `submit`, `draw(label, points)`, `wait(seconds)`, `sleep(seconds)`
- **Real pointer and keys**: `click(name)`, `drag(name, { x, y, to, ms, hold })`, `key("alt+ArrowUp")`, `focused`. They go through layout, hit testing and focus, so use them for gestures and keyboard behavior
- **Sync & faults**: `offline()`, `online()`, `disconnect()`, `pauseSync()`, `resumeSync()`, `push()`, `pull()`, `flushSync()`, `rejectNext(mutator, code, error)`
- **Multiplayer & restarts**: `movePointer(x, y)`, `leavePointer()`, `setPresence(partial)`, `client(presence?)`, `open()`, `relaunch()` (preserves SQLite/outbox & feature state across restarts)
- **Assertions & inspection**: `sees(text, group)`, `seesNo(text, group)`, `enabled(label)`, `disabled(label)`, `equal(got, expected)`, `scopedState(id)`, `derivedOf(key)`, `widgetState(id)`, `audit()`, `checkPattern(pattern)`, `auditMotion(trigger)`, `budget(limits, run)`, `screen(group)`, `db`, `server`, `pushed`
- **Design**: `unreadable(design)` from `"doomed"` lists the color pairs that `doomed check` rejects, and `contrast(a, b)` is the ratio of two colors

## Fuzzing, Chaos & Time-Travel Debugging
- `doomed explore --runs 300 --json`: Fuzzes actions, offline/online partitions, server rejections, timers, and relaunches; emits minimized steps + a copy-pasteable `dm1_...` replay token.
- `doomed explore --replay dm1_...`: Replays the exact failing seed deterministically and loads it into the headless session.
- `doomed chaos --clients 4 --steps 150 --seed 1 --json`: Multi-client deterministic sync fuzzer with automatic `ddmin` trace shrinking (`--http --profile flaky-wifi`, `--herd` open-loop reconnect storm with Coordinated Omission correction, or `--proxy --port 4100`).
- `doomed open [recording.jsonl]` -> `doomed log --last 20` -> `doomed rewind N`: Rewind to the step right before a bug, edit code, and verify the fix.
- `doomed assert "text" --in "Group"` + `doomed save-test file.test.ts "name"`: Export interactive headless steps straight into a `.test.ts` file.
