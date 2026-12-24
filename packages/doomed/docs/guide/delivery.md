# Receipts, Channels, Promotion & Vein Landing

## Cryptographic Check Receipts (Ed25519 + RFC 8709 OpenSSH `SSHSIG`)
- `doomed keys --ssh`: Exports the app's Ed25519 public key in Vein `allowed_signers` format (`<app-id> ssh-ed25519 ...`).
- `doomed check --sign-receipt --json`: Runs types, AST rules (including tautological `checks` lint), audit, saved-shape check, optional `--against` live-upgrade & `--recording` replay, feature-cone incremental tests, BFS+swarm `explore`, and an in-memory semantic mutation gate (requiring `>= 50%` mutant kill rate via `--min-mutation-score`), then writes `dist/check-receipt.json` with both `doomed-ed25519` and OpenSSH `SSHSIG` signatures.
- Pass `--no-cache` or `--strict` for clean Tier-2 / central verification without incremental cache reuse.
- Forward Vein metadata flags when invoked from a Vein hook: `--bundle-id`, `--check-name`, `--tree-sha`, `--test-suite-sha`, `--runner-id`.

## Landing Through Vein
```sh
doomed check --sign-receipt --json
vein land --server https://vein.buildwithfriends.dev --config train.json \
  --doomed-receipt dist/check-receipt.json --intent "<what changed and why>" --sync
vein tick --server https://vein.buildwithfriends.dev
```

## Channels, Canary Rollouts & Quarantine
- **Server**: `doomed server --port 4000 --directory dist/server --require-receipt` enforces signed receipts on `POST /releases` and supports `canary`, `lkgr`, and `stable` channels.
- **Publish canary**: `doomed publish --channel canary --require-receipt --json` verifies local receipt freshness (`treeSha` match) and pushes a delta update.
- **Promote**: `doomed promote --from canary --to lkgr --json` advances verified releases (`409` blocked if an open crash incident quarantines that version; `--force` overrides only for humans).
- **Incidents**: If a live trial crashes and rolls back, the `Updater` automatically reports a redacted deterministic `recording.jsonl` to `POST /incidents`. Triage with:
  - `doomed incidents --open --json`
  - `doomed incidents --id <id> --save dist/incident.jsonl`
  - `doomed open dist/incident.jsonl`
  - `doomed incidents --resolve <id> --json`
