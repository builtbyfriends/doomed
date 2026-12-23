// Lets the window's process sleep until something happens. macOS waits for clicks and keys, and Bun waits for messages,
// files and the network in a queue of its own. This makes macOS watch that queue too.
import { stat } from "node:fs/promises";
import { dlopen, JSCallback } from "bun:ffi";
import { getClass, message, nsString, selector, type ObjectPointer, withAutoreleasePool } from "./objc";

const { symbols: loop } = dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", {
  CFFileDescriptorCreate: { args: ["ptr", "i32", "bool", "function", "ptr"], returns: "ptr" },
  CFFileDescriptorEnableCallBacks: { args: ["ptr", "u64"], returns: "void" },
  CFFileDescriptorCreateRunLoopSource: { args: ["ptr", "ptr", "i64"], returns: "ptr" },
  CFRunLoopGetMain: { args: [], returns: "ptr" },
  CFRunLoopAddSource: { args: ["ptr", "ptr", "ptr"], returns: "void" },
});
const { symbols: system } = dlopen("/usr/lib/libSystem.B.dylib", {
  proc_pidinfo: { args: ["i32", "i32", "u64", "ptr", "i32"], returns: "i32" },
  poll: { args: ["ptr", "u32", "i32"], returns: "i32" },
});

const dateIn = message({ args: ["ptr", "ptr", "f64"], returns: "ptr" });
const nextEvent = message({ args: ["ptr", "ptr", "u64", "ptr", "ptr", "bool"], returns: "ptr" });
const otherEvent = message({ args: ["ptr", "ptr", "u64", "f64", "f64", "u64", "f64", "i64", "ptr", "i16", "i64", "i64"], returns: "ptr" });
const postEvent = message({ args: ["ptr", "ptr", "ptr", "bool"], returns: "void" });

// Values from the macOS headers.
const PROC_PIDLISTFDS = 1;
const PROX_FDTYPE_KQUEUE = 5;
const POLLIN = 1;
const READABLE = 1n;
const EVENT_MASK_ANY = 0xffff_ffff_ffff_ffffn;

/** The type of the event that ends a sleep. It means nothing else. */
export const WOKEN = 15;
const MAX_FILES = 4_096;
const FIND_MS = 20;

/** Sleeps until there is an event, Bun has something to do, or the time is up. Timers don't end it. */
export type Sleep = (ms: number) => void;

/** Returns nothing if Bun's queue can't be told apart, for example because something else happens right now. */
export async function findSleep(app: ObjectPointer, mode: string): Promise<Sleep | undefined> {
  const queue = await findQueue();
  if (queue === undefined) return undefined;
  const woken = new JSCallback(
    () => {
      const create = selector("otherEventWithType:location:modifierFlags:timestamp:windowNumber:context:subtype:data1:data2:");
      postEvent(app, selector("postEvent:atStart:"), otherEvent(getClass("NSEvent"), create, WOKEN, 0, 0, 0, 0, 0, null, 0, 0, 0), false);
    },
    { args: ["ptr", "u64", "ptr"], returns: "void" },
  );
  const watched = loop.CFFileDescriptorCreate(null, queue, false, woken.ptr, null);
  const source = loop.CFFileDescriptorCreateRunLoopSource(null, watched, 0);
  withAutoreleasePool(() => loop.CFRunLoopAddSource(loop.CFRunLoopGetMain(), source, nsString(mode)));
  return (ms) =>
    withAutoreleasePool(() => {
      // Each time, because macOS stops watching after it told about something.
      loop.CFFileDescriptorEnableCallBacks(watched, READABLE);
      const end = dateIn(getClass("NSDate"), selector("dateWithTimeIntervalSinceNow:"), ms / 1000);
      // The event stays where it is, for whoever handles events.
      nextEvent(app, selector("nextEventMatchingMask:untilDate:inMode:dequeue:"), EVENT_MASK_ANY, end, nsString(mode), false);
    });
}

/** Worker threads have queues too. Only this thread's has something in it after a file operation that it asked for. */
async function findQueue(): Promise<number | undefined> {
  const empty = queues().filter((queue) => !hasSomething(queue));
  const operation = stat("/");
  const end = performance.now() + FIND_MS;
  let found: number[] = [];
  while (found.length === 0 && performance.now() < end) found = empty.filter(hasSomething);
  await operation;
  return found.length === 1 ? found[0] : undefined;
}

function queues(): number[] {
  const files = new Int32Array(2 * MAX_FILES);
  const bytes = system.proc_pidinfo(process.pid, PROC_PIDLISTFDS, 0n, files, files.byteLength);
  const found: number[] = [];
  for (let index = 0; index < bytes / 4; index += 2) if (files[index + 1] === PROX_FDTYPE_KQUEUE) found.push(files[index]!);
  return found;
}

function hasSomething(queue: number): boolean {
  const asked = new Int32Array([queue, POLLIN]);
  return system.poll(asked, 1, 0) === 1;
}
