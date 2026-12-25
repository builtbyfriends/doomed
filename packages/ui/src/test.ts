// Deterministic app tests (including offline, optimistic rollback, live cursors, and multi-client convergence).
// `doomed test` runs them in milliseconds with zero sockets or real clocks.
import type { CursorPoint } from "@doomed/protocol/sync";
import { flagEnabled } from "@doomed/protocol/flags";
import type { SyncServer } from "@doomed/sync/server";
import { estimatedMetrics } from "@doomed/window/text";
import { auditFrame, auditMotion, formatAudit, type AuditFinding, type AuditOptions, type MotionAuditOptions } from "./inspect/audit";
import { checkPattern, type PatternName } from "./inspect/conformance";
import type { Engine, Outcome, Snapshot } from "./engine";
import type { App, Element, Point } from "./feature";
import { toText } from "./screen";
import { Simulation } from "./inspect/simulation";
import { isSafeUrl, Surface } from "./surface";
import { type Colors, type Design, paletteNameOf } from "@doomed/protocol/tokens";
import type { ChosenFile, FileChoice } from "@doomed/window";

export interface BudgetLimits {
  /** Maximum allowed total time in ms for the measured block + headless layout/draw pass. */
  maxFrameMs?: number;
  /** Maximum allowed shapes emitted by the resulting frame. */
  maxShapes?: number;
  /** Maximum allowed layout rebuilds during the block. */
  maxLayoutRebuilds?: number;
  /** Viewport width used for layout measurement (default 800). */
  width?: number;
  /** Viewport height used for layout measurement (default 600). */
  height?: number;
}

/** A file that a test gives to the app. */
export type TestFile = Pick<ChosenFile, "name" | "size"> & Partial<ChosenFile>;

/** Every step is done when it returns. A check that fails also fails the test. */
export class AppTest {
  /** Every pushed mutation name so far. */
  readonly pushed: string[] = [];
  /** Values copied via `context.ui.copy()`. */
  readonly clipboard: string[] = [];
  /** Validated external URLs opened via `context.ui.openUrl()` or `<Link>`. */
  readonly openedUrls: string[] = [];
  /** Active theme preference updated by `context.ui.setTheme()`. */
  theme: "system" | "light" | "dark" = "system";
  /** The palettes that `context.ui.setPalette()` changed. */
  readonly palettes: Record<string, Colors> = {};
  /** Last control label requested via `context.ui.focus()`. */
  focusedLabel: string | undefined;
  pullCount = 0;
  private readonly sharedServer: SyncServer | undefined;
  private simulation: Simulation;
  private readonly siblings: AppTest[] = [];
  private surface: Surface | undefined;
  /** The design of the app, for the screens that tests lay out. */
  private readonly design: Design | undefined;
  private readonly autoAudit: boolean;

  constructor(
    private readonly app: App<any>,
    createServerOrShared?: (() => SyncServer | undefined) | SyncServer,
    options: { online?: boolean; paused?: boolean; initialPresence?: Record<string, any>; design?: Design; autoAudit?: boolean } = {},
  ) {
    this.design = options.design;
    this.autoAudit = options.autoAudit ?? flagEnabled("viewport_bounded_overlays");
    this.sharedServer = typeof createServerOrShared === "function" ? createServerOrShared() : createServerOrShared;
    this.simulation = this.start(undefined, options);
    this.simulation.settle();
  }

  private checkAutoAudit(): void {
    if (!this.autoAudit) return;
    this.audit({ checkLayoutShift: false });
  }

  private start(
    from?: Snapshot,
    options: { online?: boolean; paused?: boolean; initialPresence?: Record<string, any> } = {},
  ): Simulation {
    let seed = 0;
    this.surface = undefined;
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
    const self = this;
    simulation.engine.setUi({
      copy: (text) => self.clipboard.push(text),
      openUrl: (url) => {
        if (isSafeUrl(url)) self.openedUrls.push(url);
      },
      setTheme: (theme) => {
        self.theme = theme;
      },
      get theme() {
        return self.theme;
      },
      setPalette: (name, colors) => {
        self.palettes[paletteNameOf(name)!] = colors;
      },
      focus: (label) => {
        self.focusedLabel = label;
        self.surface?.askFocus(label);
      },
    });
    simulation.engine.showLook();
    return simulation;
  }

  private verify({ failedChecks, error }: Outcome): void {
    if (failedChecks[0]) throw new Error(`Check failed: ${failedChecks[0]}`);
    if (error) throw new Error(error);
  }

  /** Underlying deterministic Engine instance (for state, snapshot, and replay assertions). */
  get engine(): Engine {
    return this.simulation.engine;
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
    const peer = new AppTest(this.app, srv, { initialPresence, design: this.design });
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
    this.checkAutoAudit();
  }
  type(label: string, text: string, where?: { in?: string; nth?: number }): void {
    this.simulation.use(label, "Input", (props) => props.onChange(text), where && { within: where.in, nth: where.nth });
    this.checkAutoAudit();
  }
  /** Draws one line in a `Canvas`. Each x is followed by its y. */
  draw(label: string, points: number[], where?: { in?: string; nth?: number }): void {
    this.simulation.draw(label, [points], where && { within: where.in, nth: where.nth });
    this.checkAutoAudit();
  }
  /** Presses Enter in an input. */
  submit(label: string, where?: { in?: string; nth?: number }): void {
    this.simulation.use(label, "Input", (props) => props.onSubmit?.(), where && { within: where.in, nth: where.nth });
    this.checkAutoAudit();
  }
  choose(label: string, value: string, where?: { in?: string; nth?: number }): void {
    this.simulation.choose(label, value, where && { within: where.in, nth: where.nth });
    this.checkAutoAudit();
  }
  /** Fires a feature-registered keyboard shortcut (e.g. `"mod+n"`, `"mod+k"`). */
  shortcut(combo: string): boolean {
    return this.simulation.shortcut(combo);
  }
  /** Fires a feature action directly by name (e.g. `t.do("router.push", { path: "/admin" })`). */
  do(name: string, input: any = {}): void {
    this.simulation.act(name, input);
  }
  /** Fires a transition on a `defineInteraction` widget instance (e.g. `t.interact("combo-picker:fruit", "toggle")`). */
  interact(id: string, transition: string, input: any = {}): void {
    this.simulation.interact(id, transition, input);
  }
  /** Reads the serializable state snapshot of a `defineInteraction` widget instance. */
  widgetState(id: string): Record<string, any> | undefined {
    return this.simulation.engine.widgetState(id);
  }
  /** Reads the serializable state snapshot of a mounted `scoped: true` feature instance (e.g. `"editor:doc-1"`). */
  scopedState(id: string): Record<string, any> | undefined {
    return this.simulation.engine.scopedState(id);
  }
  /** Evaluates and returns a feature's (or scoped instance's) memoized `derived` values. */
  derivedOf(targetKey: string): Record<string, any> {
    return this.simulation.engine.derivedOf(targetKey);
  }

  // ---- Real pointer and keys, on the laid-out screen ----

  /** The window that `click`, `drag` and `key` use. It keeps its focus between them. */
  private window(): Surface {
    this.surface ??= new Surface({
      metrics: estimatedMetrics,
      design: this.design,
      width: 1200,
      height: 900,
      now: () => this.simulation.now,
      render: () => this.simulation.screen(),
      draw() {},
      copy: (text) => void this.clipboard.push(text),
      onOpenUrl: (url) => void this.openedUrls.push(url),
      onChooseFiles: (choice) => void (this.fileChoice = choice),
      onShortcut: (combo) => this.simulation.shortcut(combo),
    });
    this.surface.draw();
    return this.surface;
  }
  /** The middle of an element with this label or `id`, scrolled into view. */
  private middleOf(name: string): Point {
    return this.pointOn(name, { x: 0.5, y: 0.5 });
  }
  /** What the open file dialog offers. */
  fileChoice: FileChoice | undefined;
  /** The middle of an element that can't be clicked, such as a `Surface`. */
  private middleOfAny(name: string): Point {
    const window = this.window();
    const element = window.named(name);
    if (!element) throw new Error(`Nothing is labeled "${name}"${this.shown()}`);
    window.reveal(element, "nearest");
    window.draw();
    const { x, y, width, height } = window.placeOf(window.named(name)!);
    return { x: x + width / 2, y: y - window.scrolled + height / 2 };
  }
  /** A place on an element, as ratios of its size. */
  private pointOn(name: string, at: Point): Point {
    const window = this.window();
    const element = window.named(name);
    if (!element) throw new Error(`Nothing is labeled "${name}"${this.shown()}`);
    window.reveal(element, "nearest");
    window.draw();
    // Drawing makes new elements.
    const found = window.targets().find((target) => target.element === window.named(name));
    if (!found) throw new Error(`"${name}" can't be clicked or dragged${this.shown()}`);
    const { x, y, width, height } = found;
    return { x: x + width * at.x, y: y - window.scrolled + height * at.y };
  }
  /** Clicks the middle of a control, as a person does with the mouse. */
  click(name: string): void {
    const at = this.middleOf(name);
    this.window().handle({ type: "down", ...at, clicks: 1, shift: false });
    this.window().handle({ type: "up", ...at });
    this.window();
    this.checkAutoAudit();
  }
  /**
   * Drags an element with the mouse, by a distance or to the middle of another one.
   * `ms` is how long it takes, so a short time is a flick. `hold` runs before the release.
   * `from` is where on the element it starts, as ratios of its size. Without it, that is the middle.
   */
  drag(name: string, by: { x?: number; y?: number; to?: string; from?: { x: number; y: number }; ms?: number; hold?: () => void }): void {
    // Showing the one can scroll the other, so both are in view before either is measured.
    if (by.to !== undefined) this.middleOf(by.to);
    const from = this.pointOn(name, by.from ?? { x: 0.5, y: 0.5 });
    const end = by.to === undefined ? { x: from.x + (by.x ?? 0), y: from.y + (by.y ?? 0) } : this.middleOf(by.to);
    const steps = 8;
    this.window().handle({ type: "down", ...from, clicks: 1, shift: false });
    for (let step = 1; step <= steps; step++) {
      this.simulation.now += (by.ms ?? 400) / steps;
      const part = step / steps;
      this.window().handle({ type: "move", x: from.x + (end.x - from.x) * part, y: from.y + (end.y - from.y) * part });
    }
    this.window();
    by.hold?.();
    this.window().handle({ type: "up", ...end });
    this.window();
    this.checkAutoAudit();
  }
  /** Moves the mouse over an element without a button down: to its middle, or `at` ratios of its size. */
  hover(name: string, at: { x: number; y: number } = { x: 0.5, y: 0.5 }): void {
    this.window().handle({ type: "pointer", ...this.pointOn(name, at) });
    this.window();
  }
  /** Turns the wheel over an element, or with `zoom`, pinches there. More than 1 is closer. */
  wheel(name: string, by: { x?: number; y?: number; zoom?: number; at?: { x: number; y: number } }): void {
    this.window().handle({ type: "scroll", ...this.pointOn(name, by.at ?? { x: 0.5, y: 0.5 }), by: by.y ?? 0, byX: by.x ?? 0, ...(by.zoom !== undefined && { zoom: by.zoom }) });
    this.window();
  }
  /** Chooses files in the dialog that the last click opened. Without files, someone cancels it. */
  chooseFiles(files: readonly TestFile[] = []): void {
    if (!this.fileChoice) throw new Error("No file dialog is open. Click a control with `chooseFiles` first");
    this.fileChoice = undefined;
    if (files.length > 0) this.window().handle({ type: "files", files: files.map((file) => ({ type: "", ...file })) });
    this.window();
  }
  /** Holds files over the middle of an element and drops them there. `hold` runs before the drop. */
  dropFiles(name: string, files: readonly TestFile[], hold?: () => void): void {
    const at = this.middleOfAny(name);
    this.window().handle({ type: "filesOver", ...at });
    this.window();
    hold?.();
    this.window().handle({ type: "filesOver" });
    this.window().handle({ type: "files", files: files.map((file) => ({ type: "", ...file })), ...at });
    this.window();
  }
  /** Presses a key where the focus is, such as `"ArrowDown"`, `"Tab"` or `"alt+ArrowUp"`. */
  key(combo: string): void {
    const parts = combo.split("+");
    const key = parts.pop() || "+";
    const has = (name: string) => parts.includes(name);
    this.window().handle({
      type: "key",
      key,
      text: key.length === 1 && !has("mod") ? key : "",
      shift: has("shift"),
      option: has("alt"),
      command: has("mod"),
    });
    this.window();
    this.checkAutoAudit();
  }
  /** The label of the control that has the focus after `click` and `key`. */
  get focused(): string | undefined {
    return this.window().focusedLabel;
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

  /**
   * Audits the currently rendered frame headlessly for overlaps, overflow, tiny targets,
   * missing/ambiguous labels, low contrast, and hover/focus layout shift. Fails on any `"error"` finding.
   */
  audit(options: AuditOptions & { width?: number; height?: number; design?: Design; isDark?: boolean; failOnWarning?: boolean } = {}): AuditFinding[] {
    const surface = new Surface({
      metrics: estimatedMetrics,
      width: options.width ?? 800,
      height: options.height ?? 600,
      design: options.design ?? this.design,
      isDark: options.isDark ?? false,
      render: () => this.simulation.screen(),
      draw() {},
      copy() {},
    });
    try {
      const findings = auditFrame(surface, options);
      const blocking = options.failOnWarning ? findings : findings.filter((f) => f.severity === "error");
      if (blocking.length > 0) throw new Error(formatAudit(blocking));
      return findings;
    } finally {
      surface.close();
    }
  }

  /**
   * Runs automated WAI-ARIA APG conformance checks for a UI pattern (e.g. `"tabs"`, `"radio-group"`, `"alert-dialog"`).
   * Headless zero-DOM equivalent of `@ui-sdk/core/testing`'s `checkPattern()`.
   */
  checkPattern(pattern: PatternName, options: { width?: number; height?: number; design?: Design; isDark?: boolean } = {}): void {
    const surface = new Surface({
      metrics: estimatedMetrics,
      width: options.width ?? 800,
      height: options.height ?? 600,
      design: options.design ?? this.design,
      isDark: options.isDark ?? false,
      render: () => this.simulation.screen(),
      draw() {},
      copy() {},
    });
    try {
      checkPattern(surface, pattern);
    } finally {
      surface.close();
    }
  }

  /**
   * Drives a state transition on an `animate: true` virtual-clock headless surface and checks for
   * stationary pixel jitter, single-frame jumps, non-settling springs, and post-settle idle redraws.
   */
  auditMotion(
    trigger: () => void,
    options: MotionAuditOptions & { width?: number; height?: number; design?: Design; isDark?: boolean } = {},
  ): AuditFinding[] {
    const surface = new Surface({
      metrics: estimatedMetrics,
      width: options.width ?? 800,
      height: options.height ?? 600,
      design: options.design ?? this.design,
      isDark: options.isDark ?? false,
      animate: true,
      render: () => this.simulation.screen(),
      draw() {},
      copy() {},
    });
    try {
      const findings = auditMotion(surface, trigger, options);
      const errors = findings.filter((f) => f.severity === "error");
      if (errors.length > 0) throw new Error(formatAudit(errors));
      return findings;
    } finally {
      surface.close();
    }
  }

  /**
   * Measures `run()` + headless render/layout/draw and fails if frame time, emitted shape count,
   * or layout rebuilds exceed the given budget.
   */
  budget(limits: BudgetLimits, run: () => void): { frameMs: number; shapes: number; layoutRebuilds: number } {
    const surface = new Surface({
      metrics: estimatedMetrics,
      width: limits.width ?? 800,
      height: limits.height ?? 600,
      render: () => this.simulation.screen(),
      draw() {},
      copy() {},
    });
    try {
      // Warm initial layout before measuring the action budget.
      surface.draw();
      surface.perf.reset();
      const start = performance.now();
      run();
      surface.draw();
      const frameMs = Math.round((performance.now() - start) * 100) / 100;
      const report = surface.perfReport();
      const failures: string[] = [];
      if (limits.maxFrameMs !== undefined && frameMs > limits.maxFrameMs) {
        failures.push(`frame time ${frameMs} ms exceeded budget ${limits.maxFrameMs} ms`);
      }
      if (limits.maxShapes !== undefined && report.lastShapes > limits.maxShapes) {
        failures.push(`shape count ${report.lastShapes} exceeded budget ${limits.maxShapes}`);
      }
      if (limits.maxLayoutRebuilds !== undefined && report.layoutRebuilds > limits.maxLayoutRebuilds) {
        failures.push(`layout rebuilds ${report.layoutRebuilds} exceeded budget ${limits.maxLayoutRebuilds}`);
      }
      if (failures.length > 0) throw new Error(`Budget exceeded: ${failures.join("; ")}`);
      return { frameMs, shapes: report.lastShapes, layoutRebuilds: report.layoutRebuilds };
    } finally {
      surface.close();
    }
  }
}

function findGroup(elements: Element[], label: string): Element | undefined {
  for (const element of elements) {
    if (
      (element.type === "Stack" ||
        element.type === "Surface" ||
        element.type === "Scroll" ||
        element.type === "Grid" ||
        element.type === "Overlay") &&
      element.props.label === label
    ) {
      return element;
    }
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

export { checkPattern };
export type { PatternName };
