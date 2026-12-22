import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishUpdate } from "../scripts/publish-update";
import { desktop, type DesktopWindow } from "./desktop";

const ROOT = join(import.meta.dir, "..");
const CONTENT_HEIGHT = 480;
const TIMEOUT_MS = 5_000;

export const executable = join(ROOT, "dist", process.platform === "win32" ? "square.exe" : "square");

/** Builds the app exactly as it ships. */
export async function buildApp(): Promise<void> {
  const build = Bun.spawn([process.execPath, "run", "build"], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  const [exitCode, stdout, stderr] = await Promise.all([build.exited, build.stdout.text(), build.stderr.text()]);
  if (exitCode !== 0) throw new Error(`The build failed:\n${stdout}${stderr}`);
}

async function waitFor<T>(what: string, check: () => T | undefined | Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    const result = await check();
    if (result !== undefined) return result;
    await Bun.sleep(10);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

/** Allows for the small rounding errors of converting between display color profiles. */
function sameColor(a: number, b: number): boolean {
  return [16, 8, 0].every((shift) => Math.abs(((a >> shift) & 0xff) - ((b >> shift) & 0xff)) <= 8);
}

/** The compiled app, running as its own process and watched from outside it. */
export class RunningApp {
  private constructor(
    private readonly process: Bun.Subprocess<"ignore", "ignore", "pipe">,
    private readonly directory: string,
    readonly window: DesktopWindow,
  ) {}

  static async launch({ update }: { update?: string } = {}): Promise<RunningApp> {
    const directory = await mkdtemp(join(tmpdir(), "square-"));
    if (update) await publish(directory, update);
    const child = Bun.spawn([executable, "--updates", join(directory, "update.js")], {
      stdin: "ignore",
      stdout: "ignore",
      stderr: "pipe",
    });
    try {
      const window = await waitFor("the window to open", async () => {
        if (child.exitCode !== null) {
          throw new Error(`The app exited with code ${child.exitCode}:\n${await child.stderr.text()}`);
        }
        return desktop.findWindow(child.pid);
      });
      return new RunningApp(child, directory, window);
    } catch (error) {
      child.kill();
      throw error;
    }
  }

  /** Publishes a new version of the app, given as the source of its `src/app.ts`. */
  update(source: string): Promise<void> {
    return publish(this.directory, source);
  }

  /** Puts a file where updates arrive, without building it. */
  async updateWithRawFile(contents: string): Promise<void> {
    await Bun.write(join(this.directory, "update.js"), contents);
  }

  async colorAt(x: number, y: number): Promise<number> {
    return (await desktop.capture(this.window, CONTENT_HEIGHT)).colorAt(x, y);
  }

  async waitForColor(x: number, y: number, expected: number): Promise<void> {
    let seen = 0;
    try {
      await waitFor("", async () => {
        seen = await this.colorAt(x, y);
        return sameColor(seen, expected) || undefined;
      });
    } catch (error) {
      throw new Error(`Expected ${hex(expected)} at ${x},${y} but saw ${hex(seen)}`, { cause: error });
    }
  }

  /** Runs `body` while checking that the same process keeps the same window on screen. */
  async withoutRestart(body: () => Promise<void>): Promise<void> {
    let watching = true;
    let checks = 0;
    const watcher = (async () => {
      while (watching) {
        this.expectSameWindow();
        checks++;
        await Bun.sleep(5);
      }
    })();
    try {
      await Promise.race([body(), watcher]);
    } finally {
      watching = false;
      await watcher;
    }
    this.expectSameWindow();
    if (checks === 0) throw new Error("The window was never checked");
  }

  private expectSameWindow(): void {
    if (this.process.exitCode !== null) throw new Error(`The app exited with code ${this.process.exitCode}`);
    const current = desktop.findWindow(this.process.pid);
    if (current?.id !== this.window.id) {
      throw new Error(`The window was ${this.window.id} but is now ${current?.id ?? "gone"}`);
    }
  }

  /** Closes the window as a user would, and returns the exit code. */
  async close(): Promise<number> {
    desktop.requestClose(this.process.pid, this.window);
    return waitFor("the app to exit", () => this.process.exitCode ?? undefined);
  }

  async [Symbol.asyncDispose](): Promise<void> {
    this.process.kill();
    await this.process.exited;
    await rm(this.directory, { recursive: true, force: true });
  }
}

async function publish(directory: string, source: string): Promise<void> {
  const entry = join(directory, "app.ts");
  await Bun.write(entry, source);
  await publishUpdate(entry, join(directory, "update.js"));
}
