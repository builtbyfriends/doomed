// Signed check receipts shared between `doomed check --receipt`, `doomed publish`, `doomed server`, and Vein.
import { verify, type KeyObject } from "node:crypto";

export interface FeatureHashSummary {
  name: string;
  file?: string;
  contentHash: string;
  transitiveHash: string;
  uses: string[];
  cached: boolean;
}

/** Exact Vein `vein_core.CheckReceipt` JSON contract so Vein can ingest Doomed receipts directly. */
export interface VeinCheckReceipt {
  id: string;
  bundle_id: string;
  check_name: string;
  command: string;
  tree_sha: string;
  test_suite_sha: string;
  env_fingerprint: string;
  exit_code: number;
  duration_ms: number;
  log_digest: string;
  log_tail: string;
  runner_id: string;
  trust_tier: "SelfReported" | "HarnessAttested" | "CentralTrusted";
  signature: string;
  provider?: string;
  verdict_digest?: string;
}

export interface DoomedCheckReceipt {
  schemaVersion: 1;
  app: string;
  treeSha: string;
  testSuiteSha: string;
  envFingerprint: string;
  featureGraphHash: string;
  features: FeatureHashSummary[];
  savedShapeCompatible: boolean;
  savedShapeIssues: string[];
  checks: {
    types: { ok: boolean };
    rules: { ok: boolean; violations: number; contrast: number };
    audit: { ok: boolean; errors: number; warnings: number };
    tests: { ok: boolean; passed: number; total: number; cached: number };
    explore: { ok: boolean; runs: number; cached: boolean; token: string | null };
    mutation?: { ok: boolean; killed: number; total: number; killRate: number; minKillRate: number };
  };
  ok: boolean;
  durationMs: number;
  publicKeySha256: string;
  publicKeySsh: string;
  payload: string;
  signature: string;
  veinReceipt: VeinCheckReceipt;
}

/** Canonical signing payload matching `vein_core.receipt_signing_payload` byte-for-byte. */
export function receiptSigningPayload(
  r: Pick<VeinCheckReceipt, "bundle_id" | "check_name" | "tree_sha" | "test_suite_sha" | "env_fingerprint" | "exit_code" | "log_digest">,
): string {
  return `${r.bundle_id}|${r.check_name}|${r.tree_sha}|${r.test_suite_sha}|${r.env_fingerprint}|${r.exit_code}|${r.log_digest}`;
}

export type ReceiptVerification =
  | { ok: true }
  | { ok: false; code: "invalid_format" | "wrong_app" | "bad_signature" | "check_failed" | "saved_shape_incompatible"; reason: string };

/** Cryptographically verifies a signed `DoomedCheckReceipt` against the app's Ed25519 public key. */
export function verifyCheckReceipt(receipt: unknown, expectedApp: string, publicKey: KeyObject): ReceiptVerification {
  if (!receipt || typeof receipt !== "object") {
    return { ok: false, code: "invalid_format", reason: "Receipt must be a JSON object" };
  }
  const r = receipt as Partial<DoomedCheckReceipt>;
  if (r.schemaVersion !== 1 || typeof r.app !== "string" || typeof r.payload !== "string" || typeof r.signature !== "string" || !r.veinReceipt) {
    return { ok: false, code: "invalid_format", reason: "Receipt is missing required fields" };
  }
  if (r.app !== expectedApp) {
    return { ok: false, code: "wrong_app", reason: `Receipt is for ${r.app}, not ${expectedApp}` };
  }
  const expectedPayload = receiptSigningPayload(r.veinReceipt);
  if (r.payload !== expectedPayload) {
    return { ok: false, code: "bad_signature", reason: "Receipt payload does not match its canonical fields" };
  }
  const prefix = "doomed-ed25519:";
  if (!r.signature.startsWith(prefix)) {
    return { ok: false, code: "bad_signature", reason: "Receipt signature must use doomed-ed25519 format" };
  }
  let validSig = false;
  try {
    const raw = Buffer.from(r.signature.slice(prefix.length), "base64");
    validSig = verify(null, Buffer.from(r.payload, "utf8"), publicKey, raw);
  } catch {
    validSig = false;
  }
  if (!validSig) {
    return { ok: false, code: "bad_signature", reason: "Receipt Ed25519 signature verification failed" };
  }
  if (!r.ok || r.veinReceipt.exit_code !== 0) {
    return { ok: false, code: "check_failed", reason: "Receipt records a failing check run" };
  }
  if (r.checks?.mutation && !r.checks.mutation.ok) {
    return {
      ok: false,
      code: "check_failed",
      reason: `Receipt mutation kill rate ${Math.round(r.checks.mutation.killRate * 100)}% is below required ${Math.round(r.checks.mutation.minKillRate * 100)}%`,
    };
  }
  if (r.savedShapeCompatible === false) {
    return {
      ok: false,
      code: "saved_shape_incompatible",
      reason: `Receipt reports incompatible saved state changes: ${(r.savedShapeIssues ?? []).join("; ")}`,
    };
  }
  return { ok: true };
}
