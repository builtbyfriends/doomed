// Zero-window headless state-management, reactivity, sync-rebase, and 5k-row UI benchmark.
// Measures deterministic algorithmic work counters + wall-clock p50/p95 timings across every hot path.
//
//   bun run bench:headless           run and diff against saved baseline
//   bun run bench:headless --save    save current run as the baseline
//   bun run bench:headless --json    emit raw JSON metrics
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { runHeadlessPerfSuite, type HeadlessPerfMetrics } from "../packages/doomed/test/state-perf-harness";

const BUILD = join(import.meta.dir, "build");
const BASELINE = join(BUILD, "headless-baseline.json");
const saveBaseline = process.argv.includes("--save");
const jsonMode = process.argv.includes("--json");

// Brief JIT warmup before capturing numbers.
runHeadlessPerfSuite({ fast: true });
const metrics = runHeadlessPerfSuite({ fast: false });

if (jsonMode) {
  console.log(JSON.stringify(metrics, null, 2));
} else {
  const previous: HeadlessPerfMetrics | undefined = existsSync(BASELINE) ? await Bun.file(BASELINE).json() : undefined;
  printReport(metrics, previous);
}

if (saveBaseline || !existsSync(BASELINE)) {
  mkdirSync(BUILD, { recursive: true });
  await Bun.write(BASELINE, `${JSON.stringify(metrics, null, 2)}\n`);
  if (!jsonMode) console.log(`\nSaved baseline to ${BASELINE}`);
}

function delta(now: number, prev: number | undefined, unit: string, higherBetter = false): string {
  if (prev === undefined) return "";
  if (prev === 0 && now === 0) return "  (same)";
  const diff = now - prev;
  if (prev === 0) {
    const good = higherBetter ? diff > 0 : diff < 0;
    return `  ${good ? "BETTER" : "WORSE "} +${diff.toFixed(2)}${unit}`;
  }
  const pct = (diff / prev) * 100;
  if (Math.abs(pct) < 2 && Math.abs(diff) < 0.05) return "  (same)";
  const good = higherBetter ? diff > 0 : diff < 0;
  const sign = diff > 0 ? "+" : "";
  return `  ${good ? "BETTER" : "WORSE "} ${sign}${diff.toFixed(2)}${unit} (${sign}${pct.toFixed(0)}%)`;
}

function printReport(m: HeadlessPerfMetrics, prev?: HeadlessPerfMetrics): void {
  const row = (label: string, val: number, p: number | undefined, unit: string, higher = false) =>
    console.log(`${label.padEnd(36)} ${val.toFixed(2).padStart(8)} ${unit.padEnd(6)}${delta(val, p, unit, higher)}`);

  console.log("=== Headless Doomed State & UI Benchmark (Zero OS Window) ===\n");
  console.log("-- Algorithmic Work Counters (deterministic) --");
  row("Widget toggle unrelated renders", m.widgetIsolation.unrelatedFeatureRenders, prev?.widgetIsolation.unrelatedFeatureRenders, "runs");
  row("Sync mutation unrelated renders", m.syncIsolation.unrelatedFeatureRenders, prev?.syncIsolation.unrelatedFeatureRenders, "runs");
  row("Sync status unrelated renders", m.syncIsolation.statusFlipUnrelatedRenders, prev?.syncIsolation.statusFlipUnrelatedRenders, "runs");
  row("Keyed 1k reorder reused rows", m.keyedListReorder.reusedRowElements, prev?.keyedListReorder.reusedRowElements, "rows", true);
  row("Keyed 1k reorder comp reruns", m.keyedListReorder.componentReruns, prev?.keyedListReorder.componentReruns, "runs");
  row("Unmounted widgets retained", m.widgetLifecycleGc.retainedAfterUnmount, prev?.widgetLifecycleGc.retainedAfterUnmount, "objs");
  row("5k typing filter (inline vs derived)", m.derivedVsInline.derivedFilterRuns, m.derivedVsInline.inlineFilterRuns, "runs");
  row("5k badge rerenders (inline vs derived)", m.derivedVsInline.derivedBadgeRenders, m.derivedVsInline.inlineBadgeRenders, "runs");
  row("Field `uses` unrelated renders", m.fieldUsesIsolation.unrelatedSiblingRenders, prev?.fieldUsesIsolation?.unrelatedSiblingRenders, "runs");
  row("Unmounted scoped features retained", m.scopedLifecycleGc.retainedAfterUnmount, prev?.scopedLifecycleGc?.retainedAfterUnmount, "objs");

  console.log("\n-- Hot-Path Latencies (ms / us) --");
  row("Widget toggle p50", m.widgetIsolation.p50Ms, prev?.widgetIsolation.p50Ms, "ms");
  row("Widget toggle p95", m.widgetIsolation.p95Ms, prev?.widgetIsolation.p95Ms, "ms");
  row("Sync event p50", m.syncIsolation.p50Ms, prev?.syncIsolation.p50Ms, "ms");
  row("Sync event p95", m.syncIsolation.p95Ms, prev?.syncIsolation.p95Ms, "ms");
  row("120Hz frame + 200 outbox p50", m.frameTimerWithOutbox.p50Ms, prev?.frameTimerWithOutbox.p50Ms, "ms");
  row("120Hz frame + 200 outbox p95", m.frameTimerWithOutbox.p95Ms, prev?.frameTimerWithOutbox.p95Ms, "ms");
  row("120Hz frame + 200 outbox max", m.frameTimerWithOutbox.maxMs, prev?.frameTimerWithOutbox.maxMs, "ms");
  row("5k-list boolean toggle p50", m.dirtyFieldValidation.p50Ms, prev?.dirtyFieldValidation.p50Ms, "ms");
  row("5k-list boolean toggle p95", m.dirtyFieldValidation.p95Ms, prev?.dirtyFieldValidation.p95Ms, "ms");
  row("Keyed 1k reorder p50", m.keyedListReorder.p50Ms, prev?.keyedListReorder.p50Ms, "ms");
  row("Keyed 1k reorder p95", m.keyedListReorder.p95Ms, prev?.keyedListReorder.p95Ms, "ms");
  row("Widget GC snapshot", m.widgetLifecycleGc.snapshotMs, prev?.widgetLifecycleGc.snapshotMs, "ms");
  row("Sync rebase 5k point-patch p50", m.syncRebaseAndSnapshot.rebasePointPatchP50Ms, prev?.syncRebaseAndSnapshot.rebasePointPatchP50Ms, "ms");
  row("Sync rebase 5k scan-all p50", m.syncRebaseAndSnapshot.rebaseScanAllP50Ms, prev?.syncRebaseAndSnapshot.rebaseScanAllP50Ms, "ms");
  row("Sync secondary index lookup", m.syncRebaseAndSnapshot.indexedLookupUs, prev?.syncRebaseAndSnapshot.indexedLookupUs, "us");
  row("Sync 5k hot-swap snapshot", m.syncRebaseAndSnapshot.snapshotMs, prev?.syncRebaseAndSnapshot.snapshotMs, "ms");
  row("Headless 5k typing p50", m.headless5kPipeline.typingP50Ms, prev?.headless5kPipeline.typingP50Ms, "ms");
  row("Headless 5k typing p95", m.headless5kPipeline.typingP95Ms, prev?.headless5kPipeline.typingP95Ms, "ms");
  row("Headless 5k filter p50", m.headless5kPipeline.filter5kP50Ms, prev?.headless5kPipeline.filter5kP50Ms, "ms");
  row("Headless 5k filter p95", m.headless5kPipeline.filter5kP95Ms, prev?.headless5kPipeline.filter5kP95Ms, "ms");
  row("Headless 5k scroll p50", m.headless5kPipeline.scroll120HzP50Ms, prev?.headless5kPipeline.scroll120HzP50Ms, "ms");
  row("Headless 5k scroll p95", m.headless5kPipeline.scroll120HzP95Ms, prev?.headless5kPipeline.scroll120HzP95Ms, "ms");
  row("5k typing p50 (inline -> derived)", m.derivedVsInline.derivedTypingP50Ms, m.derivedVsInline.inlineTypingP50Ms, "ms");
  row("Field `uses` 120Hz tick p50", m.fieldUsesIsolation.p50Ms, prev?.fieldUsesIsolation?.p50Ms, "ms");
  row("Field `uses` 120Hz tick p95", m.fieldUsesIsolation.p95Ms, prev?.fieldUsesIsolation?.p95Ms, "ms");
  row("Scoped 40-instance batch", m.scopedLifecycleGc.batchMs, prev?.scopedLifecycleGc?.batchMs, "ms");
  row("Scoped GC snapshot", m.scopedLifecycleGc.snapshotMs, prev?.scopedLifecycleGc?.snapshotMs, "ms");
}
