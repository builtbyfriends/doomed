// Trial: can the window process sleep in AppKit, and wake for Bun's own messages too?
// Run: DOOMED_HIDDEN=1 bun scratch/wait-trial.ts [poll|wait]
import { dlopen, JSCallback, type Pointer } from "bun:ffi";
import { getClass, loadFramework, message, nsString, selector, withAutoreleasePool } from "../packages/doomed/src/window/objc";

if (process.env.TRIAL_CHILD) {
  // CGEventPostToPid gives the parent a real event from another process. Mouse moves to a hidden app show nothing.
  const { symbols: cg } = dlopen("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices", {
    CGEventCreateKeyboardEvent: { args: ["ptr", "u16", "bool"], returns: "ptr" },
    CGEventPostToPid: { args: ["i32", "ptr"], returns: "void" },
  });
  for (let i = 0; i < 40; i++) {
    await Bun.sleep(300 + Math.random() * 400);
    if (i % 2) process.send!({ sent: Date.now() + (performance.now() % 1) * 0, at: performance.timeOrigin + performance.now() });
    else {
      process.send!({ keyAt: performance.timeOrigin + performance.now() + 50 });
      await Bun.sleep(50);
      cg.CGEventPostToPid(process.ppid, cg.CGEventCreateKeyboardEvent(null, 0, i % 4 === 0));
    }
  }
  process.exit();
}

const mode = process.argv[2] ?? "wait";
loadFramework("AppKit", "NSBeep");
const CAP_S = 0.5;
const { symbols: cf } = dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", {
  CFFileDescriptorCreate: { args: ["ptr", "i32", "bool", "function", "ptr"], returns: "ptr" },
  CFFileDescriptorEnableCallBacks: { args: ["ptr", "u64"], returns: "void" },
  CFFileDescriptorCreateRunLoopSource: { args: ["ptr", "ptr", "i64"], returns: "ptr" },
  CFRunLoopGetMain: { args: [], returns: "ptr" },
  CFRunLoopAddSource: { args: ["ptr", "ptr", "ptr"], returns: "void" },
});
const { symbols: sys } = dlopen("/usr/lib/libSystem.B.dylib", {
  proc_pidinfo: { args: ["i32", "i32", "u64", "ptr", "i32"], returns: "i32" },
  poll: { args: ["ptr", "u32", "i32"], returns: "i32" },
});

function kqueues(): number[] {
  const buffer = new Int32Array(2 * 4096);
  const bytes = sys.proc_pidinfo(process.pid, 1, 0n, buffer, buffer.byteLength);
  const found: number[] = [];
  for (let i = 0; i < bytes / 8; i++) if (buffer[2 * i + 1] === 5) found.push(buffer[2 * i]!);
  return found;
}
const readable = (fd: number) => {
  const entry = new Int32Array([fd, 1]); // struct pollfd { int fd; short events; short revents }
  return sys.poll(entry, 1, 0) === 1 && (entry[1]! >> 16) !== 0;
};

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const setInteger = message({ args: ["ptr", "ptr", "i64"], returns: "void" });
const sendObject = message({ args: ["ptr", "ptr", "ptr"], returns: "void" });
const nextEvent = message({ args: ["ptr", "ptr", "u64", "ptr", "ptr", "bool"], returns: "ptr" });
const dateIn = message({ args: ["ptr", "ptr", "f64"], returns: "ptr" });
const getInteger = message({ args: ["ptr", "ptr"], returns: "i64" });
const other = message({ args: ["ptr", "ptr", "u64", "f64", "f64", "u64", "f64", "i64", "ptr", "i16", "i64", "i64"], returns: "ptr" });
const post = message({ args: ["ptr", "ptr", "ptr", "bool"], returns: "void" });

const app = get(getClass("NSApplication"), selector("sharedApplication"))!;
setInteger(app, selector("setActivationPolicy:"), 2);
get(app, selector("finishLaunching"));

// Which kqueue is the main loop's? Something that is ready before we go back to the loop makes it readable.
const before = kqueues();
const [one] = [Bun.spawn(["true"])];
Bun.sleepSync(200);
const candidates = before.map((fd) => ({ fd, readable: readable(fd) }));
await one!.exited;
await Bun.sleep(50);
console.log("kqueues", JSON.stringify(candidates), "readable when nothing is pending", JSON.stringify(kqueues().map((fd) => ({ fd, readable: readable(fd) }))));
const main = candidates.find((c) => c.readable)?.fd ?? before[0]!;

let wakes = 0;
let descriptor: Pointer | null = null;
if (mode === "wait") {
  const woken = new JSCallback(() => {
    wakes++;
    post(app, selector("postEvent:atStart:"), other(getClass("NSEvent"),
      selector("otherEventWithType:location:modifierFlags:timestamp:windowNumber:context:subtype:data1:data2:"), 15, 0, 0, 0, 0, 0, null, 0, 0, 0), false);
  }, { args: ["ptr", "u64", "ptr"], returns: "void" });
  descriptor = cf.CFFileDescriptorCreate(null, main, false, woken.ptr, null);
  const source = cf.CFFileDescriptorCreateRunLoopSource(null, descriptor, 0);
  withAutoreleasePool(() => cf.CFRunLoopAddSource(cf.CFRunLoopGetMain(), source, nsString("kCFRunLoopDefaultMode")));
}

const now = () => performance.timeOrigin + performance.now();
const messages: number[] = [];
const keys: number[] = [];
let keyAt = 0;
let done = false;
Bun.spawn([process.execPath, import.meta.path], {
  env: { ...process.env, TRIAL_CHILD: "1" },
  stdio: ["ignore", "inherit", "inherit"],
  ipc: (m: any) => (m.keyAt ? (keyAt = m.keyAt) : messages.push(now() - m.at)),
  onExit: () => void (done = true),
});
const timers: number[] = [];
const timer = setInterval(() => timers.push(now()), 1000);
let turns = 0;
const cpu = process.cpuUsage();
const began = now();
while (!done) {
  turns++;
  withAutoreleasePool(() => {
    if (descriptor) cf.CFFileDescriptorEnableCallBacks(descriptor, 1);
    let until = descriptor ? dateIn(getClass("NSDate"), selector("dateWithTimeIntervalSinceNow:"), CAP_S) : null;
    let event;
    while ((event = nextEvent(app, selector("nextEventMatchingMask:untilDate:inMode:dequeue:"), 0xffff_ffff_ffff_ffffn, until, nsString("kCFRunLoopDefaultMode"), true))) {
      until = null;
      const type = Number(getInteger(event, selector("type")));
      if ((type === 10 || type === 11) && keyAt) keys.push(now() - keyAt), (keyAt = 0);
      if (type !== 15 && type !== 10 && type !== 11) sendObject(app, selector("sendEvent:"), event);
    }
  });
  await Bun.sleep(descriptor ? 0 : 1000 / 60);
}
clearInterval(timer);
const used = process.cpuUsage(cpu);
const seconds = (now() - began) / 1000;
const stats = (list: number[]) => {
  const sorted = [...list].sort((a, b) => a - b);
  return { count: sorted.length, median: sorted[sorted.length >> 1]?.toFixed(2), slowest: sorted.at(-1)?.toFixed(2) };
};
console.log(JSON.stringify({ mode, seconds: seconds.toFixed(1), turnsPerSecond: (turns / seconds).toFixed(1), wakes, cpuPercent: ((used.user + used.system) / 10_000 / seconds).toFixed(3),
  messageMs: stats(messages), keyMs: stats(keys), timerGaps: timers.slice(1).map((t, i) => Math.round(t - timers[i]!)) }));
process.exit();
