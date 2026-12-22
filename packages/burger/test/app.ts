import { generateKeyPairSync, type KeyObject } from "node:crypto";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProject } from "../cli/project";
import { publishCode } from "../cli/publish";
import { startUpdateServer } from "../src/server";
import { desktop, type DesktopWindow } from "./desktop";

const SAMPLE = join(import.meta.dir, "..", "..", "..", "examples", "square");
const CLI = join(import.meta.dir, "..", "cli", "index.ts");
const CONTENT_HEIGHT = 480;
const TIMEOUT_MS = 5_000;

/** How long an update has to run before the app keeps it for the next launch, with some room. */
export const TRIAL_MS = 6_000;

const { privateKey, publicKey } = generateKeyPairSync("ed25519");

// The address is part of the build, so every test uses the same one.
const probe = Bun.serve({ port: 0, hostname: "localhost", fetch: () => new Response() });
const port = probe.port!;
await probe.stop(true);

// A copy of the sample app that has its own key and looks for updates on the test server.
const directory = await mkdtemp(join(tmpdir(), "burger-project-"));
process.on("exit", () => rmSync(directory, { recursive: true, force: true }));
await Bun.write(
  join(directory, "burger.config.ts"),
  `import sample from ${JSON.stringify(join(SAMPLE, "burger.config.ts"))};
export default { ...sample, updates: { server: "http://localhost:${port}" } };`,
);
await Bun.write(join(directory, "src", "app.ts"), Bun.file(join(SAMPLE, "src", "app.ts")));
await Bun.write(join(directory, "keys", "update-private.pem"), privateKey.export({ type: "pkcs8", format: "pem" }));

// What "bun install" does for an app that depends on the framework.
await mkdir(join(directory, "node_modules"));
await symlink(join(import.meta.dir, ".."), join(directory, "node_modules", "burger"), "junction");

const project = await loadProject(directory);
export const appName = project.config.name;
export const built = (file: string) => join(directory, "dist", file);

/** Builds the project with the command that a developer would use. */
export async function burger(command: "build" | "dmg"): Promise<void> {
  const build = Bun.spawn([process.execPath, CLI, command], { cwd: directory, stdout: "pipe", stderr: "pipe" });
  const [exitCode, stdout, stderr] = await Promise.all([build.exited, build.stdout.text(), build.stderr.text()]);
  if (exitCode !== 0) throw new Error(`burger ${command} failed:\n${stdout}${stderr}`);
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
    this.server = await startUpdateServer({ app: project.config.id, publicKey: key, file: join(this.directory, "release.json"), port });
  }

  /** Publishes a new version of the app, given as JavaScript. */
  async publish(code: string, key: KeyObject = privateKey): Promise<void> {
    await publishCode(project, code, key);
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
    const child = Bun.spawn([built(process.platform === "win32" ? `${appName}.exe` : appName)], {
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
    let seen = "nothing yet";
    try {
      await waitFor("", async () => {
        try {
          const color = await this.colorAt(x, y);
          seen = hex(color);
          return sameColor(color, expected) || undefined;
        } catch (error) {
          // macOS sometimes can't capture a window for a moment, so try again until the time is up.
          seen = `${error}`;
        }
      });
    } catch (error) {
      throw new Error(`Expected ${hex(expected)} at ${x},${y} but saw ${seen}`, { cause: error });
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
