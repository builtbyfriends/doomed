import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desktop, type DesktopWindow } from "./desktop";
import { APP_NAME, type TestProject } from "./project";
import { waitFor } from "./wait";

const CONTENT_HEIGHT = 480;

const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

/** Allows for the small rounding errors of converting between display color profiles. */
function sameColor(a: number, b: number): boolean {
  return [16, 8, 0].every((shift) => Math.abs(((a >> shift) & 0xff) - ((b >> shift) & 0xff)) <= 8);
}

export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Someone's computer, with its own copy of everything that the app saves. */
export class Computer {
  private constructor(readonly home: string) {}

  static async create(): Promise<Computer> {
    return new Computer(await mkdtemp(join(tmpdir(), "burger-home-")));
  }

  get environment(): Record<string, string> {
    return { HOME: this.home, XDG_DATA_HOME: this.home, LOCALAPPDATA: this.home, TEST_REPORTS: this.home, BURGER_HIDDEN: process.env.BURGER_HIDDEN! };
  }

  /** Waits for what the app's code wrote with `report`. */
  async waitForReport(name: string): Promise<string> {
    const file = Bun.file(join(this.home, name));
    return waitFor(`the app's code to report "${name}"`, async () => ((await file.exists()) && (await file.text())) || undefined);
  }

  async launch(project: TestProject): Promise<RunningApp> {
    const child = Bun.spawn([project.built(process.platform === "win32" ? `${APP_NAME}.exe` : APP_NAME)], {
      env: { ...process.env, ...this.environment },
      stdio: ["ignore", "ignore", "pipe"],
    });
    try {
      const window = await waitFor("the window to open", async () => {
        if (child.exitCode !== null) throw new Error(`The app exited:\n${await child.stderr.text()}`);
        return desktop.findWindow(child.pid);
      });
      return new RunningApp(child.pid, window, child);
    } catch (error) {
      child.kill("SIGKILL");
      throw error;
    }
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await rm(this.home, { recursive: true, force: true });
  }
}

/** The installed app, watched from outside through the operating system. */
export class RunningApp {
  constructor(
    readonly pid: number,
    readonly window: DesktopWindow,
    private readonly process?: Bun.Subprocess,
  ) {}

  /** Waits for a pixel in the middle of the window, or elsewhere, to have this color. */
  async waitForColor(expected: number, x = 320, y = 240): Promise<void> {
    let seen = "nothing yet";
    try {
      await waitFor("", async () => {
        try {
          const color = (await desktop.capture(this.window, CONTENT_HEIGHT)).colorAt(x, y);
          seen = hex(color);
          return sameColor(color, expected) || undefined;
        } catch (error) {
          // macOS sometimes can't capture a window for a moment, so try again until the time is up.
          seen = `${error}`;
        }
      });
    } catch {
      throw new Error(`Expected ${hex(expected)} at ${x},${y} but saw ${seen}`);
    }
  }

  /** Runs `body` while checking that the same process keeps the same window on screen. */
  async withoutRestart(body: () => Promise<void>): Promise<void> {
    let watching = true;
    const watcher = (async () => {
      while (watching) {
        this.expectSameWindow();
        await Bun.sleep(5);
      }
    })();
    try {
      await Promise.race([body(), watcher]);
    } finally {
      watching = false;
    }
    await watcher;
    this.expectSameWindow();
  }

  private expectSameWindow(): void {
    if (!this.isRunning()) throw new Error("The app exited");
    const current = desktop.findWindow(this.pid, this.window.id);
    if (current?.id !== this.window.id) {
      throw new Error(`The window was ${this.window.id} but is now ${current?.id ?? "gone"}`);
    }
  }

  private isRunning(): boolean {
    if (this.process) return this.process.exitCode === null && this.process.signalCode === null;
    return isRunning(this.pid);
  }

  /** Closes the window as a user would. */
  async close(): Promise<void> {
    desktop.requestClose(this.pid, this.window);
    await waitFor("the app to exit", () => !this.isRunning() || undefined);
  }

  async [Symbol.asyncDispose](): Promise<void> {
    if (!this.isRunning()) return;
    process.kill(this.pid, "SIGKILL");
    await waitFor("the app to exit", () => !this.isRunning() || undefined);
  }
}
