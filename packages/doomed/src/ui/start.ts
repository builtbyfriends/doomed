// Runs an app that is made of features, in the process that updates replace.
import type { AppContext } from "..";
import { listenForAgents } from "../drive-socket";
import { DRIVE } from "../messages";
import { loadTextMetrics } from "../text";
import { systemIsDark } from "../window";
import { Drive } from "./drive";
import { Engine, queryText, type Entry, type Outcome, type Pending, type Snapshot } from "./engine";
import type { App, GetRequest, WriteRequest } from "./feature";
import { recordingPath, startRecording } from "./recording";
import { SavedState } from "./saved-state";
import { Surface, type SurfaceState } from "./surface";
import { Tidy } from "./tidy";
import type { Design } from "./tokens";

export interface AppOptions {
  /** The app's id. */
  id: string;
  version: number;
  /** Where the app's requests go. */
  server?: string;
  design?: Design;
}

// Loaded before the version before it stops, so that this doesn't add to the time between them.
const metrics = await loadTextMetrics();
const isDark = await systemIsDark();

export function startApp(app: App, options: AppOptions, context: AppContext, onTrial: boolean): () => void {
  // From the version before this one, which ran until now.
  const from = context.state.engine as Snapshot | undefined;
  if (from) return run(app, options, context, from);
  const saved = SavedState.read(options.id, options.version);
  if (!saved) return run(app, options, context);
  try {
    return run(app, options, context, saved);
  } catch (error) {
    // The version before this one can still open with it.
    if (onTrial) throw error;
    // Otherwise the app would never open again.
    console.error("The app can't open with its saved state, so it opens without.", error);
    SavedState.setAside(options.id, options.version);
    return run(app, options, context);
  }
}

function run(app: App, { id, version, server, design }: AppOptions, { window, state, requests }: AppContext, from?: Snapshot): () => void {
  const driving = Boolean(process.env[DRIVE]);
  const engine = new Engine(app, from, false, driving);
  const timers = new Map<string, { every: number; timer: Timer }>();
  let frameTimers: string[] = [];
  let animating = false;
  let fallbackFrame: Timer | undefined;

  function apply(entry: DistributiveOmit<Entry, "at" | "seed">): Outcome {
    const complete: Entry = { ...entry, at: Date.now(), seed: Math.floor(Math.random() * 2 ** 31) };
    record(complete);
    const outcome = engine.apply(complete);
    if (driving) drive.saw(outcome);
    report(outcome);
    outcome.started.forEach(send);
    updateTimers();
    surface.changed();
    saved.changed();
    return outcome;
  }

  function report({ label, entry, error, failedChecks }: Outcome): void {
    for (const check of failedChecks) console.error(`Check failed after ${label}: ${check}`);
    // An agent gets its own mistakes as the answer.
    if (!error || (entry.type === "action" && entry.by === "agent")) return;
    // A reply can be wrong because of the server. An action or a timer that fails is a mistake in this version.
    if (entry.type === "reply") console.error(`${label}: ${error}`);
    else reportError(new Error(`${label}: ${error}`));
  }

  function send({ id, request }: Pending): void {
    requests.send(id, httpRequest(server, request));
  }

  function tickFrame(): void {
    if (frameTimers.length === 0) return;
    for (const name of [...frameTimers]) apply({ type: "timer", name });
    surface.draw();
  }

  function updateTimers(): void {
    const all = engine.timers();
    const intervals = new Map<string, { name: string; every: number }>();
    const frames: string[] = [];
    for (const timer of all) {
      if (timer.every === "frame") frames.push(timer.name);
      else intervals.set(timer.key, { name: timer.name, every: timer.every });
    }
    for (const [key, { every, timer }] of timers) {
      if (intervals.get(key)?.every === every) continue;
      clearInterval(timer);
      timers.delete(key);
    }
    for (const [key, { name, every }] of intervals) {
      if (!timers.has(key)) timers.set(key, { every, timer: setInterval(() => apply({ type: "timer", name }), every) });
    }
    frameTimers = frames;
    const wantFrames = frames.length > 0;
    if (wantFrames !== animating) {
      animating = wantFrames;
      if (window.animate) window.animate(animating);
      else if (animating) fallbackFrame = setInterval(tickFrame, 16);
      else {
        clearInterval(fallbackFrame);
        fallbackFrame = undefined;
      }
    }
  }

  /** Always the same function, so that what a view returned can be used again. */
  const act = (name: string, input: any) => void apply({ type: "action", name, input, by: drive.isActing ? "agent" : "person" });
  const tidy = new Tidy();
  const surface = new Surface({
    metrics,
    width: window.width,
    height: window.height,
    design,
    isDark,
    state: state.surface as SurfaceState | undefined,
    render: () => engine.render(act),
    draw(shapes, page) {
      window.draw(shapes, page);
      tidy.soon();
    },
    copy: window.copy,
  });
  const drive = new Drive(engine, surface, (name, input) => void apply({ type: "action", name, input, by: "agent" }));

  // First, because it fails if the state doesn't suit this version. Until here, nothing else has happened.
  surface.draw();
  const record = startRecording(recordingPath(id), from, () => engine.snapshot(), undefined, 100);
  const saved = new SavedState(id, version, () => engine.saved());
  window.setTitle(app.title);
  window.onEvent((event) => surface.handle(event));
  window.onFrame?.(tickFrame);
  requests.onReply((id, reply) => apply({ type: "reply", id, ...reply }));
  // The replies can only still arrive if this process took over from another one.
  if (!state.engine) engine.unanswered.forEach(apply);
  // Also those that the version before this one sent. They aren't sent twice.
  engine.pending.forEach(send);
  updateTimers();
  saved.changed();
  const stopListening = driving ? listenForAgents(id, drive) : undefined;

  return () => {
    stopListening?.();
    if (animating) window.animate?.(false);
    clearInterval(fallbackFrame);
    surface.close();
    for (const { timer } of timers.values()) clearInterval(timer);
    tidy.stop();
    record.close();
    saved.close();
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
