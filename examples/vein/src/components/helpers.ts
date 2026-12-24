// What the states, checks and actions of Vein are called and look like.
import type { Signal } from "doomed";
import { nextQuarantineTransition, type BundleStateName, type QuarantineActionName } from "../sync";

export function shortSha(sha: string): string {
  if (!sha) return "none";
  return sha.length > 10 ? sha.slice(0, 10) : sha;
}

interface StateLook {
  label: string;
  /** What it means for the change. */
  detail: string;
  icon: "statusDone" | "statusWorking" | "statusNeeds" | "clock" | "close";
  color?: Signal;
}

export const STATES: Record<BundleStateName, StateLook> = {
  verified: { label: "Verified", detail: "It passed the check, and is in the last good version.", icon: "statusDone", color: "success" },
  admitted: { label: "Waiting", detail: "The next check includes it.", icon: "clock" },
  re_queued: { label: "Waiting again", detail: "It has a fix. The next check includes it.", icon: "clock" },
  quarantined: { label: "Quarantined", detail: "It failed, so it's out until someone fixes it.", icon: "statusNeeds", color: "danger" },
  fixing: { label: "Being fixed", detail: "Someone works on a fix.", icon: "statusWorking", color: "warning" },
  fix_forward: { label: "Needs a fix", detail: "It can't be undone, so the last good version waits for a fix.", icon: "statusNeeds", color: "danger" },
  needs_hil: { label: "Needs a person", detail: "Agents couldn't fix it. A person has to decide.", icon: "statusNeeds", color: "danger" },
  waiting: { label: "Parked", detail: "Nothing happens until someone resumes it.", icon: "clock", color: "warning" },
  abandoned: { label: "Abandoned", detail: "Nobody will fix it.", icon: "close" },
  rejected: { label: "Rejected", detail: "It wasn't accepted.", icon: "close" },
};

export function isAttentionState(state: BundleStateName): boolean {
  return (
    state === "quarantined" ||
    state === "fixing" ||
    state === "fix_forward" ||
    state === "needs_hil" ||
    state === "waiting"
  );
}

/** Who ran a check, from least to most trusted. */
export const TRUST = {
  self_reported: "on the author's computer",
  harness_attested: "in the agent's harness",
  central_trusted: "on the central server",
} as const;

const ACTIONS: { action: QuarantineActionName; label: string }[] = [
  { action: "ClaimFix", label: "Start a fix" },
  { action: "FixPassed", label: "Fix passed" },
  { action: "FixFailed", label: "Fix failed" },
  { action: "ResumeFromWait", label: "Resume" },
  { action: "EscalateHil", label: "Ask a person" },
  { action: "ParkWaiting", label: "Park" },
  { action: "Abandon", label: "Abandon" },
];

/** What can be done with a change now. The first one is the most likely. */
export const actionsFor = (state: BundleStateName, attempts: number, maxAttempts: number) =>
  ACTIONS.filter(({ action }) => nextQuarantineTransition(state, attempts, maxAttempts, action) !== null);
