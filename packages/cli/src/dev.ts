// Fast, state-preserving HMR dev mode (`doomed dev` for desktop and `doomed dev --web` for browsers).
//
// Desktop:
// - Keeps the native OS window, zero-copy ShmHost, and SyncTransport alive while hot-swapping the
//   app child process directly under Bun (zero AOT compile, zero codesign).
// - Shadow-loads the new child before stopping the old one so syntax/import errors never disturb the
//   live window; runtime startup errors preserve `lastGoodState` and render an in-window error screen.
//
// Web:
// - Splits the Doomed runtime once into `doomed-runtime.js` + `doomed-jsx-runtime.js` via importmap,
//   then incrementally rebuilds only user app code (`app.js`) + `styles.css` in milliseconds.
// - Pushes SSE `update` / `error` events over `/__doomed_hmr`; the browser dynamically imports
//   `./app.js?v=N` and calls `handle.update(nextApp, nextDesign)` in place, keeping state, WebSockets,
//   and DOM input focus intact without page reloads.
import { existsSync, mkdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type { DoomedConfig } from "@doomed/protocol/config";
import { AppProcess, type AppProcessEvents } from "@doomed/window/app-process";
import { DRIVE, type AppContext, type Input } from "@doomed/window/messages";
import { createDesktopAuthStorage } from "@doomed/sync/storage/sqlite";
import { SyncTransport } from "@doomed/sync/transport";
import type { AppOptions } from "@doomed/ui/start";
import { backgroundOf } from "@doomed/protocol/tokens";
import type { Fonts } from "@doomed/protocol/tokens";
import { designCss, withoutFonts } from "@doomed/web";
import { withFontData } from "./fonts";
import { openWindow, type AppWindow, type Shape, type Size, type SoundState } from "@doomed/window";
import { ShmHost, type ShmInfo } from "@doomed/window/shm";
import { outputPath, type Project } from "./project";
import { watchProject, type WatchChange } from "./watch";
import { webShmStubPlugin } from "./web";

const DEV_CHILD = join(import.meta.dir, "dev-child.ts");

function resolveDoomedExperimentalEntry(): string {
  try {
    return Bun.resolveSync("doomed/experimental", import.meta.dir);
  } catch {
    return resolve(import.meta.dir, "../../doomed/src/experimental.ts");
  }
}

function resolveDoomedEntry(): string {
  try {
    return Bun.resolveSync("doomed", import.meta.dir);
  } catch {
    return resolve(import.meta.dir, "../../doomed/src/index.ts");
  }
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

let configNonce = 0;

/** Reloads `doomed.config.ts` bypassing Bun's module cache so design/title/sync edits apply live. */
export async function reloadProject(directory: string): Promise<Project> {
  const dir = resolve(directory);
  const file = resolve(dir, "doomed.config.ts");
  if (!existsSync(file)) throw new Error(`There is no doomed.config.ts in ${dir}`);
  const url = pathToFileURL(file);
  url.searchParams.set("doomed_dev", `${Date.now()}-${++configNonce}`);
  const { default: config } = (await import(url.href)) as { default: DoomedConfig };
  return { directory: dir, config: await withFontData(config, dir) };
}

function formatError(error: unknown): string {
  if (error instanceof Error) return error.message || String(error);
  return String(error);
}

/** Renders a legible in-window error screen when a dev child fails during startup or crashes. */
export function renderDevErrorShapes(message: string, size: Size): Shape[] {
  const width = Math.max(320, size.width);
  const height = Math.max(200, size.height);
  const pad = 24;
  const maxChars = Math.max(28, Math.floor((width - pad * 2) / 8));
  const rawLines = message.replace(/\r\n/g, "\n").split("\n").filter((l) => l.trim().length > 0);
  const wrapped: string[] = [];
  for (const raw of rawLines) {
    let line = raw;
    while (line.length > maxChars && wrapped.length < 18) {
      wrapped.push(line.slice(0, maxChars));
      line = line.slice(maxChars);
    }
    if (wrapped.length < 18) wrapped.push(line);
  }
  if (wrapped.length === 0) wrapped.push("Unknown error");

  const shapes: Shape[] = [
    { x: 0, y: 0, width, height, color: 0x161215 },
    { x: 0, y: 0, width, height: 56, color: 0x7f1d1d },
    { x: pad, y: 17, text: "Doomed Dev — Reload Error", size: 18, bold: true, color: 0xffffff, width: width - pad * 2, height: 24 },
  ];

  let y = 78;
  for (const line of wrapped) {
    shapes.push({ x: pad, y, text: line, size: 13, bold: false, mono: true, color: 0xfecaca, width: width - pad * 2, height: 20 });
    y += 20;
    if (y > height - 54) break;
  }

  shapes.push({
    x: pad,
    y: Math.max(y + 16, height - 38),
    text: "Fix the error and save to hot-swap (previous state preserved).",
    size: 13,
    bold: false,
    color: 0xa1a1aa,
    width: width - pad * 2,
    height: 20,
  });
  return shapes;
}

export interface DevReloadResult {
  ok: boolean;
  version: number;
  durationMs: number;
  statePreserved: boolean;
  preservedPrevious?: boolean;
  error?: string;
}

export interface DevHostEvents extends Omit<AppProcessEvents, "onError" | "onExit"> {
  size(): Size;
  onReload?(result: DevReloadResult): void;
  onAppError?(error: string): void;
}

export interface DevHostOptions {
  shm?: ShmInfo;
  /** Suppress forwarding child stderr directly to parent `process.stderr` (useful in tests). */
  quietStderr?: boolean;
  /** Additional env vars passed to the child process. */
  env?: Record<string, string | undefined>;
}

/**
 * Desktop HMR supervisor: keeps the native window, ShmHost, and SyncTransport alive across instant
 * Bun child-process hot-swaps while preserving `{ engine, surface }` state and surviving broken saves.
 */
export class DevHost {
  private project: Project;
  private process: AppProcess | undefined;
  private lastGoodState: AppContext["state"] = {};
  private waiting: Input[] | undefined;
  private version = 0;
  private closed = false;
  private title: string;
  private reloadInFlight = false;
  private pendingReload: { resetState: boolean; configChanged: boolean } | undefined;
  private queue = Promise.resolve();

  constructor(
    project: Project,
    private readonly events: DevHostEvents,
    private readonly options: DevHostOptions = {},
  ) {
    this.project = project;
    this.title = project.config.name;
  }

  /** Boots the initial app process. If initial code has a syntax/start error, draws an error screen and waits for saves. */
  async start(): Promise<DevReloadResult> {
    return this.performReload({ resetState: false, configChanged: false, initial: true });
  }

  /** Triggers a serialized, state-preserving hot-swap. Coalesces rapid file saves while a swap is in flight. */
  reload(opts: { resetState?: boolean; configChanged?: boolean } = {}): Promise<DevReloadResult> {
    if (this.closed) {
      return Promise.resolve({ ok: false, version: this.version, durationMs: 0, statePreserved: false, error: "DevHost is closed" });
    }
    if (this.reloadInFlight) {
      this.pendingReload = {
        resetState: Boolean(this.pendingReload?.resetState || opts.resetState),
        configChanged: Boolean(this.pendingReload?.configChanged || opts.configChanged),
      };
      return new Promise<DevReloadResult>((resolveResult) => {
        this.queue = this.queue.then(() => {
          resolveResult({ ok: true, version: this.version, durationMs: 0, statePreserved: !opts.resetState });
        });
      });
    }
    const resultPromise = Promise.withResolvers<DevReloadResult>();
    this.queue = this.queue.then(async () => {
      const res = await this.runWithCoalescing({ resetState: Boolean(opts.resetState), configChanged: Boolean(opts.configChanged) });
      resultPromise.resolve(res);
    });
    return resultPromise.promise;
  }

  private async runWithCoalescing(initialOpts: { resetState: boolean; configChanged: boolean }): Promise<DevReloadResult> {
    this.reloadInFlight = true;
    try {
      let result = await this.performReload(initialOpts);
      while (this.pendingReload && !this.closed) {
        const nextOpts = this.pendingReload;
        this.pendingReload = undefined;
        result = await this.performReload(nextOpts);
      }
      return result;
    } finally {
      this.reloadInFlight = false;
    }
  }

  /** Forwards a UI or sync event to the active app process (or buffers it during the handoff window). */
  input(input: Input): void {
    if (this.closed) return;
    if (this.waiting) this.waiting.push(input);
    else this.process?.input(input);
  }

  /** Forwards a display refresh tick to the active app process. */
  frame(): void {
    if (!this.closed && !this.waiting) this.process?.frame();
  }

  /** Stops the active app process cleanly and captures final state. */
  async close(): Promise<void> {
    this.closed = true;
    this.pendingReload = undefined;
    const active = this.process;
    this.process = undefined;
    this.waiting = undefined;
    if (active) {
      const state = await active.stop();
      if (state) this.lastGoodState = state;
    }
  }

  private spawnChild(project: Project, version: number): AppProcess {
    const { config, directory } = project;
    const entryPath = resolve(directory, config.entry);
    const appOptions: AppOptions = {
      id: config.id,
      version,
      server: config.server,
      sync: config.sync,
      design: config.design,
      channel: "dev",
      experimental: config.experimental,
    };

    let proc!: AppProcess;
    proc = new AppProcess(
      [process.execPath, DEV_CHILD],
      {
        onDraw: (shapes, page) => {
          if (this.process === proc) this.events.onDraw(shapes, page);
        },
        onAnimate: (active) => {
          if (this.process === proc) this.events.onAnimate?.(active);
        },
        onTrackPointer: (active) => {
          if (this.process === proc) this.events.onTrackPointer?.(active);
        },
        onCopy: (text) => {
          if (this.process === proc) this.events.onCopy(text);
        },
        onCursor: (cursor) => {
          if (this.process === proc) this.events.onCursor?.(cursor);
        },
        onFonts: (fonts) => {
          if (this.process === proc) this.events.onFonts?.(fonts);
        },
        onSounds: (sounds) => {
          if (this.process === proc) this.events.onSounds?.(sounds);
        },
        onOpenUrl: (url) => {
          if (this.process === proc) this.events.onOpenUrl?.(url);
        },
        onChooseFiles: (choice) => {
          if (this.process === proc) this.events.onChooseFiles?.(choice);
        },
        onTakeFiles: (active) => {
          if (this.process === proc) this.events.onTakeFiles?.(active);
        },
        onSync: (command) => {
          if (this.process === proc) this.events.onSync(command);
        },
        onTitle: (nextTitle) => {
          if (this.process !== proc) return;
          this.title = nextTitle;
          this.events.onTitle(nextTitle);
        },
        onError: (error) => {
          if (this.process !== proc) return;
          this.events.onAppError?.(error);
        },
        onExit: (code) => {
          if (this.closed || this.process !== proc) return;
          this.process = undefined;
          this.events.onAnimate?.(false);
          void proc.readStderr().then((stderr) => {
            const msg = stderr || `App process exited unexpectedly with code ${code}`;
            this.events.onAppError?.(msg);
            this.showErrorOverlay(msg);
          });
        },
      },
      {
        cwd: directory,
        env: {
          [DRIVE]: "1",
          DOOMED_DEV_ENTRY: entryPath,
          DOOMED_DEV_OPTIONS: JSON.stringify(appOptions),
          ...this.options.env,
        },
        quietStderr: this.options.quietStderr,
        onStderr: () => {},
      },
    );
    return proc;
  }

  private showErrorOverlay(message: string): void {
    const size = this.events.size();
    this.events.onTitle(`${this.title} (Reload error)`);
    this.events.onDraw(renderDevErrorShapes(message, size), {
      height: size.height,
      from: 0,
      to: size.height,
      position: 0,
      jump: true,
      background: 0x161215,
    });
  }

  private async performReload(opts: { resetState: boolean; configChanged: boolean; initial?: boolean }): Promise<DevReloadResult> {
    const t0 = performance.now();
    const nextVersion = ++this.version;
    const previous = this.process;

    let nextProject = this.project;
    if (opts.configChanged) {
      try {
        nextProject = await reloadProject(this.project.directory);
      } catch (error) {
        const message = `doomed.config.ts error: ${formatError(error)}`;
        const result: DevReloadResult = {
          ok: false,
          version: nextVersion,
          durationMs: Math.round(performance.now() - t0),
          statePreserved: true,
          preservedPrevious: Boolean(previous),
          error: message,
        };
        if (previous) this.events.onTitle(`${this.title} (Reload error)`);
        else this.showErrorOverlay(message);
        this.events.onReload?.(result);
        return result;
      }
    }

    // Phase 1: Shadow-load the new Bun child BEFORE stopping the currently running app.
    const next = this.spawnChild(nextProject, nextVersion);
    try {
      await next.load();
    } catch (error) {
      const stderr = await next.readStderr();
      next.kill();
      const message = stderr || formatError(error);
      const result: DevReloadResult = {
        ok: false,
        version: nextVersion,
        durationMs: Math.round(performance.now() - t0),
        statePreserved: true,
        preservedPrevious: Boolean(previous),
        error: message,
      };
      if (previous) {
        this.events.onTitle(`${this.title} (Reload error)`);
      } else {
        this.showErrorOverlay(message);
      }
      this.events.onReload?.(result);
      return result;
    }

    if (this.closed) {
      next.kill();
      return { ok: false, version: nextVersion, durationMs: Math.round(performance.now() - t0), statePreserved: false, error: "Closed" };
    }

    // Phase 2: Capture live state from the previous child and hand it to the pre-loaded child.
    this.waiting = [];
    this.events.onAnimate?.(false);
    if (previous) {
      const captured = await previous.stop();
      if (captured !== undefined) this.lastGoodState = captured;
    }

    const startState: AppContext["state"] = opts.resetState ? {} : structuredClone(this.lastGoodState);
    if (opts.resetState) this.lastGoodState = {};

    this.project = nextProject;
    this.title = nextProject.config.name;
    this.process = next;

    try {
      const started = next.start(startState, this.events.size(), true, this.options.shm);
      const buffered = this.waiting ?? [];
      this.waiting = undefined;
      for (const item of buffered) next.input(item);
      await started;

      this.events.onTitle(this.title);
      const result: DevReloadResult = {
        ok: true,
        version: nextVersion,
        durationMs: Math.round(performance.now() - t0),
        statePreserved: !opts.initial && !opts.resetState && Object.keys(startState).length > 0,
      };
      this.events.onReload?.(result);
      return result;
    } catch (error) {
      const stderr = await next.readStderr();
      next.kill();
      if (this.process === next) this.process = undefined;
      this.waiting = undefined;
      const message = formatError(error) || stderr || "App failed to start";
      this.showErrorOverlay(message);
      const result: DevReloadResult = {
        ok: false,
        version: nextVersion,
        durationMs: Math.round(performance.now() - t0),
        statePreserved: Object.keys(this.lastGoodState).length > 0,
        preservedPrevious: false,
        error: message,
      };
      this.events.onReload?.(result);
      return result;
    }
  }
}

/** Runs a Doomed desktop app in fast HMR dev mode (`doomed dev`). */
export async function devDesktop(project: Project): Promise<void> {
  const { config } = project;
  const { background, ...size } = config.window;
  const windowOptions = {
    title: config.name,
    ...size,
    background: background === undefined ? backgroundOf(config.design) : { light: background, dark: background },
    ...(config.design?.glass && { glass: true }),
  };

  let window: AppWindow | undefined;
  let early: Parameters<AppWindow["draw"]> | undefined;
  let animating = false;
  let trackingPointer = false;
  let showing = false;
  let title = config.name;
  let fonts: Fonts | undefined;
  let sounds: SoundState[] | undefined;
  const shm = ShmHost.create();
  const syncTransport = new SyncTransport(
    (event) => host.input({ type: "sync", event }),
    createDesktopAuthStorage(config.id, { keychain: config.macos?.keychain, isDev: true }),
  );

  const host = new DevHost(
    project,
    {
      size: () => window?.size() ?? { width: size.width, height: size.height },
      onDraw: (shapes, page) => (window && showing ? window.draw(shapes, page) : void (early = [shapes, page])),
      onAnimate: (active) => {
        animating = active;
        window?.animate(active);
      },
      onTrackPointer: (active) => {
        trackingPointer = active;
        window?.trackPointer?.(active);
      },
      onCopy: (text) => window?.copy(text),
      onCursor: (cursor) => window?.setCursor?.(cursor),
      onOpenUrl: (url) => window?.openUrl?.(url),
      onChooseFiles: (choice) => window?.chooseFiles?.(choice),
      onTakeFiles: (active) => window?.takeFiles?.(active),
      onFonts: (own) => {
        fonts = own;
        window?.setFonts?.(own);
      },
      onSounds: (playing) => {
        sounds = playing;
        window?.setSounds?.(playing);
      },
      onSync: (command) => syncTransport.handle(command),
      onTitle: (nextTitle) => {
        title = nextTitle;
        window?.setTitle(nextTitle);
      },
      onAppError: (error) => {
        console.error(`[doomed dev] Runtime error: ${error}`);
      },
      onReload: (res) => {
        if (res.ok) {
          const note = res.version === 1 ? "Started" : res.statePreserved ? "Hot-swapped (state preserved)" : "Hot-swapped";
          console.log(`[doomed dev] ${note} in ${res.durationMs}ms`);
        } else {
          const kept = res.preservedPrevious ? " (kept previous version)" : " (waiting for fix; state preserved)";
          console.error(`[doomed dev] Reload failed${kept}:\n${res.error}`);
        }
      },
    },
    { shm: shm?.info },
  );

  const started = host.start();
  window = await openWindow(windowOptions, (event) => host.input({ type: "event", event }), () => host.frame(), shm);
  window.setTitle(title);
  if (fonts) window.setFonts?.(fonts);
  if (sounds) window.setSounds?.(sounds);
  if (animating) window.animate(true);
  if (trackingPointer) window.trackPointer?.(true);
  const actual = window.size();
  if (actual.width !== size.width || actual.height !== size.height) {
    host.input({ type: "event", event: { type: "resize", width: actual.width, height: actual.height } });
    await started;
    await Bun.sleep(50);
  }
  showing = true;
  if (early) window.draw(...early);
  await started;

  const stopWatching = watchProject(project.directory, (change: WatchChange) => {
    console.log(`[doomed dev] Changed: ${change.files.join(", ")}`);
    void host.reload({ configChanged: change.configChanged });
  });

  console.log(`[doomed dev] Watching ${project.directory} — save any file to hot-swap`);
  const onSignal = () => {
    stopWatching();
    syncTransport.close();
    void host.close().finally(() => {
      shm?.close();
      process.exit(0);
    });
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);

  try {
    await window.run();
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    stopWatching();
    syncTransport.close();
    await host.close();
    shm?.close();
  }
}

// ============================================================================
// Web State-Preserving HMR Dev Server (`doomed dev --web`)
// ============================================================================

export interface WebDevServerOptions {
  outDir?: string;
  port?: number;
  host?: string;
  watch?: boolean;
  debounceMs?: number;
  onBuild?(event: { ok: boolean; version: number; ms: number; files?: string[]; error?: string }): void;
}

export interface WebDevServer {
  url: string;
  outDir: string;
  readonly version: number;
  rebuild(change?: WatchChange): Promise<{ ok: boolean; version: number; ms: number; error?: string }>;
  stop(): void;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function formatBuildLogs(logs: Array<{ message?: string; position?: { file?: string; line?: number; column?: number } | null }>): string {
  if (logs.length === 0) return "Web bundle failed to compile";
  return logs
    .map((l) => {
      const loc = l.position?.file ? `${l.position.file}:${l.position.line ?? 1}:${l.position.column ?? 1} — ` : "";
      return `${loc}${l.message ?? String(l)}`;
    })
    .join("\n");
}

function renderDevHtml(config: DoomedConfig, initialVersion: number): string {
  const boot = JSON.stringify({
    design: withoutFonts(config.design),
    server: config.server,
    sync: config.sync,
    storageKey: config.id,
    syncUrl: true,
    webMcp: config.webMcp !== false,
  });
  const flagsSetup =
    config.experimental !== undefined
      ? `configureFlags({ channel: "dev", config: ${JSON.stringify(config.experimental)} });`
      : "";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(config.name)}</title>
  <link id="doomed-styles" rel="stylesheet" href="./styles.css?v=${initialVersion}" />
  <script type="importmap">
  {
    "imports": {
      "doomed": "./doomed-runtime.js",
      "doomed/experimental": "./doomed-experimental.js",
      "doomed/jsx-runtime": "./doomed-jsx-runtime.js",
      "doomed/jsx-dev-runtime": "./doomed-jsx-runtime.js"
    }
  }
  </script>
</head>
<body>
  <div id="app"></div>
  <script type="module">
    import { configureFlags, mountWebApp } from "doomed";

    ${flagsSetup}
    const boot = ${boot};
    const root = document.getElementById("app");
    if (!root) throw new Error("Missing #app mount root");

    function showError(message) {
      let box = document.getElementById("doomed-hmr-error");
      if (!box) {
        box = document.createElement("div");
        box.id = "doomed-hmr-error";
        Object.assign(box.style, {
          position: "fixed",
          left: "16px",
          right: "16px",
          bottom: "16px",
          zIndex: "2147483647",
          background: "#1c1315",
          color: "#fecaca",
          border: "1px solid #dc2626",
          borderRadius: "10px",
          padding: "14px 16px",
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          fontSize: "13px",
          lineHeight: "1.45",
          boxShadow: "0 12px 32px rgba(0,0,0,0.45)",
          maxHeight: "45vh",
          overflow: "auto",
          whiteSpace: "pre-wrap",
        });
        document.body.appendChild(box);
      }
      box.textContent = "Doomed HMR Error\\n\\n" + String(message || "Unknown error");
    }

    function clearError() {
      document.getElementById("doomed-hmr-error")?.remove();
    }

    function swapStyles(version) {
      const oldLink = document.getElementById("doomed-styles");
      const next = document.createElement("link");
      next.rel = "stylesheet";
      next.href = "./styles.css?v=" + version;
      next.onload = () => {
        oldLink?.remove();
        next.id = "doomed-styles";
      };
      document.head.appendChild(next);
    }

    let handle = null;
    async function loadVersion(version, nextDesign) {
      const mod = await import("./app.js?v=" + version);
      const def = mod.default;
      if (!def || typeof def !== "object" || !("features" in def) || !("view" in def)) {
        throw new Error("doomed dev --web requires a default export created with app({ title, features, view })");
      }
      if (!handle) {
        handle = mountWebApp(def, { root, ...boot });
      } else {
        handle.update(def, nextDesign);
      }
      clearError();
    }

    try {
      await loadVersion(${initialVersion});
    } catch (err) {
      showError(err?.stack || err?.message || String(err));
    }

    const es = new EventSource("/__doomed_hmr");
    es.addEventListener("update", async (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.cssChanged) swapStyles(data.version);
        await loadVersion(data.version, data.design);
        console.debug("[doomed hmr] hot-swapped v" + data.version + " in " + data.ms + "ms");
      } catch (err) {
        console.error("[doomed hmr] hot-swap failed:", err);
        showError(err?.stack || err?.message || String(err));
      }
    });
    es.addEventListener("build-error", (ev) => {
      try {
        const data = JSON.parse(ev.data);
        showError(data.message);
      } catch {}
    });
  </script>
</body>
</html>
`;
}

async function buildWebDevRuntime(outDir: string): Promise<void> {
  const entriesDir = join(outDir, ".entries");
  mkdirSync(entriesDir, { recursive: true });
  const runtimeEntry = join(entriesDir, "doomed-runtime.ts");
  const experimentalEntry = join(entriesDir, "doomed-experimental.ts");
  const jsxEntry = join(entriesDir, "doomed-jsx-runtime.ts");

  await Bun.write(
    runtimeEntry,
    `export * from ${JSON.stringify(resolveDoomedEntry())};\nexport { mountWebApp, designCss } from ${JSON.stringify(Bun.resolveSync("@doomed/web", import.meta.dir))};\n`,
  );
  await Bun.write(experimentalEntry, `export * from ${JSON.stringify(resolveDoomedExperimentalEntry())};\n`);
  await Bun.write(jsxEntry, `export * from ${JSON.stringify(Bun.resolveSync("@doomed/ui/jsx-runtime", import.meta.dir))};\n`);

  const result = await Bun.build({
    entrypoints: [runtimeEntry, experimentalEntry, jsxEntry],
    outdir: outDir,
    naming: "[name].[ext]",
    target: "browser",
    splitting: true,
    minify: false,
    define: {
      __DOOMED_STRIP_CHECKS__: "false",
      __DOOMED_CHANNEL__: JSON.stringify("dev"),
    },
    plugins: [webShmStubPlugin],
    throw: false,
  });
  rmSync(entriesDir, { recursive: true, force: true });
  if (!result.success) {
    throw new Error(`Failed to build Doomed web dev runtime:\n${formatBuildLogs(result.logs as any)}`);
  }
}

async function buildWebDevApp(project: Project, outDir: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const { config, directory } = project;
  const tsconfig = join(directory, "tsconfig.json");
  const entry = resolve(directory, config.entry);

  const result = await Bun.build({
    entrypoints: [entry],
    outdir: outDir,
    naming: "app.js",
    target: "browser",
    minify: false,
    sourcemap: "inline",
    tsconfig: existsSync(tsconfig) ? tsconfig : undefined,
    external: ["doomed", "doomed/experimental", "doomed/jsx-runtime", "doomed/jsx-dev-runtime"],
    define: {
      __DOOMED_STRIP_CHECKS__: "false",
      __DOOMED_CHANNEL__: JSON.stringify("dev"),
    },
    plugins: [webShmStubPlugin],
    throw: false,
  });

  if (!result.success) {
    return { ok: false, error: formatBuildLogs(result.logs as any) };
  }
  return { ok: true };
}

const sseEncoder = new TextEncoder();
const sseEvent = (name: string, payload: unknown) => sseEncoder.encode(`event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`);
const sseHeartbeat = sseEncoder.encode(": keepalive\n\n");

/** Starts a state-preserving Web HMR dev server with shared runtime split and `/__doomed_hmr` SSE updates. */
export async function startWebDevServer(initialProject: Project, options: WebDevServerOptions = {}): Promise<WebDevServer> {
  let project = initialProject;
  const outDir = resolve(project.directory, options.outDir ?? outputPath(project, "web-dev"));
  mkdirSync(outDir, { recursive: true });

  await buildWebDevRuntime(outDir);

  let version = 1;
  let lastCss = designCss(project.config.design);
  let lastError: string | null = null;
  await Bun.write(join(outDir, "styles.css"), lastCss);
  await Bun.write(join(outDir, "index.html"), renderDevHtml(project.config, version));

  const initialBuild = await buildWebDevApp(project, outDir);
  if (!initialBuild.ok) {
    lastError = initialBuild.error;
    // Write a stub module so initial page load connects to EventSource and receives the error overlay cleanly.
    await Bun.write(join(outDir, "app.js"), `throw new Error(${JSON.stringify(initialBuild.error)});\n`);
  }

  const clients = new Set<ReadableStreamDefaultController<Uint8Array>>();
  const broadcast = (eventName: string, data: unknown) => {
    const chunk = sseEvent(eventName, data);
    for (const controller of [...clients]) {
      try {
        controller.enqueue(chunk);
      } catch {
        clients.delete(controller);
      }
    }
  };

  let buildQueue = Promise.resolve();
  const rebuild = (change?: WatchChange): Promise<{ ok: boolean; version: number; ms: number; error?: string }> => {
    const result = Promise.withResolvers<{ ok: boolean; version: number; ms: number; error?: string }>();
    buildQueue = buildQueue.then(async () => {
      const t0 = performance.now();
      let cssChanged = false;
      if (change?.configChanged) {
        try {
          project = await reloadProject(project.directory);
          const nextCss = designCss(project.config.design);
          if (nextCss !== lastCss) {
            lastCss = nextCss;
            cssChanged = true;
            await Bun.write(join(outDir, "styles.css"), nextCss);
          }
          await Bun.write(join(outDir, "index.html"), renderDevHtml(project.config, version + 1));
        } catch (err) {
          const message = `doomed.config.ts error: ${formatError(err)}`;
          const ms = Math.round(performance.now() - t0);
          lastError = message;
          broadcast("build-error", { message });
          options.onBuild?.({ ok: false, version, ms, files: change?.files, error: message });
          result.resolve({ ok: false, version, ms, error: message });
          return;
        }
      }

      const built = await buildWebDevApp(project, outDir);
      const ms = Math.round(performance.now() - t0);
      if (!built.ok) {
        lastError = built.error;
        broadcast("build-error", { message: built.error });
        options.onBuild?.({ ok: false, version, ms, files: change?.files, error: built.error });
        result.resolve({ ok: false, version, ms, error: built.error });
        return;
      }

      version++;
      lastError = null;
      await Bun.write(join(outDir, "index.html"), renderDevHtml(project.config, version));
      broadcast("update", {
        version,
        files: change?.files ?? [],
        cssChanged,
        design: change?.configChanged ? withoutFonts(project.config.design) : undefined,
        ms,
      });
      options.onBuild?.({ ok: true, version, ms, files: change?.files });
      result.resolve({ ok: true, version, ms });
    });
    return result.promise;
  };

  const heartbeat = setInterval(() => {
    for (const controller of [...clients]) {
      try {
        controller.enqueue(sseHeartbeat);
      } catch {
        clients.delete(controller);
      }
    }
  }, 15_000);
  (heartbeat as any).unref?.();

  const root = realpathSync(outDir);
  const rootPrefix = root.endsWith(sep) ? root : `${root}${sep}`;
  const server = Bun.serve({
    port: options.port ?? 3000,
    hostname: options.host ?? "127.0.0.1",
    idleTimeout: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/__doomed_hmr") {
        let ctrl: ReadableStreamDefaultController<Uint8Array> | undefined;
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            ctrl = controller;
            clients.add(controller);
            controller.enqueue(sseEvent("ready", { version }));
            if (lastError) controller.enqueue(sseEvent("build-error", { message: lastError }));
          },
          cancel() {
            if (ctrl) clients.delete(ctrl);
          },
        });
        return new Response(body, {
          headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-store",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
          },
        });
      }

      let pathname: string;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        return new Response("Bad request", { status: 400 });
      }
      if (pathname.includes("\0")) return new Response("Not found", { status: 404 });
      const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const target = resolve(root, relative);
      if (target !== root && !target.startsWith(rootPrefix)) return new Response("Not found", { status: 404 });
      if (!existsSync(target)) return new Response("Not found", { status: 404 });
      let realTarget: string;
      try {
        realTarget = realpathSync(target);
      } catch {
        return new Response("Not found", { status: 404 });
      }
      if (!realTarget.startsWith(rootPrefix) || !statSync(realTarget).isFile()) {
        return new Response("Not found", { status: 404 });
      }
      return new Response(Bun.file(realTarget), {
        headers: {
          "content-type": MIME[extname(realTarget)] ?? "application/octet-stream",
          "cache-control": "no-store",
        },
      });
    },
  });

  const stopWatch =
    options.watch === false
      ? () => {}
      : watchProject(
          project.directory,
          (change) => {
            void rebuild(change);
          },
          { debounceMs: options.debounceMs },
        );

  return {
    url: server.url.toString(),
    outDir,
    get version() {
      return version;
    },
    rebuild,
    stop() {
      stopWatch();
      clearInterval(heartbeat);
      for (const ctrl of [...clients]) {
        try {
          ctrl.close();
        } catch {}
      }
      clients.clear();
      server.stop(true);
    },
  };
}

/** CLI handler for `doomed dev --web [--port 3000] [--host 127.0.0.1]`. */
export async function devWeb(project: Project, options: { out?: string; port?: number; host?: string } = {}): Promise<void> {
  const srv = await startWebDevServer(project, {
    outDir: options.out,
    port: options.port ?? 3000,
    host: options.host ?? "127.0.0.1",
    onBuild: (ev) => {
      if (ev.ok) {
        const who = ev.files?.length ? ` (${ev.files.join(", ")})` : "";
        console.log(`[doomed dev --web] Hot-swapped v${ev.version} in ${ev.ms}ms${who}`);
      } else {
        console.error(`[doomed dev --web] Build failed:\n${ev.error}`);
      }
    },
  });
  console.log(`[doomed dev --web] Serving with HMR at ${srv.url}`);
  console.log(`[doomed dev --web] Watching ${project.directory} — save any file to hot-swap`);
  const onSignal = () => {
    srv.stop();
    process.exit(0);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  await new Promise(() => {});
}
