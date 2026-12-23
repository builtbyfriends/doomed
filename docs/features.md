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
| `reads` | Server data, declared as requests |
| `writes` | Server changes, started by actions |
| `timers` | Actions that repeat on schedule |
| `checks` | Rules that must stay true |
| `uses` | Access to other features |
| `view` | JSX made from the state |
| Components | Rerun only when props change |

### Saved state

- State saved while running
- State returns after a quit
- State returns after a crash
- Unanswered writes fail after relaunch
- Renamed fields keep their value
- Old values convert to new
- `publish` stops before losing state
- `dropped` lets state go

### Field types

| | |
| --- | --- |
| `text` | A piece of text |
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

### Server data

- Requests send when state changes
- Replies checked against declared types
- Late replies can't replace newer
- Earlier replies kept for reuse
- Old value shows while refreshing
- Loading, failed and ready statuses
- `changed` corrects state after replies
- `refresh` fetches a read again
- Writes refresh reads after success
- `latest` counts only newest write
- `ignore` drops writes in progress
- Each write has a status
- `queue` sends writes in order
- `wait` delays and combines writes
- Unsent writes survive a relaunch
- Requests stop after 30 seconds

## UI

| | |
| --- | --- |
| `Text` | Text, headings, statuses and alerts |
| `Stack` | Rows and columns with gaps, `align`, `divided`, `spread`, and `start`/`end` slots |
| `Divider` | 1px horizontal rule between sections |
| `Surface` | Box with background and border |
| `Press` | Button with a label |
| `Input` | One line text field |
| `Choice` | Pick one of several options |
| `Canvas` | Lines, polylines, text, and packed GPU batches (`rects`, `circles`, `lines`) |

Built-in UI kit: `Badge`, `Banner`, `Card`, `Section`, `Toggle`, `Progress`, `EmptyState`, `FieldRow`.
Deterministic motion helpers: `clamp`, `lerp`, `ease`, `tween`, `spring`, plus `motion` tokens (`fast`, `slow`).

- Fixed colors, spacing, sizes, and motion tokens
- Light and dark themes
- Follows the computer's theme
- Apps change token values
- Unreadable colors fail the check
- Lists with lines between rows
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
- Select, copy, cut and paste
- Double click selects a word
- Word and line cursor shortcuts
- Emoji count as one character
- Page scrolls when it's long
- Only visible rows are measured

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
- Hidden windows for tests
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
| `outline` | Lists everything in each feature |
| `map` | Semantic Markdown map of screen, state, and actions |
| `screen` | Shows the screen as text |
| `state` | Shows state and fetched data |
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
| `shot` | Saves a PNG or JPEG snapshot at any tick (macOS) |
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
| `drive screen` | Shows what the window shows |
| `drive find` | Finds text in long lists |
| `drive goto` | Jumps to any item instantly |
| `drive flash` | Points out one element |
| `drive style` | Changes how one element looks |
| `drive shot` | Pictures the open window as PNG or JPEG (macOS) |

### Tests and checks

- Tests use labels like people
- Tests run in milliseconds
- Recorded agent sessions export straight to `.test.ts`
- Tests simulate slow, failed replies
- Failed checks fail the test
- Invariant `checks` strip cleanly out of production builds
- `explore` finds shortest failing steps
- `check` finds unreplayable code
- `check` limits file length

## Project commands

| Command | |
| --- | --- |
| `start` | Builds and opens the app |
| `build` | Makes the app's executable |
| `web` | Bundles (and optionally serves) the app for browsers |
| `dmg` | Makes the macOS disk image |
| `publish` | Sends changes to installed apps |
| `server` | Runs the update server |
| `mcp` | Runs the MCP stdio server for AI agents |
