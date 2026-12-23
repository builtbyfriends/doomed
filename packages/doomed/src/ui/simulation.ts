// Runs an app without a window, a clock or a network: time passes when it's told to, and `api.ts` is the server.
import { Engine, FRAME_MS, type Entry, type Outcome, type Pending, type Snapshot } from "./engine";
import type { App, Element } from "./feature";
import { optionValue, pointsOf, usable } from "./use";
import { findLabeled, type Where } from "./screen";

/** What `createServer` in an app's `api.ts` returns. */
export interface TestServer {
  /** Everything that the server has, as plain data. */
  data: any;
  handle(method: string, path: string, query: Record<string, string>, body: any): { status: number; body: any };
}

export type Happening = DistributiveOmit<Entry, "at" | "seed">;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** When every simulated run starts. */
export const START = Date.UTC(2026, 0, 5, 9);

const plain = (value: unknown) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));

export function callServer(server: TestServer, request: any): { ok: true; value: any } | { ok: false; error: string } {
  const query = Object.fromEntries(Object.entries(request.query ?? {}).map(([key, value]) => [key, String(value)]));
  const method = request.get === undefined ? "POST" : "GET";
  const { status, body } = server.handle(method, request.get ?? request.post, query, plain(request.body ?? {}));
  if (status < 400) return { ok: true, value: plain(body) };
  return { ok: false, error: body?.error ?? `The server replied with HTTP ${status}` };
}

export class Simulation {
  readonly engine: Engine;
  now = START;
  /** Reads and writes whose replies wait. */
  readonly held = new Set<string>();
  /** Reads and writes that fail, with the error. */
  readonly failing = new Map<string, string>();
  /** When each timer runs next, by its key. */
  readonly due = new Map<string, number>();

  constructor(
    app: App,
    readonly server: TestServer,
    private readonly events: {
      seed(): number;
      onEntry?(entry: Entry): void;
      onOutcome?(outcome: Outcome): void;
    },
    from?: Snapshot,
  ) {
    this.engine = new Engine(app, from);
  }

  apply(happening: Happening): Outcome {
    const entry = { ...happening, at: this.now, seed: this.events.seed() } as Entry;
    this.events.onEntry?.(structuredClone(entry));
    const outcome = this.engine.apply(entry);
    this.updateDue();
    this.events.onOutcome?.(outcome);
    return outcome;
  }

  /** A timer's time starts when the state starts the timer, not when someone next waits. */
  private updateDue(): void {
    const timers = new Map(this.engine.timers().map(({ key, every }) => [key, every === "frame" ? FRAME_MS : every]));
    for (const key of this.due.keys()) if (!timers.has(key)) this.due.delete(key);
    for (const [key, every] of timers) if (!this.due.has(key)) this.due.set(key, this.now + every);
  }

  readonly act = (name: string, input: any): void => void this.apply({ type: "action", name, input, by: "person" });

  screen(): Element[] {
    return this.engine.render(this.act);
  }

  deliver({ id, name, request }: Pending): void {
    const error = this.failing.get(name);
    this.apply({ type: "reply", id, ...(error === undefined ? callServer(this.server, request) : { ok: false as const, error }) });
  }

  /** Lets replies arrive until only held ones are left. */
  settle(): void {
    for (let count = 0; count < 200; count++) {
      const next = this.engine.pending.find(({ name }) => !this.held.has(name));
      if (!next) return;
      this.deliver(next);
    }
    throw new Error("Requests never stop. Does a read's request change each time?");
  }

  /** Lets the oldest waiting request of this name, or a later one, reach the server and its reply arrive. */
  release(name: string, which = 0): void {
    const pending = this.engine.pending.filter((request) => request.name === name)[which];
    if (!pending) throw new Error(`No waiting request ${name}`);
    this.deliver(pending);
    this.settle();
  }

  wait(ms: number): void {
    const end = this.now + ms;
    this.updateDue();
    for (;;) {
      const next = [...this.due].sort(([, a], [, b]) => a - b)[0];
      if (!next || next[1] > end) break;
      this.now = Math.max(this.now, next[1]);
      this.due.delete(next[0]);
      this.apply({ type: "timer", name: next[0].split("#")[0]! });
      this.settle();
    }
    this.now = end;
  }

  /** Time passes while the computer is asleep. Each timer then runs once, late. */
  sleep(ms: number): void {
    this.now += ms;
    this.due.clear();
    for (const { name } of this.engine.timers()) {
      this.apply({ type: "timer", name });
      this.settle();
    }
  }

  find(label: string, where?: Where): Element {
    return findLabeled(this.screen(), label, where);
  }

  /** Does what a person can do, so not with something that is disabled. */
  use(label: string, type: "Press" | "Input" | "Choice", run: (props: any) => void, where: Where = {}): void {
    usable(this.find(label, { ...where, type }), run);
    this.settle();
  }

  choose(label: string, option: string, where: Where = {}): void {
    const value = optionValue(this.find(label, { ...where, type: "Choice" }), option);
    this.use(label, "Choice", (props) => props.onChange(value), where);
  }

  /** Draws lines, each from point to point. Every x is followed by its y. */
  draw(label: string, lines: number[][], where: Where = {}): void {
    for (const { point, isFirst } of pointsOf(lines)) {
      usable(this.find(label, { ...where, type: "Canvas" }), (props) => (isFirst ? props.onStart : props.onMove)?.(point));
    }
    this.settle();
  }
}
