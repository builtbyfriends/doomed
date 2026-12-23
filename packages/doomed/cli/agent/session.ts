// The run of the app that the commands work on. It is a list of entries, kept in dist/ between commands.
import { existsSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { Engine, requestText, type Entry, type Outcome, type Snapshot } from "../../src/ui/engine";
import { describeAll } from "../../src/ui/inspect";
import { readRecording } from "../../src/ui/recording";
import { Simulation, START } from "../../src/ui/simulation";
import { outputPath, type Project } from "../project";
import type { LoadedApp } from "./load";

export interface RecordedStep {
  entryCount: number;
  code: string;
}

interface Saved {
  from?: Snapshot;
  entries: Entry[];
  steps?: RecordedStep[];
  /** What the server had after this many entries. */
  servers: [entries: number, data: any][];
  held: string[];
  failing: Record<string, string>;
  now: number;
  due: Record<string, number>;
}

export class Session {
  private constructor(
    private readonly loaded: LoadedApp,
    private readonly path: string,
    private saved: Saved,
  ) {}

  /** Continues the last session, or starts one. */
  static async open(project: Project, loaded: LoadedApp): Promise<Session> {
    const path = outputPath(project, "session.json");
    if (existsSync(path)) return new Session(loaded, path, JSON.parse(readFileSync(path, "utf8")));
    const session = new Session(loaded, path, fresh(loaded));
    await session.run(() => {}, { quiet: true });
    return session;
  }

  get count(): number {
    return this.saved.entries.length;
  }

  get pending(): string[] {
    return this.replay().pending.filter(({ name }) => this.saved.held.includes(name)).map(({ name, request }) => `${name} (${requestText(request)})`);
  }

  /** The app as it was after this many entries. */
  replay(count = this.count): Engine {
    const engine = new Engine(this.loaded.app, this.saved.from);
    for (const entry of this.saved.entries.slice(0, count)) engine.apply(structuredClone(entry));
    return engine;
  }

  /** Semantic test steps recorded during this session for `doomed save-test`. */
  get steps(): RecordedStep[] {
    return this.saved.steps ?? [];
  }

  /** Appends a semantic step line (e.g. `t.sees("Mug")`) to the recorded test script. */
  async recordStep(code: string): Promise<void> {
    this.saved = { ...this.saved, steps: [...(this.saved.steps ?? []), { entryCount: this.count, code }] };
    await this.save();
  }

  /** Lets something happen, and prints what it did. */
  async run(body: (simulation: Simulation) => void, { quiet = false, step }: { quiet?: boolean; step?: string } = {}): Promise<void> {
    const server = this.loaded.createServer();
    server.data = structuredClone(this.saved.servers.at(-1)![1]);
    const entries = [...this.saved.entries];
    let recording = false;
    const simulation = new Simulation(
      this.loaded.app,
      server,
      { seed: () => Math.floor(Math.random() * 2 ** 31), onEntry: (entry) => void (recording && entries.push(entry)) },
      this.saved.from,
    );
    for (const entry of this.saved.entries) simulation.engine.apply(structuredClone(entry));
    simulation.now = this.saved.now;
    for (const name of this.saved.held) simulation.held.add(name);
    for (const [name, error] of Object.entries(this.saved.failing)) simulation.failing.set(name, error);
    for (const [name, at] of Object.entries(this.saved.due)) simulation.due.set(name, at);
    recording = true;

    simulation.settle();
    body(simulation);
    simulation.settle();

    const before = this.count;
    const steps = [...(this.saved.steps ?? [])];
    if (step) steps.push({ entryCount: entries.length, code: step });
    this.saved = {
      ...this.saved,
      entries,
      steps,
      servers: [...this.saved.servers, [entries.length, server.data]],
      held: [...simulation.held],
      failing: Object.fromEntries(simulation.failing),
      now: simulation.now,
      due: Object.fromEntries(simulation.due),
    };
    await this.save();
    if (quiet) return;
    console.log(describeAll(simulation.engine.log.slice(before)) || "Nothing happened");
    if (this.pending.length > 0) console.log(`Waiting: ${this.pending.join(", ")}`);
  }

  /** What the simulated server has. */
  get server(): any {
    return this.saved.servers.at(-1)![1];
  }

  /** Starts again. Holds and failures stay, so that the first load can be tested too. */
  async reset(): Promise<void> {
    this.saved = { ...fresh(this.loaded), held: this.saved.held, failing: this.saved.failing };
    await this.run(() => {});
  }

  async rewind(count: number): Promise<void> {
    if (!Number.isInteger(count) || count < 0 || count > this.count) throw new Error(`Give a step from 0 to ${this.count}`);
    const entries = this.saved.entries.slice(0, count);
    const servers = this.saved.servers.filter(([after]) => after <= count);
    this.saved = {
      ...this.saved,
      entries,
      steps: (this.saved.steps ?? []).filter(({ entryCount }) => entryCount <= count),
      // A command can add several entries, and the server is only known after each command.
      servers: servers.length > 0 ? servers : [[0, this.loaded.createServer().data]],
      now: entries.at(-1)?.at ?? START,
      due: {},
    };
    await this.save();
  }

  /** Continues from steps that were found or recorded somewhere else. */
  async load(entries: Entry[], from?: Snapshot): Promise<Outcome[]> {
    this.saved = { ...fresh(this.loaded), from, entries, now: entries.at(-1)?.at ?? START };
    await this.save();
    return this.replay().log;
  }

  async loadRecording(path: string): Promise<Outcome[]> {
    const { from, entries } = readRecording(path);
    return this.load(entries, from);
  }

  private async save(): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    await Bun.write(this.path, JSON.stringify(this.saved));
  }
}

const fresh = ({ createServer }: LoadedApp): Saved => ({
  entries: [],
  steps: [],
  servers: [[0, createServer().data]],
  held: [],
  failing: {},
  now: START,
  due: {},
});
