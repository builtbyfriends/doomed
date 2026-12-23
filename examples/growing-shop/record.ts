// Builds version 1 of the shop, opens it once, and pushes the other versions to it while it is in use.
// Usage: bun record.ts <directory>. On macOS the directory gets each different picture of the window. Its window is far
// off screen, as in the tests. `events.json` has when everything happened, and the process and window at each version.
import { cp, mkdir, rm, symlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { startApi } from "./api-server";
import { codeOf, features } from "./versions";

const FRAMEWORK = resolve(import.meta.dir, "../../packages/doomed");
const PICTURE_MS = 33;
/** Long enough to read what is new. */
const READ_MS = 1700;

/** How someone uses each version once it's there. */
const use: string[][][] = [
  [],
  [["press", "Add Mug"], ["press", "Add Lamp"], ["press", "Add Lamp"]],
  [["press", "Less Lamp"], ["press", "Add Pan"]],
  [["type", "Search", "la", "--pace", "150"], ["press", "Add Lamp"], ["type", "Search", "", "--pace", "0"]],
  [["choose", "Category", "kitchen"], ["press", "Add Mug"], ["choose", "Category", "all"]],
  [["press", "Favorite Mug"], ["press", "Favorite Lamp"]],
  [["type", "Coupon", "SAVE10", "--pace", "90"], ["press", "Apply"]],
  [["choose", "Delivery", "express"], ["choose", "Delivery", "standard"]],
  [["press", "Check out"]],
  [["press", "Add Pot"], ["press", "Add Pen"], ["press", "Check out"]],
];

const output = resolve(process.argv[2] ?? "recording");
await rm(output, { recursive: true, force: true });
await mkdir(join(output, "frames"), { recursive: true });

// A copy, so that the versions don't change the code here.
const directory = join(output, "app");
await cp(join(import.meta.dir, "src"), join(directory, "src"), { recursive: true });
for (const file of ["doomed.config.ts", "tsconfig.json"]) await cp(join(import.meta.dir, file), join(directory, file));
await mkdir(join(directory, "node_modules"));
await symlink(FRAMEWORK, join(directory, "node_modules", "doomed"));
const last = await Bun.file(join(import.meta.dir, "src", "shop.tsx")).text();
const write = (version: number) => Bun.write(join(directory, "src", "shop.tsx"), codeOf(version, last));

const home = join(output, "home");
await mkdir(home);
const env = { ...process.env, HOME: home, XDG_DATA_HOME: home, DOOMED_HIDDEN: "1", DOOMED_DRIVE: "1" };
const spawn = (command: string[]) => Bun.spawn(command, { cwd: directory, env, stdout: "pipe", stderr: "pipe" });
const doomed = (...args: string[]) => spawn([process.execPath, join(FRAMEWORK, "cli", "index.ts"), ...args]);
async function run(...args: string[]): Promise<string> {
  const child = doomed(...args);
  const [code, stdout, stderr] = await Promise.all([child.exited, child.stdout.text(), child.stderr.text()]);
  if (code !== 0) throw new Error(`doomed ${args.join(" ")} failed:\n${stdout}${stderr}`);
  return stdout.trim();
}

await write(1);
await run("build");
const api = startApi(4110);
const server = doomed("server", "--port", "4010");
await Bun.sleep(1500);

const events: Record<string, unknown>[] = [];
const app = spawn([join(directory, "dist", "Growing Shop")]);
const start = performance.now();
const note = (event: Record<string, unknown>) => {
  events.push({ at: Math.round(performance.now() - start), ...event });
  console.log(JSON.stringify(events.at(-1)));
};

/** Until the open app shows this version. */
async function shows(version: number): Promise<void> {
  const end = performance.now() + 20_000;
  while (performance.now() < end) {
    const screen = await run("drive", "screen").catch(() => "");
    if (new RegExp(`v${version}\\b`).test(screen)) return;
    await Bun.sleep(50);
  }
  throw new Error(`Version ${version} didn't show up`);
}

const picture = process.platform === "darwin" ? await macPicture() : undefined;
async function macPicture() {
  const { findWindow, pixelsOf, BEST_RESOLUTION } = await import("../../packages/doomed/test/desktop/macos");
  return () => {
    const window = findWindow(app.pid);
    return window && { window: window.id, ...pixelsOf(window, BEST_RESOLUTION) };
  };
}
let windowId: number | undefined;
let recording = true;
const writes: Promise<unknown>[] = [];
async function record(): Promise<void> {
  let before = 0n;
  while (recording) {
    const next = performance.now() + PICTURE_MS;
    const now = picture?.();
    if (now) {
      windowId = now.window;
      const hash = Bun.hash.wyhash(now.pixels) as bigint;
      if (hash !== before) {
        before = hash;
        const file = `frames/${String(events.length).padStart(5, "0")}.rgba.zst`;
        events.push({ at: Math.round(performance.now() - start), picture: file, width: now.width, height: now.height });
        writes.push(Bun.zstdCompress(now.pixels, { level: 1 }).then((data) => Bun.write(join(output, file), data)));
      }
    }
    await Bun.sleep(Math.max(1, next - performance.now()));
  }
}
const recorded = record();

try {
  await shows(1);
  // The first picture tells which window it is.
  for (let i = 0; picture && windowId === undefined && i < 200; i++) await Bun.sleep(25);
  for (let version = 1; version <= features.length; version++) {
    note({ version, feature: features[version - 1], process: app.pid, running: app.exitCode === null, window: windowId });
    // The next version compiles while this one is in use.
    const published =
      version < features.length &&
      write(version + 1).then(async () => {
        note({ publishing: version + 1 });
        return doomed("publish");
      });
    await Bun.sleep(READ_MS);
    for (const command of use[version - 1]!) {
      note({ use: command.join(" ") });
      await run("drive", ...command);
      await Bun.sleep(350);
    }
    if (!published) break;
    const child = await published;
    const [code, stdout, stderr] = await Promise.all([child.exited, child.stdout.text(), child.stderr.text()]);
    if (code !== 0) throw new Error(stdout + stderr);
    note({ published: version + 1, output: stdout.trim().split("\n").at(-1) });
    await shows(version + 1);
  }
  await Bun.sleep(3000);
  note({ end: true, process: app.pid, running: app.exitCode === null, window: windowId });
  console.log(await run("drive", "screen"));
} finally {
  recording = false;
  await recorded;
  await Promise.all(writes);
  await Bun.write(join(output, "events.json"), JSON.stringify(events, null, 1));
  app.kill();
  server.kill();
  api.stop(true);
}
