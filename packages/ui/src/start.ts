// Runs a feature-based Doomed app in the hot-swappable app process, backed by SQLite WAL durable storage
// and communicating with the long-lived SyncTransport + native window in the window process.
import type { SyncConfig } from "@doomed/protocol/config";
import { configureFlags, type ExperimentalConfig, type FlagChannel } from "@doomed/protocol/flags";
import { listenForAgents } from "./drive-socket";
import type { AppContext, SyncEvent } from "@doomed/window/messages";
import type { CursorPoint, PersistedSyncData } from "@doomed/protocol/sync";
import { SqliteSyncStorage } from "@doomed/sync/storage/sqlite";
import { macosReduceMotion } from "@doomed/window/appearance";
import { loadTextMetrics } from "@doomed/window/text";
import { systemIsDark } from "@doomed/window";
import { Drive } from "./inspect/drive";
import { Engine, redactEntry, redactShapeValues, type Entry, type Outcome, type Snapshot } from "./engine";
import type { App } from "./feature";
import { recordingPath, startRecording } from "./inspect/recording";
import { isSafeUrl, Surface, type SurfaceState } from "./surface";
import { Tidy } from "./tidy";
import type { Design } from "@doomed/protocol/tokens";

export interface AppOptions {
  /** The app's id. */
  id: string;
  version: number;
  /** Base API/sync server URL, such as "https://api.example.com". */
  server?: string;
  sync?: SyncConfig;
  design?: Design;
  channel?: FlagChannel;
  experimental?: ExperimentalConfig;
}

const SAVE_STATE_DEBOUNCE_MS = 250;

// Loaded before the previous app process stops, so this doesn't add to hot-swap latency.
const metrics = await loadTextMetrics();
const isDark = await systemIsDark();

export function startApp(app: App<any>, options: AppOptions, context: AppContext, onTrial: boolean, driving = false): () => void {
  if (options.channel !== undefined || options.experimental !== undefined) {
    configureFlags({ channel: options.channel, config: options.experimental });
  }
  const storage = SqliteSyncStorage.forApp(options.id);
  const hotSwap = context.state.engine as Snapshot | undefined;
  /** On trial, a view that fails is a reason to go back to the version before. */
  const open = (from: Snapshot | undefined, persistedSync: PersistedSyncData | undefined, viewsMustWork: boolean) =>
    run(app, options, context, storage, driving, viewsMustWork, from, persistedSync);
  if (hotSwap) return open(hotSwap, undefined, onTrial);

  let persistedSync: PersistedSyncData | undefined;
  let savedFeatureState: Record<string, any> | undefined;
  try {
    persistedSync = storage.load();
    savedFeatureState = storage.loadFeatureState(options.version);
  } catch (error) {
    if (onTrial) {
      storage.close();
      throw error;
    }
    console.error("Could not load durable sync database; continuing cleanly.", error);
  }

  const from: Snapshot | undefined = savedFeatureState && { state: savedFeatureState };
  try {
    return open(from, persistedSync, onTrial || from !== undefined);
  } catch (error) {
    if (onTrial) {
      storage.close();
      throw error;
    }
    console.error("The app can't open with its saved state, so it opens without.", error);
  }
  try {
    return open(undefined, persistedSync, from !== undefined);
  } catch (error) {
    if (!from) throw error;
    // It isn't because of what was saved, so that stays, and the screen shows what's wrong.
    console.error("The app can't open without its saved state either.", error);
    return open(from, persistedSync, false);
  }
}

function resolveSyncUrl(options: AppOptions): string | undefined {
  if (options.sync?.url) return options.sync.url;
  if (options.server) return `${options.server.replace(/\/$/, "")}/sync`;
  return undefined;
}

function run(
  app: App<any>,
  options: AppOptions,
  { window, state, sync: syncIpc }: AppContext,
  storage: SqliteSyncStorage,
  driving: boolean,
  viewsMustWork: boolean,
  from?: Snapshot,
  persistedSync?: PersistedSyncData,
): () => void {
  const { id, version, design } = options;
  metrics.useFonts?.(design?.fonts);
  window.setFonts?.(design?.fonts ?? {});
  const engine = new Engine(app, from, false, driving, persistedSync);
  let isOpen = false;
  const onDrawError = (what: string, error: unknown) => {
    if (viewsMustWork && !isOpen) throw error;
    console.error(`${what}:`, error);
    if (isOpen) reportError(error);
  };
  engine.onViewError = (error, feature) => onDrawError(`View error in feature "${feature}"`, error);
  const syncUrl = resolveSyncUrl(options);
  const hasCursors = Boolean(engine.syncSchema?.presence.cursors);

  const timers = new Map<string, { every: number; timer: Timer }>();
  let frameTimers: string[] = [];
  let animating = false;
  let fallbackFrame: Timer | undefined;
  let saveStateTimer: Timer | undefined;
  let lastSavedStateJson = "";

  function scheduleFeatureStateSave(): void {
    saveStateTimer ??= setTimeout(() => {
      saveStateTimer = undefined;
      flushFeatureState();
    }, SAVE_STATE_DEBOUNCE_MS);
  }

  function flushFeatureState(): void {
    clearTimeout(saveStateTimer);
    saveStateTimer = undefined;
    const featureState = engine.savedState();
    const json = JSON.stringify(featureState);
    if (json === lastSavedStateJson) return;
    try {
      storage.saveFeatureState(version, featureState);
      lastSavedStateJson = json;
    } catch (error) {
      console.error("Could not save feature state:", error);
    }
  }

  function updateAnimation(): void {
    const wantFrames = frameTimers.length > 0 || surface.animating;
    if (wantFrames === animating) return;
    animating = wantFrames;
    if (window.animate) window.animate(animating);
    else if (animating) fallbackFrame = setInterval(tickFrame, 16);
    else {
      clearInterval(fallbackFrame);
      fallbackFrame = undefined;
    }
  }

  function pushPendingOutbox(): void {
    if (!engine.syncStore || !syncUrl) return;
    const pending = engine.syncStore.pendingMutations();
    if (pending.length === 0) return;
    engine.syncStore.markInFlight(pending.map((m) => m.id));
    syncIpc.send({
      type: "push",
      mutations: pending.map(({ id: mid, name, input, timestamp }) => ({ id: mid, name, input, timestamp })),
      cookie: engine.syncStore.cookie,
      scopes: engine.syncStore.scopes,
    });
  }

  function handleSyncEffects(outcome: Outcome): void {
    const store = engine.syncStore;
    const eff = outcome.syncEffect;
    if (!store) return;

    // 1. Sign-out, before anything of whoever signs in next.
    if (eff.signedOut) {
      storage.clearSyncData(store.clientGroupId);
      record?.wipe();
      if (syncUrl) syncIpc.send({ type: "auth", credentials: null, clientGroupId: store.clientGroupId });
    }
    if (eff.authChanged && syncUrl) syncIpc.send({ type: "auth", credentials: eff.authChanged });

    // 2. Synchronous WAL durability for newly enqueued or coalesced mutations.
    for (const delta of eff.enqueued) {
      if (delta.kind === "enqueued") storage.enqueueMutation(delta.mutation, store.nextMutationId);
      else storage.replaceMutation(delta.mutation);
    }
    if (eff.enqueued.length > 0) pushPendingOutbox();

    // 3. Atomic SQLite commit on pull.
    if (eff.pullCommit) {
      storage.commitPull({ ...eff.pullCommit, schemaHash: store.schema.schemaHash });
      if (eff.pullCommit.nextReconcile && syncUrl) {
        syncIpc.send({ type: "pull", cookie: store.cookie, scopes: store.scopes, reconcile: eff.pullCommit.nextReconcile });
      }
    } else if (outcome.entry.type === "sync:pushed" && outcome.entry.response.results.some((r) => r.status === "rejected")) {
      const rejectedIds = outcome.entry.response.results.filter((r) => r.status === "rejected").map((r) => r.id);
      const recentRejections = store.rejections.filter((r) => rejectedIds.includes(r.mutationId));
      storage.recordRejections(recentRejections, rejectedIds);
    }

    // 4. Dismissed rejections.
    for (const mid of eff.dismissedRejections) storage.dismissRejection(mid);

    // 5. Scope changes, manual pull/retry, and ephemeral presence.
    if (eff.scopesChanged && syncUrl) {
      syncIpc.send({ type: "scopes", scopes: eff.scopesChanged.scopes, cookie: store.cookie, reconcile: store.buildRbsrMessage() });
    }
    if (eff.pullRequested && syncUrl) {
      syncIpc.send({ type: "pull", cookie: store.cookie, scopes: store.scopes, reconcile: store.buildRbsrMessage() });
    }
    if (eff.retryRequested && syncUrl) {
      syncIpc.send({ type: "retry" });
    }
    if (eff.presenceChanged && syncUrl) {
      syncIpc.send({
        type: "presence",
        seq: eff.presenceChanged.seq,
        cursor: eff.presenceChanged.cursor,
        state: eff.presenceChanged.state,
      });
    }
  }

  function apply(entry: DistributiveOmit<Entry, "at" | "seed">): Outcome {
    const complete: Entry = { ...entry, at: Date.now(), seed: Math.floor(Math.random() * 2 ** 31) } as Entry;
    const isCursorRemote =
      entry.type === "presence:update" && entry.state === undefined && entry.cursor !== undefined;
    if (!isCursorRemote) record?.(redactEntry(app, complete));
    const outcome = engine.apply(complete);
    if (driving && !outcome.syncEffect.cursorOnly) drive.saw(outcome);
    report(outcome);
    handleSyncEffects(outcome);

    if (engine.presenceStore && (entry.type === "presence:snapshot" || entry.type === "presence:update" || entry.type === "presence:leave")) {
      surface.syncPeers(engine.presenceStore.rawPeers());
    }

    if (!outcome.syncEffect.cursorOnly) {
      updateTimers();
      surface.changed();
      scheduleFeatureStateSave();
    }
    updateAnimation();
    if (entry.type === "timer") engine.timerRan(entry.name);
    return outcome;
  }

  function report({ label, entry, error, failedChecks }: Outcome): void {
    for (const check of failedChecks) console.error(`Check failed after ${label}: ${check}`);
    if (!error || (entry.type === "action" && entry.by === "agent")) return;
    if (entry.type === "sync:pulled" || entry.type === "sync:pushed") console.error(`${label}: ${error}`);
    else reportError(new Error(`${label}: ${error}`));
  }

  function tickFrame(): void {
    const hasTimers = frameTimers.length > 0;
    if (hasTimers) {
      for (const name of [...frameTimers]) {
        const outcome = apply({ type: "timer", name });
        const changed = outcome.changes.length > 0 || outcome.syncEffect.enqueued.length > 0;
        surface.perf.noteFrameTimer(name, changed);
      }
      surface.draw();
    }
    if (surface.animating) {
      surface.stepAnimations(performance.now());
    }
    updateAnimation();
  }

  function updateTimers(): void {
    const all = engine.timers();
    const intervals = new Map<string, { name: string; every: number }>();
    const frames: string[] = [];
    for (const timer of all) {
      if (timer.every === "frame") frames.push(timer.name);
      else intervals.set(timer.key, { name: timer.name, every: timer.every });
    }
    for (const prev of frameTimers) {
      if (!frames.includes(prev)) surface.perf.clearFrameTimer(prev);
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
    updateAnimation();
  }

  function handleLocalPointer(cursor: CursorPoint | null): void {
    if (!engine.presenceStore || !syncUrl) return;
    const delta = engine.presenceStore.setLocalCursor(cursor, Date.now());
    if (delta) {
      syncIpc.send({ type: "presence", seq: delta.seq, cursor: delta.cursor });
    }
  }

  function handleSyncEvent(event: SyncEvent): void {
    // An answer that was already on its way from the window's process when someone signed out.
    if ("clientGroupId" in event && event.clientGroupId !== undefined && event.clientGroupId !== engine.syncStore?.clientGroupId) return;
    switch (event.type) {
      case "pushed":
        apply({ type: "sync:pushed", response: event.response, clientId: event.clientId });
        return;
      case "pulled":
        apply({ type: "sync:pulled", response: event.response });
        return;
      case "status":
        apply({
          type: "sync:status",
          online: event.online,
          syncing: event.syncing,
          authRequired: event.authRequired,
          error: event.error,
        });
        return;
      case "presence:snapshot":
        apply({ type: "presence:snapshot", peers: event.peers });
        return;
      case "presence:update":
        apply({
          type: "presence:update",
          clientId: event.clientId,
          seq: event.seq,
          cursor: event.cursor,
          state: event.state,
          updatedAt: event.updatedAt,
        });
        return;
      case "presence:leave":
        apply({ type: "presence:leave", clientId: event.clientId });
        return;
    }
  }

  /** Always the same function, so that what a view returned can be used again. */
  const act = (name: string, input: any) => void apply({ type: "action", name, input, by: drive.isActing ? "agent" : "person" });
  const widgetAct = (widgetId: string, transition: string, input: any) => void apply({ type: "widget", id: widgetId, transition, input });
  const tidy = new Tidy();
  const surface = new Surface({
    metrics,
    width: window.width,
    height: window.height,
    design,
    isDark,
    animate: true,
    reducedMotion: macosReduceMotion(),
    onAnimating: () => updateAnimation(),
    state: state.surface as SurfaceState | undefined,
    render: () => engine.render(act, widgetAct),
    draw(shapes, page) {
      window.draw(shapes, page);
      tidy.soon();
    },
    copy: window.copy,
    onBackdropError: (error) => onDrawError("Error in a backdrop", error),
    onOpenUrl: (url) => {
      if (isSafeUrl(url)) window.openUrl?.(url);
    },
    onCursor: (cursor) => window.setCursor?.(cursor),
    onChooseFiles: (choice) => window.chooseFiles?.(choice),
    onTakeFiles: (active) => window.takeFiles?.(active),
    onShortcut: (combo) => engine.handleShortcut(combo, act),
    ...(hasCursors && {
      onPointer: handleLocalPointer,
      cursorThrottleMs: engine.syncSchema!.presence.cursorThrottleMs,
    }),
  });
  engine.setUi({
    copy: window.copy,
    openUrl: (url) => {
      if (isSafeUrl(url)) window.openUrl?.(url);
    },
    setTheme: (theme) => surface.setTheme(theme),
    get theme() {
      return surface.theme;
    },
    setPalette: (name, colors) => surface.setPalette(name, colors),
    focus: (label) => surface.askFocus(label),
  });
  engine.showLook();
  const drive = new Drive(engine, surface, (name, input) => void apply({ type: "action", name, input, by: "agent" }));

  // First draw validates the state before subscribing to events or network.
  let record: ReturnType<typeof startRecording> | undefined;
  surface.draw();
  isOpen = true;
  if (engine.presenceStore) surface.syncPeers(engine.presenceStore.rawPeers());

  const featureByName = new Map(app.features.map((f) => [f.feature, f]));
  const redactSnap = (snap: Snapshot): Snapshot => ({
    ...snap,
    state: Object.fromEntries(
      app.features
        .filter((f) => !f.definition.scoped)
        .map((f) => [f.feature, redactShapeValues(f.definition.state, snap.state[f.feature])]),
    ),
    ...(snap.scoped && {
      scoped: Object.fromEntries(
        Object.entries(snap.scoped).map(([k, v]) => {
          const base = k.includes(":") ? k.slice(0, k.indexOf(":")) : k;
          return [k, redactShapeValues(featureByName.get(base)?.definition.state, v)];
        }),
      ),
    }),
  });
  record = startRecording(recordingPath(id), from ? redactSnap(from) : undefined, () => redactSnap(engine.snapshot()), undefined, 100);
  window.setTitle(app.title);
  window.trackPointer?.(true);
  window.onEvent((event) => surface.handle(event));
  window.onFrame?.(tickFrame);
  syncIpc.onEvent(handleSyncEvent);

  // Configure window-process SyncTransport (keeps existing live WS/SSE open across hot swaps!).
  if (engine.syncStore && syncUrl) {
    const localPresence = engine.presenceStore?.localPayload();
    syncIpc.send({
      type: "configure",
      url: syncUrl,
      schemaHash: engine.syncStore.schema.schemaHash,
      clientGroupId: engine.syncStore.clientGroupId,
      clientId: engine.syncStore.clientId,
      cookie: engine.syncStore.cookie,
      scopes: engine.syncStore.scopes,
      presence: localPresence ? { cursor: localPresence.cursor, state: localPresence.state } : undefined,
      authRefreshPath: options.sync?.auth?.refreshPath,
      hasPresence: hasCursors || Object.keys(engine.syncSchema!.presence.state).length > 0,
      reconcile: engine.syncStore.buildRbsrMessage(),
    });
    // Immediately flush any pending offline mutations restored from SQLite outbox!
    pushPendingOutbox();
  }

  updateTimers();
  scheduleFeatureStateSave();
  const stopListening = driving ? listenForAgents(id, drive) : undefined;

  return () => {
    stopListening?.();
    if (animating) window.animate?.(false);
    window.trackPointer?.(false);
    clearInterval(fallbackFrame);
    surface.close();
    for (const { timer } of timers.values()) clearInterval(timer);
    tidy.stop();
    record?.close();
    flushFeatureState();
    storage.close();
    state.engine = engine.snapshot();
    state.surface = surface.state;
  };
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
