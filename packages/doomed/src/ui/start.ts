// Runs an app that is made of features, in the process that updates replace.
import type { AppContext } from "..";
import { loadTextMetrics } from "../text";
import { Engine, queryText, type Entry, type Outcome, type Pending, type Snapshot } from "./engine";
import type { App, GetRequest, WriteRequest } from "./feature";
import { startRecording } from "./recording";
import { Surface, type SurfaceState } from "./surface";

export interface AppOptions {
  /** The app's id. */
  id: string;
  /** Where the app's requests go. */
  server?: string;
}

// Loaded before the version before it stops, so that this doesn't add to the time between them.
const metrics = await loadTextMetrics();

export function startApp(app: App, { id, server }: AppOptions, { window, state, requests }: AppContext): () => void {
  const from = state.engine as Snapshot | undefined;
  const engine = new Engine(app, from);
  const record = startRecording(id, from);
  const timers = new Map<string, { every: number; timer: Timer }>();

  function apply(entry: DistributiveOmit<Entry, "at" | "seed">): void {
    const complete: Entry = { ...entry, at: Date.now(), seed: Math.floor(Math.random() * 2 ** 31) };
    record(complete);
    const outcome = engine.apply(complete);
    report(outcome);
    outcome.started.forEach(send);
    updateTimers();
    surface.changed();
  }

  function report({ label, entry, error, failedChecks }: Outcome): void {
    for (const check of failedChecks) console.error(`Check failed after ${label}: ${check}`);
    if (!error) return;
    // A reply can be wrong because of the server. An action or a timer that fails is a mistake in this version.
    if (entry.type === "reply") console.error(`${label}: ${error}`);
    else reportError(new Error(`${label}: ${error}`));
  }

  function send({ id, request }: Pending): void {
    requests.send(id, httpRequest(server, request));
  }

  function updateTimers(): void {
    const now = new Map(engine.timers().map(({ name, every }) => [name, every]));
    for (const [name, { every, timer }] of timers) {
      if (now.get(name) === every) continue;
      clearInterval(timer);
      timers.delete(name);
    }
    for (const [name, every] of now) {
      if (!timers.has(name)) timers.set(name, { every, timer: setInterval(() => apply({ type: "timer", name }), every) });
    }
  }

  /** Always the same function, so that what a view returned can be used again. */
  const act = (name: string, input: any) => apply({ type: "action", name, input, by: "person" });
  const surface = new Surface({
    metrics,
    width: window.width,
    height: window.height,
    state: state.surface as SurfaceState | undefined,
    render: () => engine.render(act),
    draw: window.draw,
    copy: window.copy,
  });

  window.setTitle(app.title);
  window.onEvent((event) => surface.handle(event));
  requests.onReply((id, reply) => apply({ type: "reply", id, ...reply }));
  // Also those that the version before this one sent. They aren't sent twice.
  engine.pending.forEach(send);
  updateTimers();
  surface.draw();

  return () => {
    for (const { timer } of timers.values()) clearInterval(timer);
    state.engine = engine.snapshot();
    state.surface = surface.state;
  };
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

function httpRequest(server: string | undefined, request: GetRequest | WriteRequest) {
  if (!server) throw new Error("Set server in doomed.config.ts, because the app has reads or writes");
  if ("post" in request) return { method: "POST" as const, url: server + request.post, body: JSON.stringify(request.body ?? {}) };
  return { method: "GET" as const, url: server + request.get + queryText(request) };
}
