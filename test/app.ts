import { generateKeyPairSync, type KeyObject } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import config from "../burger.config";
import { publishUpdate, sendRelease } from "../scripts/publish-update";
import { startUpdateServer } from "../server";
import { desktop, type DesktopWindow } from "./desktop";

const ROOT = join(import.meta.dir, "..");
const CONTENT_HEIGHT = 480;
const TIMEOUT_MS = 5_000;

/** How long an update has to run before the app keeps it for the next launch, with some room. */
export const TRIAL_MS = 6_000;

const executable = join(ROOT, "dist", process.platform === "win32" ? "square.exe" : "square");

// The address is part of the build, so every test uses the same one.
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const probe = Bun.serve({ port: 0, hostname: "localhost", fetch: () => new Response() });
const port = probe.port!;
await probe.stop(true);
const serverUrl = `http://localhost:${port}`;

/** Runs a build script the way a release does, but for the test server and with a key of its own. */
export async function buildApp(script = "build"): Promise<void> {
  const keys = await mkdtemp(join(tmpdir(), "square-keys-"));
  try {
    await Bun.write(join(keys, "update-private.pem"), privateKey.export({ type: "pkcs8", format: "pem" }));
    const build = Bun.spawn([process.execPath, "run", script], {
      cwd: ROOT,
      env: { ...process.env, BURGER_KEYS: keys, BURGER_UPDATE_SERVER: serverUrl },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [exitCode, stdout, stderr] = await Promise.all([build.exited, build.stdout.text(), build.stderr.text()]);
    if (exitCode !== 0) throw new Error(`The build failed:\n${stdout}${stderr}`);
  } finally {
    await rm(keys, { recursive: true, force: true });
  }
}

/** An update server, with a folder for its files and for what the app saves. */
export class TestServer {
  private constructor(
    readonly directory: string,
    private server: Awaited<ReturnType<typeof startUpdateServer>> | undefined,
  ) {}

  static async start(): Promise<TestServer> {
    const directory = await mkdtemp(join(tmpdir(), "square-"));
    const server = new TestServer(directory, undefined);
    await server.restart();
    return server;
  }

  async stop(): Promise<void> {
    await this.server?.stop();
    this.server = undefined;
  }

  async restart(key: KeyObject = publicKey): Promise<void> {
    await this.stop();
    this.server = await startUpdateServer({ app: config.id, publicKey: key, file: join(this.directory, "release.json"), port });
  }

  /** Publishes a new version of the app, given as the source of its `src/app.ts`. */
  async publish(source: string, key: KeyObject = privateKey): Promise<void> {
    const entry = join(this.directory, "app.ts");
    await Bun.write(entry, source);
    await publishUpdate(entry, serverUrl, key);
  }

  /** Publishes code as it is, without building it. */
  async publishCode(code: string): Promise<void> {
    await sendRelease(code, serverUrl, privateKey);
  }

  /** Where the app keeps its files, instead of in the home folder of whoever runs the tests. */
  get appEnvironment(): Record<string, string> {
    return { HOME: this.directory, XDG_DATA_HOME: this.directory, LOCALAPPDATA: this.directory };
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.stop();
    await rm(this.directory, { recursive: true, force: true });
  }
}

export async function waitFor<T>(what: string, check: () => T | undefined | Promise<T | undefined>): Promise<T> {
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
  constructor(
    readonly pid: number,
    readonly window: DesktopWindow,
    private readonly process?: Bun.Subprocess<"ignore", "ignore", "pipe">,
  ) {}

  static async launch(server: TestServer): Promise<RunningApp> {
    const child = Bun.spawn([executable], {
      env: { ...process.env, ...server.appEnvironment },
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
      return new RunningApp(child.pid, window, child);
    } catch (error) {
      child.kill();
      throw error;
    }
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
    if (!this.isRunning()) throw new Error("The app exited");
    const current = desktop.findWindow(this.pid);
    if (current?.id !== this.window.id) {
      throw new Error(`The window was ${this.window.id} but is now ${current?.id ?? "gone"}`);
    }
  }

  isRunning(): boolean {
    if (this.process) return this.process.exitCode === null && this.process.signalCode === null;
    try {
      process.kill(this.pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  /** Closes the window as a user would. */
  async close(): Promise<void> {
    desktop.requestClose(this.pid, this.window);
    await this.waitForExit();
  }

  /** Returns the exit code, if this process started the app itself. */
  async waitForExit(): Promise<number | undefined> {
    await waitFor("the app to exit", () => !this.isRunning() || undefined);
    return this.process?.exitCode ?? undefined;
  }

  async [Symbol.asyncDispose](): Promise<void> {
    if (!this.isRunning()) return;
    process.kill(this.pid, "SIGKILL");
    await this.waitForExit();
  }
}
