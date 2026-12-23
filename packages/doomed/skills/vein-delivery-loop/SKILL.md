---
name: vein-delivery-loop
description: End-to-end branchless delivery loop — sign Doomed check receipt, land through Vein, advance LKGR, publish canary delta update, and promote to lkgr.
---

# Vein Delivery Loop (Receipt -> Trunk -> Canary -> LKGR)

Use this playbook when shipping verified changes to trunk and live desktop/web clients.

## Preconditions
- Working tree has clean git commits on trunk (`main`).
- Doomed signing key is registered in Vein `allowed_signers` (export via `doomed keys --ssh`).
- For full flag details run `doomed guide delivery --json` or `vein guide land --json`.

## 1. Verify & Sign Local Receipt
```sh
doomed check --runs 60 --sign-receipt --json
```
Confirm `ok: true` and `receiptPath: "dist/check-receipt.json"`. Never publish or land with a stale receipt (`treeSha` must match `HEAD`).

## 2. Land Through Vein Control Plane
```sh
vein land --server https://vein.buildwithfriends.dev --config train.json \
  --doomed-receipt dist/check-receipt.json --intent "<concise why>" --sync
```
- If Vein reports `missing_checks`, pass `--auto-check` so the repo's Tier-1 check command signs receipts with `VEIN_*` bindings.
- If rejected (`403`), verify the SSH key matches `doomed keys --ssh` and that the receipt is not stale.

## 3. Advance Central Tier-2 LKGR
```sh
vein tick --server https://vein.buildwithfriends.dev
vein status --server https://vein.buildwithfriends.dev
```
Confirm `passed: true` and `lkgr_sha` matches the landed commit.

## 4. Publish Canary & Promote to LKGR (Do-Confirm Gate)
1. Publish delta update: `doomed publish --channel canary --require-receipt --json`
2. Check for live crash rollbacks: `doomed incidents --open --json`
3. If `incidents: []`, promote: `doomed promote --from canary --to lkgr --json`
4. If promotion returns `409` (`version_quarantined`), switch immediately to the `doomed-incident-triage` skill — never pass `--force` blindly.
