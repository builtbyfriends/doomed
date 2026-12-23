// Live Vein-to-Doomed Sync Bridge Server (`bun run api`).
// Connects Doomed desktop & web clients directly to any live Vein Blood server
// (default: https://vein.buildwithfriends.dev) and streams live updates over WebSocket/HTTP sync.
import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { createSyncServer, memorySyncBackend, reject } from "doomed/server";
import { veinSeed } from "./src/api";
import { nextQuarantineTransition, veinSync, type BundleStateName } from "./src/sync";

const port = Number(process.env.PORT ?? 4200);
const host = process.env.HOST ?? "127.0.0.1";
const mode = process.env.VEIN_MODE ?? "live";
let activeVeinUrl = (process.env.VEIN_SERVER_URL ?? "https://vein.buildwithfriends.dev").replace(/\/+$/, "");
const defaultLocalDb = "/Users/zacknovosad/Projects/vein/deploy/runtime/vein.sqlite";
const veinSqlitePath = process.env.VEIN_SQLITE_DB ?? (existsSync(defaultLocalDb) ? defaultLocalDb : "");
const pollIntervalMs = Number(process.env.VEIN_POLL_MS ?? 4000);

const backend = memorySyncBackend({ seed: mode === "mock" ? veinSeed : undefined });
const tickHistory: Record<string, any>[] = [];

function normalizeState(raw: string): BundleStateName {
  const s = raw.toLowerCase().replace(/([a-z])([A-Z])/g, "$1_$2");
  const map: Record<string, BundleStateName> = {
    verified: "verified",
    admitted: "admitted",
    re_queued: "re_queued",
    requeued: "re_queued",
    quarantined: "quarantined",
    fixing: "fixing",
    fix_forward: "fix_forward",
    fixforward: "fix_forward",
    needs_hil: "needs_hil",
    needshil: "needs_hil",
    waiting: "waiting",
    abandoned: "abandoned",
    rejected: "rejected",
  };
  return map[s] ?? "admitted";
}

function normalizeTrustTier(raw: string): "self_reported" | "harness_attested" | "central_trusted" {
  const s = raw.toLowerCase();
  if (s.includes("central")) return "central_trusted";
  if (s.includes("harness")) return "harness_attested";
  return "self_reported";
}

function normalizeProvider(raw: string): "doomed" | "blood-k2" | "shell" {
  if (raw === "doomed" || raw === "blood-k2") return raw;
  return "shell";
}

function readLocalVeinSqlite(dbPath: string) {
  if (!dbPath || !existsSync(dbPath)) return null;
  const db = new Database(dbPath, { readonly: true });
  try {
    const bundleRows = db.query<Record<string, any>, []>("SELECT * FROM bundles ORDER BY seq DESC LIMIT 100").all();
    const receiptRows = db.query<Record<string, any>, []>("SELECT * FROM receipts").all();
    const replayRows = db.query<{ bundle_id: string; replay_artifact: string }, []>("SELECT bundle_id, replay_artifact FROM bundle_replays").all();
    const releaseRows = db.query<{ app: string; version: number; bundle_id: string }, []>("SELECT app, version, bundle_id FROM release_bundles").all();
    const replays = new Map(replayRows.map((r) => [r.bundle_id, r.replay_artifact]));
    const releases = new Map(releaseRows.map((r) => [r.bundle_id, { app: r.app, version: r.version }]));

    const bundles = bundleRows.map((r) => {
      const rel = releases.get(r.id);
      return {
        id: String(r.id),
        domain: String(r.domain),
        repo: String(r.repo),
        commitSha: String(r.commit_sha),
        parentSha: String(r.parent_sha),
        treeSha: String(r.tree_sha),
        testSuiteSha: String(r.test_suite_sha),
        state: normalizeState(String(r.state)),
        irreversible: Boolean(r.irreversible),
        entangled: Boolean(r.entangled),
        fixAttempts: Number(r.fix_attempts ?? 0),
        maxFixAttempts: Number(r.max_fix_attempts ?? 3),
        receiptDiverged: Boolean(r.receipt_diverged),
        intent: String(r.ctx_intent ?? ""),
        author: String(r.ctx_author ?? ""),
        agent: String(r.ctx_agent ?? ""),
        threadId: String(r.ctx_thread_id ?? ""),
        source: String(r.ctx_source ?? ""),
        transcriptPreview: String(r.ctx_transcript_preview ?? ""),
        culpritDiff: "",
        trunkDiff: "",
        replayArtifact: replays.get(String(r.id)) ?? "",
        linkedReleaseApp: rel?.app ?? "",
        linkedReleaseVersion: rel?.version ?? 0,
        lastNote: "",
      };
    });

    const receipts = receiptRows.map((r) => ({
      id: String(r.id),
      bundleId: String(r.bundle_id),
      checkName: String(r.check_name),
      command: String(r.command),
      provider: normalizeProvider(String(r.provider ?? "shell")),
      trustTier: normalizeTrustTier(String(r.trust_tier ?? "self_reported")),
      exitCode: Number(r.exit_code ?? 0),
      durationMs: Number(r.duration_ms ?? 0),
      runnerId: String(r.runner_id ?? ""),
      signaturePreview: String(r.signature ?? "").slice(0, 64),
      verdictDigest: String(r.verdict_digest ?? ""),
      logTail: String(r.log_tail ?? "").slice(0, 600),
    }));

    return { bundles, receipts };
  } catch {
    return null;
  } finally {
    db.close();
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status}: ${text || res.statusText}`);
  }
  return (await res.json()) as T;
}

async function hydrateFromLiveVein(): Promise<void> {
  if (mode === "mock") return;
  const now = Date.now();
  try {
    const [health, status, quarantine] = await Promise.all([
      fetchJson<{ status: string; engine: string }>(`${activeVeinUrl}/health`),
      fetchJson<{ total_bundles: number; total_receipts: number; domains: any[] }>(`${activeVeinUrl}/train/status`),
      fetchJson<any[]>(`${activeVeinUrl}/quarantine`).catch(() => []),
    ]);

    const localDb = readLocalVeinSqlite(veinSqlitePath);
    const bundleMap = new Map<string, Record<string, any>>();
    const receipts: Record<string, any>[] = [];

    if (localDb) {
      for (const b of localDb.bundles) bundleMap.set(b.id, b);
      receipts.push(...localDb.receipts);
    }

    // Enrich quarantined bundles with live HTTP handoff diffs & transcripts.
    for (const q of quarantine) {
      const id = String(q.id);
      const existing = bundleMap.get(id);
      let handoff: any = null;
      try {
        handoff = await fetchJson<any>(`${activeVeinUrl}/quarantine/${encodeURIComponent(id)}/handoff`);
      } catch {
        handoff = null;
      }
      bundleMap.set(id, {
        id,
        domain: String(q.domain),
        repo: String(q.repo),
        commitSha: String(q.commit_sha),
        parentSha: String(q.parent_sha),
        treeSha: String(q.tree_sha),
        testSuiteSha: String(q.test_suite_sha),
        state: normalizeState(String(q.state)),
        irreversible: Boolean(q.irreversible),
        entangled: Boolean(q.entangled),
        fixAttempts: Number(q.fix_attempts ?? 0),
        maxFixAttempts: Number(q.max_fix_attempts ?? 3),
        receiptDiverged: Boolean(q.receipt_diverged),
        intent: String(q.context?.intent ?? existing?.intent ?? ""),
        author: String(q.context?.author ?? existing?.author ?? ""),
        agent: String(q.context?.agent ?? existing?.agent ?? ""),
        threadId: String(q.context?.thread_id ?? existing?.threadId ?? ""),
        source: String(q.context?.source ?? existing?.source ?? ""),
        transcriptPreview: String(handoff?.original_transcript ?? q.context?.transcript_preview ?? existing?.transcriptPreview ?? ""),
        culpritDiff: String(handoff?.culprit_diff ?? existing?.culpritDiff ?? ""),
        trunkDiff: String(handoff?.trunk_diff_since_culprit ?? existing?.trunkDiff ?? ""),
        replayArtifact: String(handoff?.replay_artifact ?? existing?.replayArtifact ?? ""),
        linkedReleaseApp: existing?.linkedReleaseApp ?? "",
        linkedReleaseVersion: existing?.linkedReleaseVersion ?? 0,
        lastNote: existing?.lastNote ?? "",
      });
    }

    const bundles = [...bundleMap.values()];
    const domains = (status.domains ?? []).map((d: any) => {
      const sample = bundles.find((b) => b.domain === d.domain);
      return {
        id: String(d.domain),
        name: String(d.domain),
        repo: sample?.repo ?? "builtbyfriends/buildwithfriends",
        trunk: "main",
        lkgrSha: String(d.lkgr_sha ?? ""),
        pendingCount: Number(d.pending_count ?? 0),
        quarantinedCount: Number(d.quarantined_count ?? 0),
        fixForwardCount: Number(d.fix_forward_count ?? 0),
        needsHilCount: Number(d.needs_hil_count ?? 0),
        lastTickAction: "synced",
        lastTickPassed: Number(d.quarantined_count ?? 0) === 0 && Number(d.needs_hil_count ?? 0) === 0,
        lastTickTier2Runs: tickHistory.length,
        doomedPromoted: false,
        incidentsSynced: 0,
      };
    });

    backend.restoreData({
      serverMeta: [
        {
          id: "primary",
          serverUrl: activeVeinUrl,
          engine: health.engine ?? "vein-blood-bsqlite",
          health: health.status === "ok" ? "ok" : "degraded",
          lastSyncedAt: now,
          totalBundles: Number(status.total_bundles ?? bundles.length),
          totalReceipts: Number(status.total_receipts ?? receipts.length),
        },
      ],
      domains,
      bundles,
      receipts,
      ticks: tickHistory,
    });
  } catch {
    const prev = backend.snapshotData();
    backend.restoreData({
      ...prev,
      serverMeta: [
        {
          id: "primary",
          serverUrl: activeVeinUrl,
          engine: "unreachable",
          health: "offline",
          lastSyncedAt: now,
          totalBundles: prev.bundles?.length ?? 0,
          totalReceipts: prev.receipts?.length ?? 0,
        },
      ],
    });
  }
}

// Track pending async bridge tasks triggered by Doomed synchronous mutators.
function scheduleLiveAction(task: () => Promise<void>): void {
  if (mode === "mock") return;
  void task()
    .then(() => hydrateFromLiveVein())
    .catch((err) => {
      console.error("[vein-bridge]", err instanceof Error ? err.message : String(err));
      void hydrateFromLiveVein();
    });
}

const syncServer = createSyncServer(veinSync, {
  backend,
  mutators: {
    runTick: (tx, input, ctx) => {
      veinSync.mutators.runTick.run(tx, input, ctx);
      scheduleLiveAction(async () => {
        const res = await fetchJson<any>(`${activeVeinUrl}/train/tick`, { method: "POST" });
        const domains = Array.isArray(res.domains) ? res.domains : [];
        const passed = domains.filter((d: any) => d.passed).length;
        const failed = domains.filter((d: any) => d.ran && !d.passed).length;
        const action = domains[0]?.action ?? "no_pending_bundles";
        tickHistory.push({
          id: input.id,
          seq: tickHistory.length + 1,
          at: Date.now(),
          summary: `Tick ${action} (${passed} passed, ${failed} failed)`,
          action,
          domainsPassed: passed,
          domainsFailed: failed,
          incidentsSynced: Number(res.incidents_synced ?? 0),
          doomedPromoted: Boolean(res.doomed_promoted),
          serverUrl: activeVeinUrl,
        });
      });
    },
    transitionBundle: (tx, input, ctx) => {
      const b = tx.bundles.get(input.bundleId);
      if (!b) throw reject("not_found", `Bundle not found: ${input.bundleId}`);
      const next = nextQuarantineTransition(b.state, b.fixAttempts, b.maxFixAttempts, input.action);
      if (!next) throw reject("conflict", `Illegal transition ${input.action} from "${b.state}"`);
      veinSync.mutators.transitionBundle.run(tx, input, ctx);
      scheduleLiveAction(async () => {
        await fetchJson(`${activeVeinUrl}/quarantine/${encodeURIComponent(input.bundleId)}/transition`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: input.action, note: input.note }),
        });
      });
    },
    ingestIncident: (tx, input, ctx) => {
      if (!tx.bundles.has(input.bundleId)) throw reject("not_found", `Bundle not found: ${input.bundleId}`);
      if (!input.app.trim() || !input.reason.trim()) throw reject("validation", "App ID and crash reason are required");
      veinSync.mutators.ingestIncident.run(tx, input, ctx);
      scheduleLiveAction(async () => {
        await fetchJson(`${activeVeinUrl}/incidents/doomed`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            bundle_id: input.bundleId,
            incident_id: `inc_ui_${Date.now()}`,
            app: input.app,
            version: input.version,
            channel: input.channel,
            stage: input.stage,
            reason: input.reason,
            recording_jsonl: input.recordingJsonl,
            explore_token: input.exploreToken,
          }),
        });
      });
    },
    linkRelease: (tx, input, ctx) => {
      if (!tx.bundles.has(input.bundleId)) throw reject("not_found", `Bundle not found: ${input.bundleId}`);
      if (!input.app.trim() || input.version <= 0) throw reject("validation", "Release link requires app ID and positive version");
      veinSync.mutators.linkRelease.run(tx, input, ctx);
      scheduleLiveAction(async () => {
        await fetchJson(`${activeVeinUrl}/releases/link`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ app: input.app, version: input.version, bundle_id: input.bundleId }),
        });
      });
    },
    setServerUrl: (tx, input, ctx) => {
      const trimmed = input.serverUrl.trim().replace(/\/+$/, "");
      if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
        throw reject("validation", "Server URL must begin with http:// or https://");
      }
      activeVeinUrl = trimmed;
      veinSync.mutators.setServerUrl.run(tx, { serverUrl: trimmed }, ctx);
      scheduleLiveAction(async () => {});
    },
    requestRefresh: (tx, input, ctx) => {
      veinSync.mutators.requestRefresh.run(tx, input, ctx);
      scheduleLiveAction(async () => {});
    },
  },
});

await hydrateFromLiveVein();
if (mode !== "mock" && pollIntervalMs > 0) {
  setInterval(() => void hydrateFromLiveVein(), pollIntervalMs).unref?.();
}

const server = Bun.serve({
  port,
  hostname: host,
  idleTimeout: 0,
  fetch(req, srv) {
    const url = new URL(req.url);
    if (url.pathname === "/health") {
      return Response.json({ status: "ok", service: "vein-doomed-bridge", mode, veinServer: activeVeinUrl });
    }
    return syncServer.fetch(req, srv);
  },
  websocket: syncServer.websocket,
});

console.log(`Vein Doomed Sync Bridge listening on ${server.url} (mode=${mode}, target=${activeVeinUrl})`);
