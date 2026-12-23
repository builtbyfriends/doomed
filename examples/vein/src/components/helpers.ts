// Pure formatting, semantic badge mapping, and Vein quarantine transition helpers.
import type { Signal } from "doomed";
import { nextQuarantineTransition, type BundleStateName, type QuarantineActionName } from "../sync";

export function shortSha(sha: string): string {
  if (!sha) return "none";
  return sha.length > 10 ? sha.slice(0, 10) : sha;
}

export function stateLabel(state: BundleStateName): string {
  switch (state) {
    case "verified":
      return "Verified";
    case "admitted":
      return "Admitted";
    case "re_queued":
      return "Re-Queued";
    case "quarantined":
      return "Quarantined";
    case "fixing":
      return "Fixing";
    case "fix_forward":
      return "Fix Forward";
    case "needs_hil":
      return "Needs HIL";
    case "waiting":
      return "Waiting";
    case "abandoned":
      return "Abandoned";
    case "rejected":
      return "Rejected";
  }
}

export function stateSignal(state: BundleStateName): Signal {
  switch (state) {
    case "verified":
      return "success";
    case "admitted":
    case "re_queued":
      return "info";
    case "quarantined":
    case "rejected":
      return "danger";
    case "fixing":
    case "fix_forward":
    case "needs_hil":
    case "waiting":
      return "warning";
    case "abandoned":
      return "accent";
  }
}

export function isAttentionState(state: BundleStateName): boolean {
  return (
    state === "quarantined" ||
    state === "fixing" ||
    state === "fix_forward" ||
    state === "needs_hil" ||
    state === "waiting"
  );
}

export function providerSignal(provider: "doomed" | "blood-k2" | "shell"): Signal {
  if (provider === "doomed") return "accent";
  if (provider === "blood-k2") return "danger";
  return "info";
}

export function trustTierLabel(tier: "self_reported" | "harness_attested" | "central_trusted"): string {
  if (tier === "central_trusted") return "CentralTrusted";
  if (tier === "harness_attested") return "HarnessAttested";
  return "SelfReported";
}

export interface ActionButtonMeta {
  action: QuarantineActionName;
  label: string;
  color: Signal;
}

const ALL_ACTION_BUTTONS: ActionButtonMeta[] = [
  { action: "ClaimFix", label: "Claim Fix", color: "accent" },
  { action: "FixPassed", label: "Mark Fix Passed", color: "success" },
  { action: "FixFailed", label: "Record Fix Failed", color: "warning" },
  { action: "EscalateHil", label: "Escalate HIL", color: "warning" },
  { action: "ParkWaiting", label: "Park Waiting", color: "info" },
  { action: "ResumeFromWait", label: "Resume Quarantine", color: "info" },
  { action: "Abandon", label: "Abandon", color: "danger" },
];

export function legalActionsFor(state: BundleStateName, attempts: number, maxAttempts: number): ActionButtonMeta[] {
  return ALL_ACTION_BUTTONS.filter(
    (meta) => nextQuarantineTransition(state, attempts, maxAttempts, meta.action) !== null,
  );
}
