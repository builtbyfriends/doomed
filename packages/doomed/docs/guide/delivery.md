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
- **Token**: Set the same `DOOMED_PUBLISH_TOKEN` for the server and the commands. Without it, only the server's own computer can promote, or read, confirm and resolve incidents.
- **Server**: `doomed server --port 4000 --directory dist/server --require-receipt` enforces signed receipts for the same code as the release, and supports `canary`, `lkgr`, and `stable` channels.
- **Publish canary**: `doomed publish --channel canary --require-receipt --json` verifies local receipt freshness (`treeSha` match) and pushes a delta update.
- **Promote**: `doomed promote --from canary --to lkgr --json` advances verified releases (`409` blocked if that version has an open crash incident; `--force` overrides only for humans).
- **Incidents**: If a live trial crashes and rolls back, the `Updater` reports it to `POST /incidents` with the end of its recording. The recording has no `secret()` values, and synced rows have only their ids, flags, choices and the sign of numbers. Anyone can send a report, so it blocks promotion but moves no channel until you confirm it. Triage with:
  - `doomed incidents --open --json`
  - `doomed incidents --id <id> --save dist/incident.jsonl`
  - `doomed open dist/incident.jsonl`
  - `doomed incidents --confirm <id> --json`: Stops serving the version, and moves each channel that has it back to the last good version released on that channel.
  - `doomed incidents --resolve <id> --json`
