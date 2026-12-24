// The run of the app that CLI commands work on. Kept in dist/session.json between commands.
import { existsSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { Engine, type Entry, type Outcome, type Snapshot } from "../../src/ui/engine";
import { describeAll } from "../../src/ui/inspect";
import { readRecording } from "../../src/ui/inspect/recording";
import { Simulation, START } from "../../src/ui/inspect/simulation";
import { outputPath, type Project } from "../project";
import type { LoadedApp } from "./load";

/** Each command builds the app again from its steps. The server's answers in them are for this client. */
const DEVICE = { clientGroupId: "cg_session", clientId: "cl_session" };

export interface RecordedStep {
  entryCount: number;
  code: string;
}

interface Saved {
  from?: Snapshot;
  entries: Entry[];
  steps?: RecordedStep[];
  /** What the sync server held after this many entries. */
  servers: [entries: number, data: Record<string, Record<string, any>[]>][];
  online: boolean;
  paused: boolean;
  transientError: string | null;
  nextRejections: Record<string, { code: string; error: string }>;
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

  get pendingCount(): number {
    return this.replay().pendingCount;
  }

  /** The app as it was after this many entries. */
  replay(count = this.count): Engine {
    const engine = new Engine(this.loaded.app, this.saved.from, true, true, DEVICE);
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
    if (server) server.data = structuredClone(this.saved.servers.at(-1)![1]);
    const entries = [...this.saved.entries];
    let recording = false;
    const simulation = new Simulation(
      this.loaded.app,
      server,
      { seed: () => Math.floor(Math.random() * 2 ** 31), onEntry: (entry) => void (recording && entries.push(entry)) },
      this.saved.from,
      { online: this.saved.online, paused: this.saved.paused, device: DEVICE },
    );
    for (const entry of this.saved.entries) simulation.engine.apply(structuredClone(entry));
    simulation.now = this.saved.now;
    simulation.transientError = this.saved.transientError;
    for (const [name, rej] of Object.entries(this.saved.nextRejections ?? {})) simulation.nextRejections.set(name, rej);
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
      servers: [...this.saved.servers, [entries.length, server ? server.data : {}]],
      online: simulation.online,
      paused: simulation.paused,
      transientError: simulation.transientError,
      nextRejections: Object.fromEntries(simulation.nextRejections),
      now: simulation.now,
      due: Object.fromEntries(simulation.due),
    };
    // The server goes away with this command. The app in the session didn't lose its connection.
    const happened = describeAll(simulation.engine.log.slice(before));
    recording = false;
    simulation.disconnect();
    await this.save();
    if (quiet) return;
    console.log(happened || "Nothing happened");
    if (this.pendingCount > 0) console.log(`Pending outbox mutations: ${this.pendingCount}`);
  }

  /** What the simulated sync server currently holds. */
  get server(): Record<string, Record<string, any>[]> {
    return this.saved.servers.at(-1)![1];
  }

  /** Starts again. */
  async reset(): Promise<void> {
    this.saved = fresh(this.loaded);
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
      servers: servers.length > 0 ? servers : [[0, this.loaded.createServer()?.data ?? {}]],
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
  servers: [[0, createServer()?.data ?? {}]],
  online: true,
  paused: false,
  transientError: null,
  nextRejections: {},
  now: START,
  due: {},
});
