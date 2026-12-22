// Compiled twice, as A and B. A replaces itself with B through execv. B says who macOS thinks it is.
import { dlopen } from "bun:ffi";
import { appendFileSync } from "node:fs";
const log = (text: string) => appendFileSync("/tmp/doomed-handover/log.txt", `${text}\n`);
declare const NAME: string;
const started = performance.timeOrigin;
log(`${NAME} pid ${process.pid} at ${(started + performance.now()).toFixed(0)} exec ${process.execPath}`);
if (NAME === "A") {
  const { symbols } = dlopen("/usr/lib/libSystem.B.dylib", { execv: { args: ["ptr", "ptr"], returns: "i32" } });
  const { ptr } = await import("bun:ffi");
  const path = Buffer.from(process.env.HANDOVER_TARGET ?? "/tmp/doomed-handover/data/2/Handover.app/Contents/MacOS/Handover\0");
  const argv = new BigUint64Array([BigInt(ptr(path)), 0n]);
  log(`execv returned ${symbols.execv(path, argv)}`);
  process.exit(1);
}
const { openWindow } = await import("../../packages/doomed/src/window/macos");
const window = openWindow({ title: "Handover", width: 300, height: 200, background: 0xf7f7f5 }, () => {});
log(`B window open at ${(performance.timeOrigin + performance.now()).toFixed(0)}`);
setTimeout(() => process.exit(), 15_000);
await window.run();
export {};
