// Deterministic app tests (including offline, optimistic rollback, live cursors, and multi-client convergence).
// `doomed test` runs them in milliseconds with zero sockets or real clocks.
import type { CursorPoint } from "./sync/protocol";
import type { SyncServer } from "./sync/server";
import type { Outcome, Snapshot } from "./ui/engine";
import type { App, Element } from "./ui/feature";
import { toText } from "./ui/screen";
import { Simulation } from "./ui/simulation";

/** Every step is done when it returns. A check that fails also fails the test. */
export class AppTest {
  /** Every pushed mutation name so far. */
  readonly pushed: string[] = [];
  pullCount = 0;
  private readonly sharedServer: SyncServer | undefined;
  private simulation: Simulation;
  private readonly siblings: AppTest[] = [];

  constructor(
    private readonly app: App<any>,
    createServerOrShared?: (() => SyncServer | undefined) | SyncServer,
    options: { online?: boolean; paused?: boolean; initialPresence?: Record<string, any> } = {},
  ) {
    this.sharedServer = typeof createServerOrShared === "function" ? createServerOrShared() : createServerOrShared;
    this.simulation = this.start(undefined, options);
    this.simulation.settle();
  }

  private start(
    from?: Snapshot,
    options: { online?: boolean; paused?: boolean; initialPresence?: Record<string, any> } = {},
  ): Simulation {
    let seed = 0;
    const simulation = new Simulation(
      this.app,
      this.sharedServer,
      {
        seed: () => ++seed,
        onOutcome: (outcome) => this.verify(outcome),
        onPush: (names) => this.pushed.push(...names),
        onPull: () => {
          this.pullCount++;
        },
      },
      from,
      options,
    );
    return simulation;
  }

  private verify({ failedChecks, error }: Outcome): void {
    if (failedChecks[0]) throw new Error(`Check failed: ${failedChecks[0]}`);
    if (error) throw new Error(error);
  }

  /** Effective (optimistic) synced collections, sync status, and live presence view. */
  get db(): Record<string, any> {
    return this.simulation.engine.db();
  }

  /** Direct access to the underlying sync server (if this app uses sync). */
  get syncServer(): SyncServer | undefined {
    return this.simulation.server;
  }

  /** Plain snapshot of what the server currently holds. Assign to simulate another device changing server data. */
  get server(): Record<string, Record<string, any>[]> {
    return this.simulation.server?.data ?? {};
  }

  set server(next: Record<string, Record<string, any>[]>) {
    if (!this.simulation.server) throw new Error("This app has no sync server");
    this.simulation.server.data = next;
  }

  /** Spawns another simulated client connected to the exact same sync server (for concurrency & live cursor tests!). */
  client(initialPresence?: Record<string, any>): AppTest {
    const srv = this.simulation.server;
    const peer = new AppTest(this.app, srv, { initialPresence });
    this.siblings.push(peer);
    return peer;
  }

  /** Opens the app fresh as on another computer, where nothing is saved locally. The server stays. */
  open(): void {
    const { now, online, paused } = this.simulation;
    this.simulation.disconnect();
    this.simulation = this.start(undefined, { online, paused });
    this.simulation.now = now;
    this.simulation.settle();
  }

  /**
   * Quits the app and opens it again with its durable persisted state (`confirmed`, `outbox`, `rejections`, and UI `state`).
   * Preserves `online` / `paused` so offline relaunches work identically to real SQLite/IndexedDB durability!
   */
  relaunch(): void {
    const { now, online, paused, transientError } = this.simulation;
    const saved: Snapshot = {
      state: this.simulation.engine.savedState(),
      ...(this.simulation.engine.syncStore && { sync: this.simulation.engine.syncStore.snapshot() }),
    };
    this.simulation.disconnect();
    this.simulation = this.start(saved, { online, paused });
    this.simulation.now = now;
    this.simulation.transientError = transientError;
    this.simulation.settle();
  }

  // ---- Network, sync & presence controls ----

  offline(): void {
    this.simulation.setOffline();
  }
  online(): void {
    this.simulation.setOnline();
  }
  disconnect(): void {
    this.simulation.disconnect();
  }
  pauseSync(): void {
    this.simulation.paused = true;
  }
  resumeSync(): void {
    this.simulation.paused = false;
    this.simulation.settle();
  }
  push(): void {
    this.simulation.push();
  }
  pull(): void {
    this.simulation.pull();
  }
  flushSync(): void {
    const wasPaused = this.simulation.paused;
    this.simulation.paused = false;
    this.simulation.settle();
    this.simulation.paused = wasPaused;
  }
  rejectNext(mutatorName: string, code = "rejected", error = "Rejected by server"): void {
    this.simulation.nextRejections.set(mutatorName, { code, error });
  }
  failSync(error = "No connection"): void {
    this.simulation.transientError = error;
  }
  clearSyncFailure(): void {
    this.simulation.transientError = null;
    this.simulation.settle();
  }
  movePointer(x: number, y: number, extra?: Partial<Omit<CursorPoint, "x" | "y">>): void {
    this.simulation.movePointer(x, y, extra);
  }
  leavePointer(): void {
    this.simulation.leavePointer();
  }
  setPresence(partial: Record<string, any>): void {
    this.simulation.setPresence(partial);
  }

  // ---- UI interaction controls ----

  press(label: string, where?: { in?: string; nth?: number }): void {
    this.simulation.use(label, "Press", (props) => props.onPress(), where && { within: where.in, nth: where.nth });
  }
  type(label: string, text: string, where?: { in?: string; nth?: number }): void {
    this.simulation.use(label, "Input", (props) => props.onChange(text), where && { within: where.in, nth: where.nth });
  }
  /** Draws one line in a `Canvas`. Each x is followed by its y. */
  draw(label: string, points: number[], where?: { in?: string; nth?: number }): void {
    this.simulation.draw(label, [points], where && { within: where.in, nth: where.nth });
  }
  /** Presses Enter in an input. */
  submit(label: string, where?: { in?: string; nth?: number }): void {
    this.simulation.use(label, "Input", (props) => props.onSubmit?.(), where && { within: where.in, nth: where.nth });
  }
  choose(label: string, value: string, where?: { in?: string; nth?: number }): void {
    this.simulation.choose(label, value, where && { within: where.in, nth: where.nth });
  }

  /** Lets time pass, and runs timers. */
  wait(seconds: number): void {
    this.simulation.wait(seconds * 1000);
  }
  /** Lets time pass while the computer is asleep. Each timer then runs once, late. */
  sleep(seconds: number): void {
    this.simulation.sleep(seconds * 1000);
  }

  /** The screen as text, or only the part of a labeled group. */
  screen(group?: string): string {
    const elements = this.simulation.screen();
    if (group === undefined) return toText(elements);
    const found = findGroup(elements, group);
    return found ? toText(found.props.children) : "";
  }
  /** Fails unless the text is on the screen, or in the group. */
  sees(text: string, group?: string): void {
    if (!this.screen(group).includes(text)) throw new Error(`Expected "${text}"${this.shown(group)}`);
  }
  seesNo(text: string, group?: string): void {
    if (this.screen(group).includes(text)) throw new Error(`Expected no "${text}"${this.shown(group)}`);
  }
  private shown(group?: string): string {
    return `${group ? ` in ${group}` : ""}. The screen:\n${this.screen(group) || (group ? "(no such group)" : "(empty)")}`;
  }

  disabled(label: string): void {
    if (!this.simulation.find(label).props.disabled) throw new Error(`Expected "${label}" to be disabled`);
  }
  enabled(label: string): void {
    if (this.simulation.find(label).props.disabled) throw new Error(`Expected "${label}" to be enabled`);
  }
  equal(actual: unknown, expected: unknown): void {
    if (!Bun.deepEquals(actual, expected)) throw new Error(`Expected ${JSON.stringify(expected)}, but got ${JSON.stringify(actual)}`);
  }
}

function findGroup(elements: Element[], label: string): Element | undefined {
  for (const element of elements) {
    if ((element.type === "Stack" || element.type === "Surface") && element.props.label === label) return element;
    const inside = findGroup(element.props.children ?? [], label);
    if (inside) return inside;
  }
}

export interface TestCase {
  name: string;
  run(app: AppTest): void;
}

/** The tests of the files that were loaded so far. */
export const cases: TestCase[] = [];

/** One thing that must keep working. The app is open when `run` starts. */
export const test = (name: string, run: (app: AppTest) => void): void => void cases.push({ name, run });
