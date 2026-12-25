# CLI Reference & HATEOAS JSON Contract

## Self-Teaching & Governance
- `doomed guide [topic] [--schema] [--json]`: Works inside or outside a project; lists topics, prints topic docs, or emits full machine-readable command schema.
- `doomed doc-lint [dir] [--max-lines N] [--max-bytes N] [--skills-dir DIR] [--docs-dir DIR] [--json]`: Enforces `AGENTS.md`/`SKILL.md` budgets, valid local paths, valid `doomed` commands, and zero hidden/bidi Unicode characters.

## Lifecycle & Delivery
- `doomed dev [--web] [--port 3000] [--host 127.0.0.1]` | `doomed start` | `doomed build` | `doomed web [--out dist/web --serve --watch]` | `doomed dmg`
- `doomed keys [--ssh]` | `doomed server [--port 4000 --directory dist/server --require-receipt]`
- `doomed publish [--channel canary|lkgr|stable --receipt file --require-receipt --json]`
- `doomed promote [--from canary --to lkgr --version N --force --json]`
- `doomed incidents [--open --id ID --save file.jsonl --confirm ID --resolve ID --json]`

## Headless Inspection, Interaction & Verification
- **Inspect**: `outline [--deps --dead --json]`, `map [--at N]`, `screen [--at N]`, `state [path] [--at N]`, `audit [--at N --theme dark --motion --strict --json]`, `log [--last N]`, `sync`
- **Interact**: `press`, `type`, `submit`, `choose`, `draw` (all take `--in "Group"` / `--nth N`), `do feature.action '{}'`, `set feature '{}'`, `wait 5s`, `sleep 60s`
- **Sync & Replay**: `offline`, `online`, `push`, `pull`, `reject mutator "code" "msg"`, `data [path] ['json']`, `open [file]`, `rewind N`, `reset`, `assert "text" [--in "Group"]`, `save-test file.test.ts ["name"]`
- **Media**: `shot file.png|jpg [--at N --theme dark]`, `clip file.gif [--from 0 --to N --fps 6]`, `motion [file.png] [--json]`, `motion-gallery [file.png] [--json]`
- **Verify**: `test ["filter"] [--json]`, `explore [--runs 300 --exhaustive --max-states N --max-depth N --replay TOKEN --json]`, `chaos [--runs 20 --clients 4 --json]`, `check [--strict --no-cache --runs N --exhaustive --against prev.tsx --recording rec.jsonl --sign-receipt --mutation-gate --min-mutation-score 0.5 --json]`

## JSON & Exit Code Contract
- With `--json`, `stdout` emits one valid JSON payload (`ok`, command data, optional `error_code`/`remediation`, and `next_actions[]` templates).
- Exit code `0` = passed/succeeded; non-zero = verification failure, missing receipt, quarantined promotion, or invalid arguments.
