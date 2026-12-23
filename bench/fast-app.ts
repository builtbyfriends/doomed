// Compiled AOT target for `bench/fast.ts`. Runs both the window and app processes of `bench/apps/doomed`.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dlopen } from "bun:ffi";
import { RUN_APP_CODE } from "../packages/doomed/src/messages";
import { runProgram } from "../packages/doomed/src/program";
import { AppProcess } from "../packages/doomed/src/app-process";
import { openWindow } from "../packages/doomed/src/window/macos";
import { Pictures } from "../packages/doomed/src/window/macos-picture";
import { ShmHost } from "../packages/doomed/src/window/shm";
import { backgroundOf } from "../packages/doomed/src/ui/tokens";
import benchApp from "./apps/doomed/src/app";
import config from "./apps/doomed/doomed.config";
import type { FastMetrics } from "./fast";

if (process.env[RUN_APP_CODE]) {
  runProgram({ default: benchApp }, { id: config.id, version: 1, design: config.design });
} else {
  const home = mkdtempSync(join(tmpdir(), "doomed-fast-bench-"));
  process.env.HOME = home;
  const startedAt = performance.now();

  const { symbols: system } = dlopen("/usr/lib/libSystem.B.dylib", {
    proc_pid_rusage: { args: ["i32", "i32", "ptr"], returns: "i32" },
    mach_timebase_info: { args: ["ptr"], returns: "i32" },
  });
  const tb = new Uint32Array(2);
  system.mach_timebase_info(tb);
  const msPerTick = tb[0]! / tb[1]! / 1_000_000;
  const usage = (pid: number) => {
    const buf = Buffer.alloc(512);
    if (system.proc_pid_rusage(pid, 4, buf) !== 0) return { cpu: 0, mem: 0 };
    return {
      cpu: Number(buf.readBigUInt64LE(16) + buf.readBigUInt64LE(24)) * msPerTick,
      // rusage_info_v4: ri_phys_footprint is at byte offset 72
      mem: Number(buf.readBigUInt64LE(72)) / 1_000_000,
    };
  };

  let launchMs = 0;
  const presented: number[] = [];
  const drawDurations: number[] = [];
  let waitNextDraw: (() => void) | undefined;

  const origShow = Pictures.prototype.show;
  Pictures.prototype.show = function (...args) {
    const t0 = performance.now();
    const ok = origShow.apply(this, args);
    const t1 = performance.now();
    if (ok) {
      if (launchMs === 0) launchMs = t1 - startedAt;
      presented.push(t1);
      drawDurations.push(t1 - t0);
      const cb = waitNextDraw;
      waitNextDraw = undefined;
      cb?.();
    }
    return ok;
  };

  let windowRef: ReturnType<typeof openWindow> | undefined;
  let animating = false;
  let early: Parameters<ReturnType<typeof openWindow>["draw"]> | undefined;
  const shm = ShmHost.create();

  const appProc = new AppProcess(process.execPath, {
    onDraw: (shapes, page) => (windowRef ? windowRef.draw(shapes, page) : void (early = [shapes, page])),
    onAnimate: (active) => {
      animating = active;
      windowRef?.animate(active);
    },
    onTitle: (title) => windowRef?.setTitle(title),
    onCopy: (text) => windowRef?.copy(text),
    onRequest: () => {},
    onError: (err) => console.error("APP ERROR:", err),
    onExit: () => {},
  });
  const childPid: number = (appProc as any).child.pid;
  const cost = () => {
    const a = usage(process.pid);
    const b = usage(childPid);
    return { cpu: a.cpu + b.cpu, mem: a.mem + b.mem };
  };

  windowRef = openWindow(
    { title: "Bench", width: 900, height: 700, background: backgroundOf(config.design) },
    (event) => appProc.input({ type: "event", event }),
    () => appProc.frame(),
    shm,
  );
  if (animating) windowRef.animate(true);
  if (early) windowRef.draw(...early);
  void windowRef.run();
  await appProc.start({}, windowRef.size(), false, shm?.info);

  while (launchMs === 0) await Bun.sleep(2);
  await Bun.sleep(1_200);
  const idleBefore = cost();
  const tIdle0 = performance.now();
  await Bun.sleep(500);
  const tIdle1 = performance.now();
  const idleAfter = cost();
  const idleCpuPct = ((idleAfter.cpu - idleBefore.cpu) / (tIdle1 - tIdle0)) * 100;
  const memoryIdleMb = idleAfter.mem;

  const key = (k: string, text = k.length === 1 ? k : "") =>
    appProc.input({ type: "event", event: { type: "key", key: k, text, shift: false, option: false, command: false } });

  const waitDraw = () => new Promise<void>((resolve) => {
    const t = setTimeout(resolve, 250);
    waitNextDraw = () => {
      clearTimeout(t);
      resolve();
    };
  });

  // 1. Typing latency (20 keys in Echo)
  key("Tab", "");
  await waitDraw();
  const typing: number[] = [];
  for (let i = 0; i < 20; i++) {
    await Bun.sleep(30);
    const t0 = performance.now();
    const p = waitDraw();
    if (i % 2 === 0) key("a", "a");
    else key("Backspace", "");
    await p;
    typing.push(performance.now() - t0);
  }

  // 2. Filtering 5,000 rows latency (20 keys in Filter)
  key("Tab", "");
  await waitDraw();
  const filtering: number[] = [];
  for (let i = 0; i < 20; i++) {
    await Bun.sleep(30);
    const t0 = performance.now();
    const p = waitDraw();
    if (i % 2 === 0) key("7", "7");
    else key("Backspace", "");
    await p;
    filtering.push(performance.now() - t0);
  }

  // 3. Scrolling 5,000 rows at 120Hz for 1.2s (driven from a Worker so postMessage wakes CFRunLoop/kqueue just like hardware events)
  await Bun.sleep(200);
  const scrollStartIdx = presented.length;
  const scrollCpu0 = cost().cpu;
  const scrollT0 = performance.now();
  const scrollDuration = 1_200;
  await new Promise<void>((resolve) => {
    const worker = new Worker(new URL("./fast-scroll-worker.ts", import.meta.url).href, { argv: [String(scrollDuration)] });
    worker.onmessage = ({ data }) => {
      if (data === 1) windowRef!.post({ type: "scroll", by: 20 });
      else {
        worker.terminate();
        resolve();
      }
    };
  });
  const scrollT1 = performance.now();
  const scrollCpu1 = cost().cpu;
  await Bun.sleep(100);
  const scrollTimes = presented.slice(scrollStartIdx).filter((t) => t > scrollT0 + 150 && t <= scrollT1);
  const scrollDurs = drawDurations.slice(scrollStartIdx, scrollStartIdx + scrollTimes.length).sort((a, b) => a - b);
  const scrollIntervals: number[] = [];
  for (let i = 1; i < scrollTimes.length; i++) scrollIntervals.push(scrollTimes[i]! - scrollTimes[i - 1]!);
  const scrollFps = scrollTimes.length > 1 ? ((scrollTimes.length - 1) / (scrollTimes.at(-1)! - scrollTimes[0]!)) * 1000 : 0;
  const frameMs = 1000 / 120;
  const lateFrames = scrollIntervals.reduce((s, dt) => s + Math.max(0, Math.round(dt / frameMs) - 1), 0);
  const totalFrames = scrollIntervals.reduce((s, dt) => s + dt, 0) / frameMs || 1;
  const scrollLatePct = (lateFrames / totalFrames) * 100;
  const scrollCpuPct = ((scrollCpu1 - scrollCpu0) / (scrollT1 - scrollT0)) * 100;
  const scrollDrawP50 = percentile(scrollDurs, 0.5);

  // Focus back to Echo (Shift+Tab)
  appProc.input({ type: "event", event: { type: "key", key: "Tab", text: "", shift: true, option: false, command: false } });
  await waitDraw();

  // 4. Moving squares: 250, 8k, 32k, 64k, 128k
  const squareLevels = [1, 6, 8, 9, 10];
  const squares: FastMetrics["squares"] = {};
  let peakMem = cost().mem;
  let currentSevens = 0;

  for (const sevens of squareLevels) {
    const count = 125 * 2 ** sevens;
    while (currentSevens < sevens) {
      key("7", "7");
      currentSevens++;
    }
    await Bun.sleep(sevens === 1 ? 500 : 350);
    const startIdx = presented.length;
    const cpu0 = cost().cpu;
    const t0 = performance.now();
    await Bun.sleep(1_000);
    const t1 = performance.now();
    const afterCost = cost();
    peakMem = Math.max(peakMem, afterCost.mem);

    const times = presented.slice(startIdx).filter((t) => t >= t0 && t < t1);
    const durs = drawDurations.slice(startIdx, startIdx + times.length).sort((a, b) => a - b);
    const fps = (times.length / (t1 - t0)) * 1000;
    const cpuPct = ((afterCost.cpu - cpu0) / (t1 - t0)) * 100;

    const stopIdx = presented.length;
    const stopAt = performance.now();
    key("a", "a");
    await Bun.sleep(150);
    const lateMs = presented.length > stopIdx ? Math.max(0, presented[presented.length - 1]! - stopAt) : 0;
    key("Backspace", "");
    await Bun.sleep(50);

    squares[String(count)] = {
      fps: round(fps),
      drawP50: round(percentile(durs, 0.5)),
      drawMax: round(durs.at(-1) ?? 0),
      cpuPct: round(cpuPct),
      lateMs: round(lateMs),
    };
  }

  key("a", "a");
  await Bun.sleep(1_300);
  const memoryRestMb = cost().mem;

  const result: FastMetrics = {
    launchMs: round(launchMs),
    typingP50: round(percentile(typing, 0.5)),
    typingP95: round(percentile(typing, 0.95)),
    filteringP50: round(percentile(filtering, 0.5)),
    filteringP95: round(percentile(filtering, 0.95)),
    scrollFps: round(scrollFps),
    scrollLatePct: round(scrollLatePct),
    scrollDrawP50: round(scrollDrawP50),
    scrollCpuPct: round(scrollCpuPct),
    idleCpuPct: round(idleCpuPct),
    memoryIdleMb: round(memoryIdleMb),
    memoryPeakMb: round(peakMem),
    memoryRestMb: round(memoryRestMb),
    squares,
  };

  console.log(JSON.stringify(result));
  await appProc.stop();
  shm?.close();
  rmSync(home, { recursive: true, force: true });
  process.exit(0);
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
}
