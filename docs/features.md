# Doomed features

[AGENTS.md](../packages/doomed/AGENTS.md) and the [design](design.md) give the details.

## Updates

- Updates apply without a restart
- Updates apply without a click
- Window stays open during updates
- Sends only what changed
- Updates arrive over live connection
- Missed updates download in order
- Updates rebuild in the background
- Only your key signs updates
- Each rebuilt executable is verified
- Old versions can't come back
- Damaged updates download again
- Broken updates undo themselves
- Next update still applies
- Updates replace window and framework
- Updates can bring newer Bun
- Whole download when updates missing
- Failed windows undo at launch
- Installed app never changes
- Updated version survives a relaunch
- Lost connections reconnect automatically
- Opens without the update server
- Optional update steps in title

### What an update keeps

- App state, converted if needed
- Fetched data and waiting requests
- Text cursor and selection
- Scroll position in the window
- Keys typed during the update

## Build and install

- App code is machine code
- One executable for each app
- Installs from a disk image
- Standalone browser web bundle (`doomed web`)
- Production builds strip invariant `checks` automatically
- Unused Bun parts left out
- Source text left out
- Can't load other code
- One typed config file
- Update keys made automatically
- Written only in TypeScript

## Features and state

| | |
| --- | --- |
| `app` | Title, features and main view |
| `feature` | State, actions and view together |
| `state` | Plain data with typed fields |
| `actions` | Only way to change state |
| `derived` | Memoized values from state and synced data, computed again only when what they read changes |
| `scoped` | Many instances of one feature, each with its own state (`scoped: true`) |
| `events` | Typed messages between features (`defineEvents`, `emit`, `on`) |
| `sync` | Normalized collections, optimistic mutators, and live presence (`defineSync`) |
| `collections` | Typed synced entity tables with O(1) secondary indexes |
| `mutators` | Pure synchronous client/server mutations with rebase-on-sync |
| `presence` | Ephemeral real-time peer state & 120 FPS multiplayer cursors |
| `timers` | Actions that repeat on schedule |
| `checks` | Rules that must stay true |
| `uses` | Access to other features |
| `view` | JSX made from local state and synced collections |
| Components | Rerun only when props change |

### Durable state & sync engine

- `bun:sqlite` WAL on desktop + IndexedDB (`navigator.storage.persist()`) or optional `OpfsSqliteSyncStorage` + Safari-safe `BroadcastChannel`/lease multi-tab leadership on web
- Zero-flicker optimistic UI via O(k) copy-on-write overlay & rebase-on-sync
- Offline-first durable outbox survives quits, crashes, and relaunches
- Strictly idempotent batched `POST /sync/push` (with 1-RTT inline pull fast-path)
- Delta `POST /sync/pull` with opaque cookies, declarative scopes, and LRU-bounded per-client CVR diffing (explicit `{ op: "del" }` permission revocations and historical grants without `{ op: "clear" }`)
- WebSocket primary (`/sync/live`) for pokes & 60 Hz presence (with `presence:update` backpressure shedding) + proxy-safe SSE (`X-Accel-Buffering: no`) fallback
- Production admission control: `maxConcurrentBootstraps` (`503` + `Retry-After`), per-clientGroup token-bucket `rateLimit` (`429` + `Retry-After`), and `Retry-After` + full-jitter backoff in `SyncTransport`
- Zero-relayout 120 FPS spring-interpolated multiplayer cursors with semantic anchor & Canvas projection
- Consecutive unsent mutation coalescing (`coalesceKey`) and origin-scoped selective `sync.undo()` / `sync.redo()` via semantic `inverse` mutators
- Opt-in `richText()` collaborative field backed by Eg-walker + FugueMax (non-interleaving concurrent text merges, zero stored tombstones, tree-shaken when unused)
- Permanent server rejection rollback + `onRejected` hooks (non-blocking), and `sync.revertOnReject` to put local state such as a draft back
- Range-Based Set Reconciliation (RBSR): with CVR on, a restarted server sends only the differences
- Bearer auth persistence (kept out of recordings; explicit prompt-free macOS Data Protection Keychain with `0600` file fallback for dev/ad-hoc/un-provisioned builds) + single-flight 401 token refresh + `signOut()` wipe
- Reference server SDK (`doomed/server`: `createSyncServer`, `memorySyncBackend`, `sqliteSyncBackend`, `reject`), and `doomed/server/edge` for Cloudflare Durable Objects (`createDurableObjectSyncAdapter`) with hibernating WebSockets
- Renamed/converted state, synced collection, and mutator schemas validated by `doomed publish` (`was` & `dropped`)

### Field types

| | |
| --- | --- |
| `text` | A piece of text |
| `secret` | Sensitive text (redacted in screen, map, logs, and recordings) |
| `richText` | Collaborative text (Eg-walker + FugueMax CRDT) |
| `number` | Any finite number |
| `flag` | True or false value |
| `choice` | One of fixed options |
| `optional` | A value or null |
| `list` | Values in an order |
| `map` | Values by text key |
| `record` | Named fields with types |
| `was` | Earlier name and conversion |

### Actions

- Input types checked when run
- Failed actions change nothing
- Same time and randomness replayed
- Actions can call other features

### Multi-client & sync testing

- Simulated multi-client sync & live cursors (`t.client()`, `t.movePointer()`)
- Offline/online partitions, crash relaunch durability, and convergence assertions
- Step-by-step `pauseSync`, `push`, `pull`, `flushSync`, and `rejectNext`
- `explore` fuzzes offline/online partitions, delayed push/pull, and invariants automatically
- HTTP/WS chaos proxy (`createChaosProxy` with `3g`, `flaky-wifi`, `lossy-mobile`, `brownout`, `thundering-herd`, `sse-only` profiles, post-commit dropped ACKs, `429`/`503`/`401` injection, and per-client partitions)
- Live multi-client HTTP/WS traffic simulator (`simulateHttpTraffic`) and deterministic zero-sleep multi-client chaos fuzzer (`runChaos`, `doomed chaos`)

## UI

| | |
| --- | --- |
| `Text` | Text, headings, statuses, alerts, styled parts |
| `Stack` | Rows and columns with gaps, `padding`, `align`, `divided`, `spread`, and `start`/`end` slots |
| `Divider` | 1px horizontal rule between sections |
| `Surface` | Box with background and border |
| `Press` | Button with a label |
| `Input` | One line text field |
| `Choice` | Pick one of several options |
| `Canvas` | Lines, polylines, text, and packed GPU batches (`rects`, `circles`, `lines`) |
| `Sound` | Sound files in browsers |
| `backdrop` | Moving shapes behind content |
| `glass` | Surfaces that show what is behind them, blurred |
| `Scroll` | Lists, strips, and boards that scroll |
| `dock` | Content that stays at the bottom, over a list |

Built-in UI kit: `Badge`, `Banner`, `Bento`, `BentoCard`, `Button`, `Card`, `IconButton`, `ListRow`, `Section`, `Toggle`, `Progress`, `EmptyState`, `FieldRow`.
Deterministic motion helpers: `clamp`, `lerp`, `ease`, `tween`, `spring`, plus `motion` tokens (`fast`, `slow`).

- Fixed colors, spacing, sizes, and motion tokens
- Light and dark themes
- Follows the computer's theme
- Apps change token values
- Apps add their own typed colors
- Typed palettes with `definePalette`
- Button, input and choice sizes (`controls`)
- Whole theme from three colors (`fromPalette`)
- Imports DTCG token files (`fromDTCG`)
- Icons from SVG paths
- Contrast checks in app tests
- Focus rings can glow
- Padding per side pair
- Named palettes for one surface
- Apps bring their own fonts
- Italic text
- Gradients in drawings
- Each app chooses its contrast
- Own theme for one surface
- Unreadable colors fail the check
- Spacer elements fail the check
- Copied tokens fail the check
- Repeated colors fail the check
- Lists with lines between rows
- Bento grid without gaps
- Sidebar folds in narrow windows
- Rows with `spread` or `start`/`end` slots
- Cross-axis alignment (`start`, `center`, `end`)
- One button for the main action
- Elements accept no custom styles
- Controls must have labels
- Built-in accessibility (native macOS VoiceOver `NSAccessibility` + web ARIA)
- Text and rows wrap automatically
- Disabled, selected and pressed looks
- Keyboard focus with Tab
- Enter or Space presses buttons
- Arrow keys change choices
- Elements follow the pointer (`drag`)
- Flicks have a speed
- Lists and tabs reorder live
- Dialogs keep and return focus
- Press twice to confirm (`ConfirmPress`)
- Hold to confirm (`HoldPress`)
- Buttons repeat while held (`RepeatPress`)
- Drawings take pointer and keys (`Pad`)
- Parts of drawings get focus
- Drawings preview what's hovered
- Wheel and pinch zoom drawings
- Command palettes with pages
- Menus open submenus
- Menus can have their own palette
- Strips that scroll sideways
- Lists know when they end
- Round crops that turn
- Carousels with many slides visible
- Cards move between columns (`Board`)
- Wheels to pick values (`WheelPicker`)
- Suggestions under a field (`SuggestList`)
- Half stars in ratings
- Any color from an area
- Slides change with a flick
- Buttons open the file dialog
- Drop files on elements
- File inputs check type, size
- Drawers and toasts drag away
- Time blocks move and resize
- Tree rows change their level
- Select, copy, cut and paste
- Double click selects a word
- Word and line cursor shortcuts
- Emoji count as one character
- Page scrolls when it's long
- Only visible rows are measured

### Code (`@doomed/code`)

| | |
| --- | --- |
| `Diff` | File changes, unified or split |
| `FileTree` | Folders, search and Git status |
| `highlighter` | Colors for named languages |

- Unchanged lines fold and open
- Comments between lines
- Reads files or Git patches

## Window

- Real macOS window, no webview
- Unified Metal GPU renderer + CoreText glyph atlas (120 FPS through 128k packed shapes)
- Zero-copy shared memory (`mmap`) for dense canvas batches
- Native macOS VoiceOver (`NSAccessibility`) tree generated lazily from semantic elements
- Direct2D/DirectWrite GPU rendering + full Win32 input on Windows (with GDI fallback)
- Hardware-composited Cairo rendering + full X11 input on Linux (with Xlib fallback)
- One picture for each refresh (`CADisplayLink` pacing)
- Scrolling moves the finished picture on the GPU
- Scrolls while the app's busy
- Sleeps when nothing happens
- Each refresh scrolls equally far
- Resizes with the layout
- Quits with Cmd-Q
- Requests sent from window process
- Frozen app code gets stopped
- Custom drawing without features

## Agent tools

- Every step recorded while running
- Recordings have a limited size
- Recordings replay without a server
- Agents use apps without windows
- Simulated server from `api.ts`
- Simulated clock, without real waiting
- Errors say what's allowed

| Command | |
| --- | --- |
| `outline` | Lists everything in each feature (`--deps`, `--dead`, `--json`) |
| `map` | Semantic Markdown map of screen, state, and actions |
| `screen` | Shows the screen as text |
| `state` | Shows state and fetched data |
| `audit` | Audits rendered layout, table columns, spacers, a11y, contrast, hover/focus shift, and `--motion` stability |
| `log` | Shows steps and their changes |
| `do` | Runs an action by name |
| `press` | Presses a button by label |
| `type` | Changes the text in inputs |
| `submit` | Presses Enter in an input |
| `draw` | Draws an SVG path |
| `choose` | Picks an option by value |
| `assert` | Checks visible text and records it in the session |
| `save-test` | Exports recorded session steps into a replayable `.test.ts` |
| `wait` | Lets simulated time pass |
| `sleep` | Simulates a sleeping computer |
| `rewind` | Goes back to a step |
| `reset` | Starts the app again |
| `set` | Puts values into state |
| `data` | Shows or changes server data |
| `hold` | Keeps server replies waiting |
| `release` | Lets a held reply arrive |
| `fail` | Makes server replies fail |
| `succeed` | Ends holds and failures |
| `open` | Replays the app's last run |
| `shot` | Saves a PNG or JPEG snapshot at any tick |
| `clip` | Saves an animated GIF across recorded ticks (macOS) |
| `mcp` | Runs a zero-dependency MCP stdio server for agents |
| `explore` | Uses the app at random |
| `test` | Runs the app's tests |
| `check` | Types, rules, tests and explore |

### In the open app

- Agents use the running app
- Person sees each agent step
- Person and agent work together
- Agents hear what people did
- Text appears character by character
- Lines grow while being drawn
- Agents stream steps without waiting
- Continues after an app update
- Only apps from `doomed start`

| Command | |
| --- | --- |
| `drive map` | Semantic Markdown map of the running window |
| `drive diff` | Incremental semantic diff since the last map/diff or `--since N` |
| `drive rev` | Current semantic UI revision (for `--revision N` stale-UI fencing) |
| `drive audit` | Audits the live window for overlaps, overflow, contrast, and layout shift |
| `drive perf` | Live frame p50/p95/p99 timings, redraw stats, memory, and perf warnings |
| `drive wait` | Waits for milliseconds or conditions (`--text`, `--no-text`, `--idle`, `--synced`) |
| `drive screen` | Shows what the window shows |
| `drive find` | Finds text in long lists |
| `drive goto` | Jumps to any item instantly |
| `drive flash` | Points out one element |
| `drive style` | Changes how one element looks |
| `drive shot` | Pictures the open window as PNG or JPEG |

### Tests and checks

- Tests use labels like people
- Tests run in milliseconds
- Tests click, drag and type
- Tests choose and drop files
- Recorded agent sessions export straight to `.test.ts`
- Tests simulate slow, failed replies
- Failed checks fail the test
- Invariant `checks` strip cleanly out of production builds
- `explore` finds shortest failing steps, fuzzes rejections/relaunches/canvas, and emits copy-pasteable `dm1_` replay tokens (`--replay`)
- `t.audit()`, `t.auditMotion()`, and `t.budget()` verify layout/a11y/motion stability and frame/shape budgets in tests
- `check` runs TypeScript, AST/lexer rules (AOT & layer checks), frame audit, tests, and explore (`--json` supported)

## Project commands

| Command | |
| --- | --- |
| `start` | Builds and opens the app |
| `build` | Makes the app's executable |
| `web` | Bundles (and optionally serves) the app for browsers |
| `dmg` | Makes the macOS disk image |
| `keychain` | Inspects macOS signing, provisioning profile, and prompt-free Keychain backend |
| `publish` | Sends changes to installed apps |
| `server` | Runs the update server |
| `mcp` | Runs the MCP stdio server for AI agents |
