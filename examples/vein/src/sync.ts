// Shared Vein Control Plane sync schema mirroring latest Vein (vein_core + vein_server).
import { choice, collection, defineSync, flag, number, text } from "doomed";

export const BUNDLE_STATES = [
  "verified",
  "admitted",
  "re_queued",
  "quarantined",
  "fixing",
  "fix_forward",
  "needs_hil",
  "waiting",
  "abandoned",
  "rejected",
] as const;

export type BundleStateName = (typeof BUNDLE_STATES)[number];

export const QUARANTINE_ACTIONS = [
  "ClaimFix",
  "FixPassed",
  "FixFailed",
  "EscalateHil",
  "ParkWaiting",
  "ResumeFromWait",
  "Abandon",
] as const;

export type QuarantineActionName = (typeof QUARANTINE_ACTIONS)[number];

export const PROVIDERS = ["doomed", "blood-k2", "shell"] as const;
export const TRUST_TIERS = ["self_reported", "harness_attested", "central_trusted"] as const;

const Domain = collection("domains", {
  name: text(),
  repo: text(),
  trunk: text("main"),
  lkgrSha: text(),
  pendingCount: number(0),
  quarantinedCount: number(0),
  fixForwardCount: number(0),
  needsHilCount: number(0),
  lastTickAction: text("idle"),
  lastTickPassed: flag(true),
  lastTickTier2Runs: number(0),
  doomedPromoted: flag(false),
  incidentsSynced: number(0),
});

const Bundle = collection(
  "bundles",
  {
    domain: text(),
    repo: text(),
    commitSha: text(),
    parentSha: text(),
    treeSha: text(),
    testSuiteSha: text(),
    state: choice(BUNDLE_STATES, "admitted"),
    irreversible: flag(false),
    entangled: flag(false),
    fixAttempts: number(0),
    maxFixAttempts: number(3),
    receiptDiverged: flag(false),
    intent: text(),
    author: text(),
    agent: text(),
    threadId: text(),
    source: text(),
    transcriptPreview: text(),
    culpritDiff: text(),
    trunkDiff: text(),
    replayArtifact: text(),
    linkedReleaseApp: text(),
    linkedReleaseVersion: number(0),
    lastNote: text(),
  },
  { indexes: { byDomain: ["domain"], byState: ["state"] } },
);

const Receipt = collection(
  "receipts",
  {
    bundleId: text(),
    checkName: text(),
    command: text(),
    provider: choice(PROVIDERS, "doomed"),
    trustTier: choice(TRUST_TIERS, "self_reported"),
    exitCode: number(0),
    durationMs: number(0),
    runnerId: text(),
    signaturePreview: text(),
    verdictDigest: text(),
    logTail: text(),
  },
  { indexes: { byBundle: ["bundleId"] } },
);

const TickEvent = collection("ticks", {
  seq: number(0),
  at: number(0),
  summary: text(),
  action: text(),
  domainsPassed: number(0),
  domainsFailed: number(0),
  incidentsSynced: number(0),
  doomedPromoted: flag(false),
  serverUrl: text(),
});

const ServerMeta = collection("serverMeta", {
  serverUrl: text("https://vein.buildwithfriends.dev"),
  engine: text("vein-live-git-ssh-bsqlite"),
  health: choice(["ok", "degraded", "offline"] as const, "ok"),
  lastSyncedAt: number(0),
  totalBundles: number(0),
  totalReceipts: number(0),
});

/** Mirrors Vein's formal `vein_core.apply_quarantine_action` state machine. */
export function nextQuarantineTransition(
  state: BundleStateName,
  attempts: number,
  maxAttempts: number,
  action: QuarantineActionName,
): { state: BundleStateName; attempts: number } | null {
  switch (action) {
    case "ClaimFix":
      if (state === "quarantined" || state === "fix_forward") {
        return attempts >= maxAttempts ? { state: "needs_hil", attempts } : { state: "fixing", attempts: attempts + 1 };
      }
      return null;
    case "FixPassed":
      return state === "fixing" ? { state: "re_queued", attempts } : null;
    case "FixFailed":
      if (state !== "fixing") return null;
      return attempts >= maxAttempts ? { state: "needs_hil", attempts } : { state: "quarantined", attempts };
    case "EscalateHil":
      return state === "quarantined" || state === "fixing" || state === "fix_forward" ? { state: "needs_hil", attempts } : null;
    case "ParkWaiting":
      return state === "quarantined" || state === "needs_hil" ? { state: "waiting", attempts } : null;
    case "ResumeFromWait":
      return state === "waiting" ? { state: "quarantined", attempts } : null;
    case "Abandon":
      return state === "quarantined" || state === "needs_hil" || state === "waiting" || state === "fix_forward"
        ? { state: "abandoned", attempts }
        : null;
  }
}

export function recomputeDomainCounts(tx: any, domainId: string): void {
  const dom = tx.domains.get(domainId);
  if (!dom) return;
  const rows = tx.bundles.by("byDomain", domainId);
  let pendingCount = 0;
  let quarantinedCount = 0;
  let fixForwardCount = 0;
  let needsHilCount = 0;
  for (const b of rows) {
    if (b.state === "admitted" || b.state === "re_queued") pendingCount++;
    else if (b.state === "quarantined" || b.state === "fixing") quarantinedCount++;
    else if (b.state === "fix_forward") fixForwardCount++;
    else if (b.state === "needs_hil") needsHilCount++;
  }
  tx.domains.patch(domainId, { pendingCount, quarantinedCount, fixForwardCount, needsHilCount });
}

export const veinSync = defineSync({
  collections: {
    domains: Domain,
    bundles: Bundle,
    receipts: Receipt,
    ticks: TickEvent,
    serverMeta: ServerMeta,
  },
  presence: {
    cursors: true,
    state: {
      name: text("Operator"),
      color: choice(["accent", "info", "warning", "success", "danger"] as const, "accent"),
    },
  },
  mutators: {
    runTick: {
      input: { id: text() },
      run: (tx, { id }, { now }) => {
        const meta = tx.serverMeta.get("primary");
        let domainsPassed = 0;
        let advancedCount = 0;
        for (const dom of tx.domains.all()) {
          const pending = tx.bundles
            .by("byDomain", dom.id)
            .filter((b) => b.state === "admitted" || b.state === "re_queued");
          if (pending.length > 0) {
            let newestSha = dom.lkgrSha;
            for (const b of pending) {
              tx.bundles.patch(b.id, { state: "verified" });
              newestSha = b.commitSha;
              advancedCount++;
            }
            tx.domains.patch(dom.id, {
              lkgrSha: newestSha,
              lastTickAction: "lkgr_advanced",
              lastTickPassed: true,
              lastTickTier2Runs: dom.lastTickTier2Runs + 1,
              doomedPromoted: dom.id === "app",
            });
            recomputeDomainCounts(tx, dom.id);
          } else {
            tx.domains.patch(dom.id, { lastTickAction: "no_pending_bundles", lastTickPassed: true });
          }
          domainsPassed++;
        }
        const seq = tx.ticks.count() + 1;
        tx.ticks.put({
          id,
          seq,
          at: now,
          summary: advancedCount > 0 ? `Verified ${advancedCount} bundle(s) and advanced LKGR` : "No pending bundles; LKGR unchanged",
          action: advancedCount > 0 ? "lkgr_advanced" : "no_pending_bundles",
          domainsPassed,
          domainsFailed: 0,
          incidentsSynced: 0,
          doomedPromoted: advancedCount > 0,
          serverUrl: meta?.serverUrl ?? "https://vein.buildwithfriends.dev",
        });
        if (meta) tx.serverMeta.patch("primary", { lastSyncedAt: now, health: "ok" });
      },
    },
    transitionBundle: {
      input: { bundleId: text(), action: choice(QUARANTINE_ACTIONS), note: text() },
      run: (tx, { bundleId, action, note }) => {
        const b = tx.bundles.get(bundleId);
        if (!b) return;
        const next = nextQuarantineTransition(b.state, b.fixAttempts, b.maxFixAttempts, action);
        if (!next) return;
        tx.bundles.patch(bundleId, { state: next.state, fixAttempts: next.attempts, lastNote: note });
        recomputeDomainCounts(tx, b.domain);
      },
    },
    ingestIncident: {
      input: {
        bundleId: text(),
        app: text(),
        version: number(0),
        channel: choice(["canary", "lkgr", "stable"] as const, "canary"),
        stage: choice(["trial", "opening", "load"] as const, "trial"),
        reason: text(),
        exploreToken: text(),
        recordingJsonl: text(),
      },
      run: (tx, input, { now }) => {
        const b = tx.bundles.get(input.bundleId);
        if (!b) return;
        const nextState: BundleStateName = b.irreversible || b.entangled ? "fix_forward" : "quarantined";
        const replay = input.recordingJsonl.trim() || input.exploreToken.trim();
        tx.bundles.patch(b.id, {
          state: nextState,
          receiptDiverged: true,
          replayArtifact: replay || b.replayArtifact,
          lastNote: `${input.channel}/${input.stage} v${input.version}: ${input.reason}`,
        });
        const dom = tx.domains.get(b.domain);
        if (dom) {
          tx.domains.patch(dom.id, {
            incidentsSynced: dom.incidentsSynced + 1,
            lastTickAction: nextState === "fix_forward" ? "fix_forward_lkgr_held" : "incident_quarantined",
            lastTickPassed: false,
          });
        }
        recomputeDomainCounts(tx, b.domain);
        const meta = tx.serverMeta.get("primary");
        if (meta) tx.serverMeta.patch("primary", { lastSyncedAt: now });
      },
    },
    linkRelease: {
      input: { bundleId: text(), app: text(), version: number(0) },
      run: (tx, { bundleId, app, version }) => {
        if (!tx.bundles.has(bundleId)) return;
        tx.bundles.patch(bundleId, { linkedReleaseApp: app, linkedReleaseVersion: version });
      },
    },
    setServerUrl: {
      input: { serverUrl: text() },
      run: (tx, { serverUrl }, { now }) => {
        if (!tx.serverMeta.has("primary")) return;
        tx.serverMeta.patch("primary", { serverUrl, lastSyncedAt: now, health: "ok" });
      },
    },
    requestRefresh: {
      input: {},
      run: (tx, _input, { now }) => {
        if (!tx.serverMeta.has("primary")) return;
        tx.serverMeta.patch("primary", { lastSyncedAt: now, health: "ok" });
      },
    },
  },
});
