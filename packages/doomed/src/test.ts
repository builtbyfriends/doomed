// Tests of an app, which use it as a person does. `doomed test` runs them.
import { requestText, type Outcome, type Snapshot } from "./ui/engine";
import type { App, Element } from "./ui/feature";
import { toText } from "./ui/screen";
import { Simulation, type TestServer } from "./ui/simulation";

/** Every step is done when it returns. A check that fails also fails the test. */
export class AppTest {
  /** Every request so far, such as "POST /checkout {…}". */
  readonly sent: string[] = [];
  private readonly api: TestServer;
  private simulation: Simulation;

  constructor(
    private readonly app: App,
    createServer: () => TestServer,
  ) {
    this.api = createServer();
    this.simulation = this.start();
    this.simulation.settle();
  }

  private start(from?: Snapshot): Simulation {
    let seed = 0;
    const simulation = new Simulation(this.app, this.api, { seed: () => ++seed, onOutcome: (outcome) => this.verify(outcome) }, from);
    // The app that closed sent the writes that still wait.
    for (const { request, kind } of simulation.engine.pending) if (kind === "read") this.sent.push(requestText(request));
    return simulation;
  }

  private verify({ entry, started, failedChecks, error }: Outcome): void {
    for (const { request } of started) this.sent.push(requestText(request));
    if (failedChecks[0]) throw new Error(`Check failed: ${failedChecks[0]}`);
    if (error && !(entry.type === "reply" && !entry.ok)) throw new Error(error);
  }

  /** What the server has. Change it to act as another person or device. */
  get server(): any {
    return this.api.data;
  }

  /** Opens the app as on another computer, where nothing is saved. Holds, failures and the server stay. */
  open(): void {
    this.restart();
  }

  /** Quits the app and opens it again, with the state that it saved. Writes that wait for a reply fail. */
  relaunch(): void {
    this.restart(structuredClone(this.simulation.engine.saved()));
  }

  private restart(from?: Snapshot): void {
    const { now, held, failing } = this.simulation;
    this.simulation = this.start(from);
    this.simulation.now = now;
    for (const name of held) this.simulation.held.add(name);
    for (const [name, error] of failing) this.simulation.failing.set(name, error);
    for (const reply of this.simulation.engine.unanswered) this.simulation.apply(reply);
    this.simulation.settle();
  }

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

  /** Keeps replies to a read or write, such as "shop.checkout", waiting. */
  hold(name: string): void {
    this.simulation.held.add(name);
  }
  /** Lets one waiting request reach the server and its reply arrive. 0 is the oldest. */
  release(name: string, which = 0): void {
    this.simulation.release(name, which);
  }
  fail(name: string, error = "Server error"): void {
    this.simulation.failing.set(name, error);
  }
  /** Ends `hold` and `fail`, and lets what is waiting arrive. */
  succeed(name: string): void {
    this.simulation.failing.delete(name);
    this.simulation.held.delete(name);
    this.simulation.settle();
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
