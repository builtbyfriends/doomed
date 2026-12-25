import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desktop, type DesktopWindow } from "./desktop";
import type { InputEvent } from "../src";
import type { Recording } from "@doomed/ui/inspect/recording";
import { endProcessesIn, endProcessesWithTests } from "./leftovers";
import type { TestProject } from "./project";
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
    const home = await mkdtemp(join(tmpdir(), "doomed-home-"));
    endProcessesWithTests(home);
    return new Computer(home);
  }

  get environment(): Record<string, string> {
    return {
      HOME: this.home,
      XDG_DATA_HOME: this.home,
      LOCALAPPDATA: this.home,
      TEST_REPORTS: this.home,
      DOOMED_TEST_INPUT: "1",
      DOOMED_KEYCHAIN_MODE: "file",
    };
  }

  /** Waits for what the app's code wrote with `report`. */
  async waitForReport(name: string): Promise<string> {
    const file = Bun.file(join(this.home, name));
    return waitFor(`the app's code to report "${name}"`, async () => ((await file.exists()) && (await file.text())) || undefined);
  }

  /** What the app that runs now wrote down. */
  async recording(app: string): Promise<Recording> {
    const directory = process.platform === "darwin" ? join(this.home, "Library", "Application Support") : this.home;
    const file = Bun.file(join(directory, app, "recording.jsonl"));
    // The app can be in the middle of a line, or between two recordings.
    const text = await waitFor("a complete recording", async () => {
      const text = await file.text().catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
      return text?.endsWith("\n") ? text : undefined;
    });
    const [first, ...entries] = text.trimEnd().split("\n").map((line) => JSON.parse(line));
    return { from: first.from, entries };
  }

  async launch(project: TestProject, environment: Record<string, string> = {}): Promise<RunningApp> {
    const child = Bun.spawn([project.executable], {
      env: { ...process.env, ...this.environment, ...environment },
      stdio: ["pipe", "ignore", "pipe"],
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
    await endProcessesIn(this.home);
    await rm(this.home, { recursive: true, force: true });
  }
}

/** The installed app, watched from outside through the operating system. */
export class RunningApp {
  constructor(
    readonly pid: number,
    private window: DesktopWindow,
    private readonly process?: Bun.Subprocess<"pipe", "ignore", "pipe">,
  ) {}

  /** Puts clicks and keys in the window's own queue, so that the tests don't move the real mouse or need the Accessibility permission. */
  async post(...events: InputEvent[]): Promise<void> {
    for (const event of events) this.process!.stdin.write(`${JSON.stringify(event)}\n`);
    await this.process!.stdin.flush();
  }

  async click(x: number, y: number): Promise<void> {
    await this.post({ type: "down", x, y, clicks: 1, shift: false }, { type: "up", x, y });
  }

  async type(text: string): Promise<void> {
    await this.post(...[...text].map((key): InputEvent => ({ type: "key", key, text: key, shift: false, option: false, command: false })));
  }

  /** Waits for a pixel in the middle of the window, or elsewhere, to have this color. */
  async waitForColor(expected: number, x = 320, y = 240): Promise<void> {
    const start = performance.now();
    const seen: string[] = [];
    let last = "";
    const see = (what: string) => {
      if (what !== last) seen.push(`${(last = what)} after ${Math.round(performance.now() - start)} ms`);
    };
    try {
      await waitFor("", async () => {
        try {
          // A version that fails when it opens is replaced by one with another window.
          this.window = desktop.findWindow(this.pid) ?? this.window;
          const color = (await desktop.capture(this.window, CONTENT_HEIGHT)).colorAt(x, y);
          see(hex(color));
          return sameColor(color, expected) || undefined;
        } catch (error) {
          // macOS sometimes can't capture a window for a moment, so try again until the time is up.
          see(`${error}`);
        }
      });
    } catch {
      throw new Error(`Expected ${hex(expected)} at ${x},${y} but saw ${seen.join(", ") || "nothing"}`);
    }
  }

  /** Runs `body` while checking that the same process keeps the same window on screen. */
  async withoutRestart(body: () => Promise<void>): Promise<void> {
    let watching = true;
    const { id } = this.window;
    const watcher = (async () => {
      while (watching) {
        this.expectSameWindow(id);
        await Bun.sleep(5);
      }
    })();
    try {
      await Promise.race([body(), watcher]);
    } finally {
      watching = false;
    }
    await watcher;
    this.expectSameWindow(id);
  }

  private expectSameWindow(id: DesktopWindow["id"]): void {
    if (!this.isRunning()) throw new Error("The app exited");
    const current = desktop.findWindow(this.pid, id);
    if (current?.id !== id) {
      throw new Error(`The window was ${id} but is now ${current?.id ?? "gone"}`);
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
