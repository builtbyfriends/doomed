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
  /** What Vein checks. It covers the tree and the exit code, but not the results. */
  payload: string;
  signature: string;
  veinReceipt: VeinCheckReceipt;
  /** Covers everything else in this receipt. See `receiptSignedText`. */
  receiptSignature: string;
}

/** Canonical signing payload matching `vein_core.receipt_signing_payload` byte-for-byte. */
export function receiptSigningPayload(
  r: Pick<VeinCheckReceipt, "bundle_id" | "check_name" | "tree_sha" | "test_suite_sha" | "env_fingerprint" | "exit_code" | "log_digest">,
): string {
  return `${r.bundle_id}|${r.check_name}|${r.tree_sha}|${r.test_suite_sha}|${r.env_fingerprint}|${r.exit_code}|${r.log_digest}`;
}

/** What `receiptSignature` signs. The order of the keys doesn't matter, and the first line keeps it apart from a signed release. */
export function receiptSignedText({ receiptSignature: _, ...receipt }: Partial<DoomedCheckReceipt>): string {
  const sorted = (_key: string, value: unknown) =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value;
  return `doomed-check-receipt\n${JSON.stringify(receipt, sorted)}`;
}

export type ReceiptVerification =
  | { ok: true }
  | { ok: false; code: "invalid_format" | "wrong_app" | "bad_signature" | "check_failed" | "saved_shape_incompatible"; reason: string };

function isSigned(text: string, signature: string, publicKey: KeyObject): boolean {
  const prefix = "doomed-ed25519:";
  if (!signature.startsWith(prefix)) return false;
  try {
    return verify(null, Buffer.from(text, "utf8"), publicKey, Buffer.from(signature.slice(prefix.length), "base64"));
  } catch {
    return false;
  }
}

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
  if (typeof r.receiptSignature !== "string") {
    return { ok: false, code: "bad_signature", reason: "Receipt results aren't signed. Make it again with `doomed check --sign-receipt`" };
  }
  if (!isSigned(r.payload, r.signature, publicKey) || !isSigned(receiptSignedText(r), r.receiptSignature, publicKey)) {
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
