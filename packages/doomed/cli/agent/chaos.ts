// CLI handler for `doomed chaos`:
// - Default: deterministic multi-client chaos fuzzing (`runChaos`)
// - `--http`: live HTTP/WS traffic & chaos load simulator (`simulateHttpTraffic`)
// - `--proxy`: live interactive HTTP/WS chaos proxy in front of the project's sync server (`createChaosProxy`)
import {
  CHAOS_PROFILES,
  createChaosProxy,
  runChaos,
  simulateHttpTraffic,
  type ChaosProfileName,
} from "../../src/sync/chaos";
import { createSyncServer } from "../../src/sync/server";
import type { LoadedApp } from "./load";

export interface ChaosCliOptions {
  runs?: number;
  clients?: number;
  steps?: number;
  seed?: number;
  profile?: string;
  http?: boolean;
  proxy?: boolean;
  port?: number;
  host?: string;
  json?: boolean;
}

function resolveProfile(name?: string): ChaosProfileName {
  if (!name) return "flaky-wifi";
  if (Object.hasOwn(CHAOS_PROFILES, name)) return name as ChaosProfileName;
  throw new Error(`Unknown chaos profile "${name}". Available: ${Object.keys(CHAOS_PROFILES).join(", ")}`);
}

export async function runChaosCli(loaded: LoadedApp, options: ChaosCliOptions = {}): Promise<boolean> {
  if (!loaded.app.sync) {
    console.log("chaos: this app does not declare a sync schema (`defineSync`)");
    return true;
  }

  // Mode 1: Interactive live HTTP/WS chaos proxy
  if (options.proxy) {
    const profile = resolveProfile(options.profile);
    const server = loaded.createServer() ?? createSyncServer(loaded.app.sync);
    const preset = CHAOS_PROFILES[profile];
    const proxy = createChaosProxy(server, {
      ...preset,
      seed: options.seed ?? 1,
      onEvent(ev) {
        const tag = ev.fault ? `FAULT:${ev.fault}` : "OK";
        const who = ev.clientId ? ` ${ev.clientId}` : "";
        console.log(`[chaos ${ev.method} ${ev.path}${who}] ${ev.status} ${ev.latencyMs}ms ${tag}`);
      },
    });
    const bound = proxy.listen({ port: options.port ?? 4100, hostname: options.host ?? "127.0.0.1" });
    console.log(`Doomed chaos proxy (${profile}) listening at ${bound.url}/sync — press Ctrl+C to stop`);
    await new Promise<void>((resolve) => {
      const done = () => {
        bound.stop();
        server.stop();
        resolve();
      };
      process.once("SIGINT", done);
      process.once("SIGTERM", done);
    });
    return true;
  }

  // Mode 2: Live HTTP/WS traffic & chaos load simulation
  if (options.http) {
    const profile = resolveProfile(options.profile);
    const server = loaded.createServer() ?? createSyncServer(loaded.app.sync);
    try {
      const report = await simulateHttpTraffic({
        schema: loaded.app.sync,
        server,
        chaos: { ...CHAOS_PROFILES[profile], retryAfterSec: 0.2 },
        clients: options.clients ?? 5,
        mutationsPerClient: options.steps ?? 8,
        seed: options.seed ?? 1,
        reconnectStormFraction: 0.4,
      });
      const ps = report.proxyStats;
      console.log(
        [
          `chaos --http (${profile}, seed=${report.seed}, clients=${report.clients}): ${report.ok ? "CONVERGED" : "DIVERGED"}`,
          `  mutations: ${report.mutationsEnqueued} enqueued (${report.mutationsRejected} rejected), ${report.opsPerSec} ops/sec, cursors: ${report.cursorFramesSent}`,
          `  http: ${ps.requests} reqs (${ps.succeeded} ok, ${ps.failed} faulted) | latency p50=${ps.p50LatencyMs}ms p95=${ps.p95LatencyMs}ms p99=${ps.p99LatencyMs}ms`,
          `  faults: dropBefore=${ps.droppedBefore} dropAfterCommit=${ps.droppedAfterCommit} dupPush=${ps.duplicatedPushes} 429=${ps.injected429} 503=${ps.injected503} wsDrop=${ps.wsDropped} wsBlock=${ps.wsBlocked} partition=${ps.partitioned}`,
          `  settle: ${report.settleMs}ms | droppedPresence=${report.serverStats.droppedPresenceFrames}`,
          ...(report.divergence ? [`  problem: ${report.divergence}`] : []),
        ].join("\n"),
      );
      return report.ok;
    } finally {
      server.stop();
    }
  }

  // Mode 3 (default): Deterministic zero-sleep multi-client chaos fuzzer
  const runs = Math.max(1, options.runs ?? 20);
  const startSeed = options.seed ?? 1;
  const clients = options.clients ?? 4;
  const steps = options.steps ?? 150;

  let totalActions = 0;
  let totalDroppedAcks = 0;
  let totalDroppedPulls = 0;
  let totalCrashes = 0;
  let totalPartitions = 0;

  for (let i = 0; i < runs; i++) {
    const seed = startSeed + i;
    const server = loaded.createServer() ?? createSyncServer(loaded.app.sync);
    try {
      const report = runChaos({
        app: loaded.app,
        server,
        clients,
        steps,
        seed,
      });
      totalActions += report.counts.actions + report.counts.mutations;
      totalDroppedAcks += report.counts.droppedPushAcks;
      totalDroppedPulls += report.counts.droppedPullResponses;
      totalCrashes += report.counts.crashRelaunches;
      totalPartitions += report.counts.partitions;

      if (!report.ok) {
        if (options.json) {
          console.log(JSON.stringify({ ok: false, seed, failingStep: report.failingStep ?? steps, problem: report.problem, trace: report.trace.slice(-15) }));
        } else {
          console.log(`chaos FAILED on seed=${seed} (step ${report.failingStep ?? steps}): ${report.problem}`);
          const tail = report.trace.slice(-15);
          for (const t of tail) {
            console.log(`  step ${t.step} [client ${t.client}] ${t.kind}: ${t.detail}`);
          }
          console.log(`Reproduce with: doomed chaos --runs 1 --seed ${seed} --clients ${clients} --steps ${steps}`);
        }
        return false;
      }
    } finally {
      server.stop();
    }
  }

  if (options.json) {
    console.log(
      JSON.stringify({
        ok: true,
        runs,
        clients,
        steps,
        seeds: [startSeed, startSeed + runs - 1],
        actions: totalActions,
        droppedAcks: totalDroppedAcks,
        droppedPulls: totalDroppedPulls,
        partitions: totalPartitions,
        crashes: totalCrashes,
      }),
    );
  } else {
    console.log(
      `chaos: ${runs} runs (${clients} clients x ${steps} steps, seeds ${startSeed}..${startSeed + runs - 1}) — all converged` +
        ` [actions=${totalActions}, droppedAcks=${totalDroppedAcks}, droppedPulls=${totalDroppedPulls}, partitions=${totalPartitions}, crashes=${totalCrashes}]`,
    );
  }
  return true;
}
