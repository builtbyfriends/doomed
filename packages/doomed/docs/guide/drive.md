# Driving & Inspecting a Live Window (`doomed drive`)

Prefix commands with `drive` to inspect and control the live window launched by `doomed dev` or `doomed start` alongside a human user. Every response reports what changed since the previous command.

| Command | Purpose |
| :--- | :--- |
| `doomed drive map` | Semantic Markdown map of the live window |
| `doomed drive rev` | Current semantic UI revision number (pass `--revision N` to reject stale mutations) |
| `doomed drive diff [--since N]` | Incremental semantic diff since last `map`/`diff` or revision `N` |
| `doomed drive audit [--json]` | Audit live window for overlaps, overflow, contrast, and hover/focus shift |
| `doomed drive perf [--json]` | Live frame timings (`p50`/`p95`/`p99`), redraws, memory, and perf warnings |
| `doomed drive wait` | Wait for conditions (`--text`, `--no-text`, `--idle`, `--synced`, `--timeout MS`) |
| `doomed drive screen [--in "Group"]` | Compact screen text (scoped optionally to a labeled group) |
| `doomed drive find "text"` | Locate matching visible text anywhere in the window |
| `doomed drive goto "Label"` / `flash "Label"` | Scroll directly to a row in any list and highlight it |
| `doomed drive style "Label" color=danger` | Temporary non-state visual preview (`none` undoes) |
| `doomed drive press/type/submit/choose/draw/do/state/outline` | Same semantic interaction commands as headless CLI (`--pace 0` for instant) |
| `doomed drive shot window.png` | Capture live window screenshot |
| `doomed drive` (stdin) | Execute newline-delimited commands sequentially; exits `1` on first failure |

## Best Practices
- Always read `doomed drive rev` (or `map`) before mutating and pass `--revision N` so stale agent actions reject safely instead of clicking shifted UI.
- Prefer `doomed drive wait --text "..." --idle --synced` over blind sleeps.
- Put `label={row.title}` on list rows and batch bulk updates into one action taking a list instead of sending N separate presses.
