---
name: doomed-incident-triage
description: Read-Do recovery runbook for live canary rollback crash incidents and Vein quarantined bundles — download deterministic recording, replay, write regression test, and land fix.
---

# Doomed Incident & Quarantine Triage (Read-Do Runbook)

Follow these steps **in order** whenever `doomed incidents --open --json` shows an open crash or `vein quarantine list` shows a quarantined bundle.

## Step 1: Pull Incident & Vein Handoff Context
```sh
doomed incidents --open --json
vein quarantine list --server https://vein.buildwithfriends.dev
```
If a Vein bundle is quarantined, read its full conversation context + `replay_artifact`:
```sh
vein quarantine handoff <bundle-id> --server https://vein.buildwithfriends.dev
vein quarantine claim <bundle-id> --server https://vein.buildwithfriends.dev
```

## Step 2: Export & Deterministically Replay the Crash Recording
```sh
doomed incidents --id <incident-id> --save dist/incident.jsonl
doomed open dist/incident.jsonl
doomed log --last 20
```
Once the crash is real, stop serving the version. This moves each channel that has it back to the version before:
```sh
doomed incidents --confirm <incident-id> --json
```
If the failure came from an explore token instead, run:
```sh
doomed explore --replay <dm1_token>
```

## Step 3: Isolate the First Bad Step & Rewind
1. Inspect the first step with an error or failed check: `doomed screen --at N` and `doomed state --at N`.
2. Rewind to the step right before failure: `doomed rewind <N-1>`.
3. Edit the offending feature/mutator, then verify the replayed sequence passes.

## Step 4: Lock In a Permanent Regression Test
Add a deterministic test in `src/<feature>.test.ts` reproducing the exact crash sequence (or export via `doomed save-test`). Confirm it fails without the fix and passes with it.

## Step 5: Re-Verify, Land & Close Incident
1. `doomed check --no-cache --runs 100 --sign-receipt --json`
2. Land via Vein (`vein land ... --doomed-receipt dist/check-receipt.json --sync`) and `vein tick`.
3. Resolve the incident only after the fixed build verifies cleanly:
   `doomed incidents --resolve <incident-id> --json`
   `vein quarantine pass <bundle-id> --server https://vein.buildwithfriends.dev --note "fixed with regression test"`
