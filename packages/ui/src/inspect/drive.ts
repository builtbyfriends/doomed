// Lets an agent use the running app, next to the person who uses it. The person sees what it does, while it does it.
import type { Area, Page, Shape, Size } from "@doomed/window";
import { auditFrame, formatAudit } from "./audit";
import type { Engine, Outcome } from "../engine";
import type { Element, Point } from "../feature";
import { describeAll, outline, stateText, toMarkdown } from "../inspect";
import { formatPerf } from "./perf";
import { evalCubicBezier, fittsDurationMs, minimumJerk, planPointerPath, retargetPointerPath } from "../motion/pointer";
import { canvasScale } from "../kit/positioning";
import { allIn, findGroup, findLabeled, search, toShortText, type Where } from "../screen";
import type { Surface } from "../surface";
import { optionValue, pointsOf, usable } from "./use";

export interface DriveCommand {
  command: string;
  args: string[];
  within?: string;
  nth?: number;
  /** Milliseconds between characters, or between the points of a line. 0 does it at once. */
  pace?: number;
  /** For `draw`. */
  lines?: number[][];
  /** Optional revision fence for mutating commands (rejects stale UI state). */
  revision?: number;
  /** Base revision for `diff`. */
  sinceRevision?: number;
  /** Timeout in ms for condition-based `wait` (default 5000). */
  timeout?: number;
  /** Condition-based `wait`: require this substring on screen. */
  text?: string;
  /** Condition-based `wait`: require this substring NOT on screen. */
  noText?: string;
  /** Condition-based `wait`: wait until animations/springs settle. */
  idle?: boolean;
  /** Condition-based `wait`: wait until sync outbox is empty. */
  synced?: boolean;
  /** Return structured JSON data and revision metadata. */
  json?: boolean;
}

export interface DriveReply {
  text: string;
  failed?: boolean;
  stale?: boolean;
  revision?: number;
  data?: unknown;
  picture?: { shapes: Shape[]; page: Page; size: Size };
}

const TYPE_MS = 28;
const DRAW_MS = 8;
/** A person can only follow a press that they see coming. */
const LOOK_MS = 120;
/** How far apart the points of a line are at most, so that it grows instead of jumping. */
const POINT_GAP = 12;
const MAX_FOUND = 20;
/** What an agent didn't see yet. More than this is too long to read. */
const MAX_NEWS = 50;
const MAX_HISTORY = 32;
const REPLY_WAIT_MS = 5_000;
const CHECK_MS = 15;
const POINTER_FRAME_MS = 16;
const MUTATING = new Set(["do", "press", "choose", "submit", "type", "draw", "drag"]);
const METADATA_COMMANDS = new Set(["rev", "diff", "audit", "perf"]);

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function lineDiff(before: string, after: string): string {
  const a = before.split("\n");
  const b = after.split("\n");
  const aCounts = new Map<string, number>();
  const bCounts = new Map<string, number>();
  for (const l of a) aCounts.set(l, (aCounts.get(l) ?? 0) + 1);
  for (const l of b) bCounts.set(l, (bCounts.get(l) ?? 0) + 1);
  const removed: string[] = [];
  const added: string[] = [];
  for (const l of a) {
    const bc = bCounts.get(l) ?? 0;
    if (bc > 0) bCounts.set(l, bc - 1);
    else removed.push(`- ${l}`);
  }
  for (const l of b) {
    const ac = aCounts.get(l) ?? 0;
    if (ac > 0) aCounts.set(l, ac - 1);
    else added.push(`+ ${l}`);
  }
  return [...removed, ...added].join("\n");
}

export class Drive {
  /** What happened since the last answer, also what the person did. */
  private news: Outcome[] = [];
  /** Monotonic semantic UI revision incremented on every applied outcome or visual style edit. */
  private revision = 0;
  /** Bounded history of Markdown snapshots keyed by revision for `diff`. */
  private readonly snapshots = new Map<number, string>();
  private lastDiffRevision = 0;
  /** The app's code runs because an agent used a control. */
  isActing = false;
  /** What the agent does in many small steps, such as typing. */
  private steps: Outcome[] | undefined;
  /** What many small steps did together. */
  private summary: string | undefined;

  constructor(
    private readonly engine: Engine,
    private readonly surface: Surface,
    private readonly act: (name: string, input: any) => void,
  ) {}

  get currentRevision(): number {
    return this.revision;
  }

  private rememberSnapshot(): string {
    const md = toMarkdown(this.engine, this.elements);
    this.snapshots.set(this.revision, md);
    while (this.snapshots.size > MAX_HISTORY) {
      const oldest = this.snapshots.keys().next().value;
      if (oldest === undefined) break;
      this.snapshots.delete(oldest);
    }
    return md;
  }

  saw(outcome: Outcome): void {
    this.revision++;
    if (this.steps && this.isActing) return void this.steps.push(outcome);
    this.news.push(outcome);
    if (this.news.length > MAX_NEWS) this.news.shift();
  }

  /** Does one command. It has ended when the app has the replies to the requests that it led to. */
  async run(command: DriveCommand): Promise<DriveReply> {
    this.summary = undefined;
    const includeMeta = command.revision !== undefined || Boolean(command.json) || METADATA_COMMANDS.has(command.command);
    const withMeta = (reply: DriveReply): DriveReply => (includeMeta ? { ...reply, revision: reply.revision ?? this.revision } : reply);
    try {
      const handler = Object.hasOwn(this.commands, command.command) ? this.commands[command.command] : undefined;
      if (!handler) throw new Error(`There is no "${command.command}". Commands: ${Object.keys(this.commands).join(", ")}`);
      if (MUTATING.has(command.command) && command.revision !== undefined && command.revision !== this.revision) {
        const unseen = describeAll(this.news);
        return {
          text: `Stale revision: expected #${command.revision}, current is #${this.revision}.${unseen ? `\nChanges since then:\n${unseen}` : ""}`,
          failed: true,
          stale: true,
          revision: this.revision,
        };
      }
      const result = await handler(command);
      if (typeof result === "object") return withMeta(result);
      if (result !== undefined) return withMeta({ text: result });
      await this.settle();
      const summary = this.summary;
      const news = this.news.splice(0);
      const failed = news.some(({ entry, error, failedChecks }) => failedChecks.length > 0 || (error !== undefined && entry.type === "action" && entry.by === "agent"));
      return withMeta({ text: [summary, describeAll(news)].filter(Boolean).join("\n") || "Nothing changed", failed });
    } catch (error) {
      return withMeta({ text: error instanceof Error ? error.message : String(error), failed: true });
    }
  }

  private readonly commands: Record<string, (command: DriveCommand) => Promise<string | DriveReply | void> | string | DriveReply | void> = {
    outline: () => outline(this.engine.app),
    state: ({ args: [path] }) => stateText(this.engine, path),
    screen: ({ within }) => this.screen(within),
    map: () => this.rememberSnapshot(),
    rev: () => ({ text: `revision #${this.revision}`, revision: this.revision, data: { revision: this.revision } }),
    diff: ({ sinceRevision }) => this.diff(sinceRevision),
    audit: () => {
      const findings = auditFrame(this.surface);
      const hasError = findings.some((f) => f.severity === "error");
      return { text: formatAudit(findings), failed: hasError, revision: this.revision, data: { revision: this.revision, findings } };
    },
    perf: () => {
      const report = this.surface.perfReport();
      return { text: formatPerf(report), revision: this.revision, data: { revision: this.revision, ...report } };
    },
    find: (command) => this.find(command),
    shot: () => {
      this.surface.draw();
      return { text: "", picture: this.surface.picture };
    },

    do: ({ args: [name, input = "{}"] }) => this.act(needed(name, `do feature.action '{"a":1}'`), parse(input)),
    press: (command) => this.use(command, "Press", (props) => props.onPress()),
    choose: (command) => {
      const value = optionValue(this.control(command, "Choice"), needed(command.args[1], `choose "Label" "option"`));
      return this.use(command, "Choice", (props) => props.onChange(value));
    },
    submit: (command) => this.use(command, "Input", (props) => props.onSubmit?.()),
    type: (command) => this.type(command),
    draw: (command) => this.draw(command),
    move: (command) => this.move(command, false),
    hover: (command) => this.move(command, true),
    drag: (command) => this.drag(command),
    wait: (command) => this.waitFor(command),

    goto: (command) => {
      const element = this.named(command);
      this.surface.reveal(element, "middle");
      this.surface.point(element, false);
      this.surface.draw();
      return this.screen();
    },
    flash: (command) => {
      this.surface.point(this.named(command), false);
      return "Flashed";
    },
    style: (command) => {
      const values = command.args.slice(1);
      needed(values[0], `style "Name" color=danger`);
      const element = this.named(command, "style");
      this.surface.style(element, values);
      this.surface.draw();
      this.surface.point(this.named(command, "style"), false);
      this.revision++;
      return "Styled";
    },
  };

  private diff(sinceRevision?: number): DriveReply {
    const baseRev = sinceRevision ?? this.lastDiffRevision;
    const before = this.snapshots.get(baseRev);
    const current = this.rememberSnapshot();
    this.lastDiffRevision = this.revision;
    if (before === undefined) {
      return {
        text: `revision #${this.revision} (full snapshot; no cached baseline for #${baseRev})\n${current}`,
        revision: this.revision,
        data: { revision: this.revision, sinceRevision: baseRev, full: true, snapshot: current },
      };
    }
    const delta = lineDiff(before, current);
    const text = delta ? `revision #${baseRev} → #${this.revision}\n${delta}` : `No changes (revision #${this.revision})`;
    return {
      text,
      revision: this.revision,
      data: { revision: this.revision, sinceRevision: baseRev, full: false, diff: delta },
    };
  }

  private async waitFor(command: DriveCommand): Promise<DriveReply | void> {
    const hasCondition = command.text !== undefined || command.noText !== undefined || Boolean(command.idle) || Boolean(command.synced);
    if (!hasCondition) {
      await Bun.sleep(Number(command.args[0] ?? "1000"));
      return;
    }
    const timeout = command.timeout ?? REPLY_WAIT_MS;
    const deadline = performance.now() + timeout;
    const satisfied = () => {
      this.surface.draw();
      const screen = toShortText(this.elements);
      if (command.text !== undefined && !screen.includes(command.text)) return false;
      if (command.noText !== undefined && screen.includes(command.noText)) return false;
      if (command.idle && this.surface.animating) return false;
      if (command.synced && this.engine.pendingCount > 0) return false;
      return true;
    };
    while (!satisfied()) {
      if (performance.now() >= deadline) {
        const wants = [
          command.text !== undefined && `text=${JSON.stringify(command.text)}`,
          command.noText !== undefined && `noText=${JSON.stringify(command.noText)}`,
          command.idle && "idle",
          command.synced && "synced",
        ].filter(Boolean);
        return { text: `Timed out after ${timeout} ms waiting for ${wants.join(", ")}`, failed: true, revision: this.revision };
      }
      await Bun.sleep(CHECK_MS);
    }
    return { text: `Condition met (revision #${this.revision})`, revision: this.revision };
  }

  private get elements(): Element[] {
    this.surface.draw();
    return this.surface.elements;
  }

  private control({ args: [label], within, nth }: DriveCommand, type: string): Element {
    return findLabeled(this.elements, needed(label, `press "Label"`), { type, within, nth, only: true });
  }

  /** Anything on the screen, also far outside of the window. */
  private named({ args: [name], within, nth = 1 }: DriveCommand, forWhat = "goto"): Element {
    const text = needed(name, `${forWhat} "Name"`);
    const found = search(this.elements, text, { within });
    const element = found[nth - 1];
    if (!element) throw new Error(`${found.length === 0 ? "Nothing" : `Only ${found.length}`} on the screen has "${text}"${within ? ` in "${within}"` : ""}. A filter can hide it. Try: state`);
    return element;
  }

  private screen(within?: string): string {
    this.surface.draw();
    if (within !== undefined) return toShortText([findGroup(this.surface.elements, within)]);
    const { elements, from, to, height } = this.surface.visible;
    const place = from > 0 || to < height ? `\n(This is ${Math.round(from)} to ${Math.round(to)} of ${Math.round(height)} pixels. Use find and goto for the rest)` : "";
    return `${toShortText(elements) || "(empty)"}${place}`;
  }

  private find({ args: [name], within }: DriveCommand): string {
    const text = needed(name, `find "text"`);
    const inside = new Set<Element>();
    // A group that has the text shows all that is in it.
    const found = search(this.elements, text, { within }).filter((element) => {
      const known = inside.has(element);
      if (!known) for (const child of allIn(element)) inside.add(child);
      return !known;
    });
    const lines = found.slice(0, MAX_FOUND).map((element) => toShortText([element]));
    if (found.length > MAX_FOUND) lines.push(`and ${found.length - MAX_FOUND} more`);
    return lines.join("\n") || "Nothing";
  }

  private asAgent(run: () => void): void {
    this.isActing = true;
    try {
      run();
    } finally {
      this.isActing = false;
    }
  }

  private async use(command: DriveCommand, type: string, run: (props: any) => void): Promise<void> {
    const initial = this.control(command, type);
    this.surface.point(initial, true);
    const { pace = LOOK_MS } = command;
    if (pace > 0 && type === "Press") {
      // Smoothly glide the Agent Cursor to the control while tracking live animated layout shifts!
      await this.glideToTarget(
        () => {
          const el = this.control(command, type);
          return this.surface.liveTargetBox(el);
        },
        pace,
        true,
      );
      const cur = this.surface.agentCursor;
      if (cur) this.surface.setAgentCursor({ x: cur.x, y: cur.y, pressed: true });
      this.asAgent(() => usable(this.control(command, type), run));
      this.surface.draw();
      const landed = this.surface.agentCursor;
      if (landed) this.surface.setAgentCursor({ x: landed.x, y: landed.y, pressed: false });
      return;
    }
    if (pace > 0) await Bun.sleep(pace);
    // The app can be different by now.
    this.asAgent(() => usable(this.control(command, type), run));
  }

  /** Moves (or hovers) the visible Agent Cursor to a semantic control or raw `"x,y"` coordinate. */
  private async move(command: DriveCommand, isHover: boolean): Promise<string> {
    const spec = needed(command.args[0], `${isHover ? "hover" : "move"} "Label" | "x,y"`);
    const coord = parsePoint(spec);
    const pace = command.pace ?? 1;
    if (coord) {
      await this.glideToTarget(() => ({ x: coord.x - 20, y: coord.y - 20, width: 40, height: 40 }), pace, false);
      return `${isHover ? "Hovered" : "Moved"} to (${Math.round(coord.x)}, ${Math.round(coord.y)})`;
    }
    const resolveControlBox = (): Area | undefined => {
      const el = this.findInteractive(command, spec);
      return this.surface.liveTargetBox(el);
    };
    const firstBox = resolveControlBox();
    if (!firstBox) throw new Error(`Could not locate "${spec}"`);
    await this.glideToTarget(resolveControlBox, pace, true);
    return `${isHover ? "Hovered" : "Moved"} to "${spec}"`;
  }

  /** Executes a continuous minimum-jerk velocity-paced drag on a Canvas (`drag "Sketch" "x1,y1" "x2,y2"`) or between two controls. */
  private async drag(command: DriveCommand): Promise<void> {
    const first = needed(command.args[0], `drag "Canvas" "x1,y1" "x2,y2"`);
    const second = needed(command.args[1], `drag "Canvas" "x1,y1" "x2,y2"`);
    const third = command.args[2];
    const pace = command.pace ?? 1;

    if (third !== undefined) {
      // Canvas drag: `drag "Sketch" "20,20" "180,90"`
      const fromPt = parsePoint(second);
      const toPt = parsePoint(third);
      if (!fromPt || !toPt) throw new Error(`drag expects "x,y" coordinates, got "${second}" and "${third}"`);
      const canvas = this.control(command, "Canvas");
      const box = this.surface.liveTargetBox(canvas);
      if (!box) throw new Error(`Canvas "${first}" is not laid out`);
      this.surface.point(canvas, true);

      const scale = canvasScale(canvas.props.width, box.width);
      const startAbs = { x: box.x + fromPt.x * scale, y: box.y + fromPt.y * scale };
      await this.glideToTarget(() => ({ x: startAbs.x - 16, y: startAbs.y - 16, width: 32, height: 32 }), pace, false);

      const dist = Math.hypot(toPt.x - fromPt.x, toPt.y - fromPt.y);
      const durationMs = pace === 0 ? 0 : Math.max(120, fittsDurationMs(dist, 32, pace));
      const steps = Math.max(10, Math.round(durationMs / POINTER_FRAME_MS));
      const trail: Point[] = [startAbs];

      this.surface.setAgentCursor({ x: startAbs.x, y: startAbs.y, pressed: true, trail });
      const startedSteps: Outcome[] = (this.steps = []);
      try {
        this.asAgent(() => usable(this.control(command, "Canvas"), (props) => props.onStart?.({ x: fromPt.x, y: fromPt.y })));
      } finally {
        this.steps = undefined;
      }
      let lastOutcome: Outcome | undefined = startedSteps.at(-1);

      const t0 = performance.now();
      for (let i = 1; i <= steps; i++) {
        if (durationMs > 0) {
          const wait = t0 + (durationMs * i) / steps - performance.now();
          if (wait > 1) await Bun.sleep(wait);
        }
        const s = minimumJerk(i / steps);
        const lx = fromPt.x + (toPt.x - fromPt.x) * s;
        const ly = fromPt.y + (toPt.y - fromPt.y) * s;
        const abs = { x: box.x + lx * scale, y: box.y + ly * scale };
        trail.push(abs);
        if (trail.length > 6) trail.shift();
        this.surface.setAgentCursor({ x: abs.x, y: abs.y, pressed: true, trail });
        const stepOutcomes: Outcome[] = (this.steps = []);
        try {
          this.asAgent(() => usable(this.control(command, "Canvas"), (props) => props.onMove?.({ x: lx, y: ly })));
        } finally {
          this.steps = undefined;
        }
        if (stepOutcomes.length > 0) lastOutcome = stepOutcomes.at(-1);
      }
      const endAbs = { x: box.x + toPt.x * scale, y: box.y + toPt.y * scale };
      this.surface.setAgentCursor({ x: endAbs.x, y: endAbs.y, pressed: false });
      this.surface.draw();
      if (lastOutcome) this.saw(lastOutcome);
      this.summary = `Dragged "${first}" from (${fromPt.x},${fromPt.y}) to (${toPt.x},${toPt.y})`;
      return;
    }

    // Control-to-control drag: `drag "From" "To"`
    const fromEl = this.findInteractive(command, first);
    const toEl = this.findInteractive({ ...command, args: [second] }, second);
    const fromBox = this.surface.liveTargetBox(fromEl);
    const toBox = this.surface.liveTargetBox(toEl);
    if (!fromBox || !toBox) throw new Error(`Could not locate drag endpoints "${first}" and "${second}"`);
    const scroll = this.surface.state.scroll;
    const startPt = { x: fromBox.x + fromBox.width / 2, y: fromBox.y + fromBox.height / 2 };
    const endPt = { x: toBox.x + toBox.width / 2, y: toBox.y + toBox.height / 2 };
    await this.glideToTarget(() => fromBox, pace, false);
    this.surface.handle({ type: "down", x: startPt.x, y: startPt.y - scroll, clicks: 1, shift: false });
    const dist = Math.hypot(endPt.x - startPt.x, endPt.y - startPt.y);
    const durationMs = pace === 0 ? 0 : Math.max(120, fittsDurationMs(dist, Math.min(toBox.width, toBox.height), pace));
    const steps = Math.max(10, Math.round(durationMs / POINTER_FRAME_MS));
    const t0 = performance.now();
    for (let i = 1; i <= steps; i++) {
      if (durationMs > 0) {
        const wait = t0 + (durationMs * i) / steps - performance.now();
        if (wait > 1) await Bun.sleep(wait);
      }
      const s = minimumJerk(i / steps);
      const px = startPt.x + (endPt.x - startPt.x) * s;
      const py = startPt.y + (endPt.y - startPt.y) * s;
      this.surface.setAgentCursor({ x: px, y: py, pressed: true });
      this.surface.handle({ type: "move", x: px, y: py - scroll });
    }
    this.surface.handle({ type: "up", x: endPt.x, y: endPt.y - scroll });
    this.surface.setAgentCursor({ x: endPt.x, y: endPt.y, pressed: false });
    this.surface.draw();
    this.summary = `Dragged from "${first}" to "${second}"`;
  }

  private findInteractive(command: DriveCommand, label: string): Element {
    return findLabeled(this.elements, label, { within: command.within, nth: command.nth, only: true });
  }

  /**
   * Glides the Agent Cursor along a legible, obstacle-avoiding minimum-jerk Bézier path,
   * tracking live target box changes mid-flight and settling cleanly with 0 idle redraws.
   */
  private async glideToTarget(resolveBox: () => Area | undefined, pace: number, emitHover: boolean): Promise<void> {
    this.surface.draw();
    const initialBox = resolveBox();
    if (!initialBox) return;
    const endPt: Point = { x: initialBox.x + initialBox.width / 2, y: initialBox.y + initialBox.height / 2 };
    const scroll = this.surface.state.scroll;

    const existing = this.surface.agentCursor;
    if (pace === 0 || !existing) {
      // Instant positioning (pace=0 or initial cursor placement before first move)
      this.surface.setAgentCursor({ x: endPt.x, y: endPt.y });
      if (emitHover) this.surface.handle({ type: "pointer", x: endPt.x, y: endPt.y - scroll });
      this.surface.draw();
      this.settleHoverAnimations();
      return;
    }

    const startPt: Point = { x: existing.x, y: existing.y };
    const obstacles: Area[] = this.surface
      .targets()
      .map((t) => ({ x: t.x, y: t.y, width: t.width, height: t.height }));
    let path = planPointerPath(startPt, endPt, obstacles, this.surface.size, initialBox.width, pace);

    if (path.durationMs <= 0) {
      this.surface.setAgentCursor({ x: endPt.x, y: endPt.y });
      if (emitHover) this.surface.handle({ type: "pointer", x: endPt.x, y: endPt.y - scroll });
      this.surface.draw();
      this.settleHoverAnimations();
      return;
    }

    const totalSteps = Math.max(8, Math.round(path.durationMs / POINTER_FRAME_MS));
    const trail: Point[] = [startPt];
    const t0 = performance.now();

    // Emit initial frame at start position so trajectory capture sees exact launch point
    this.surface.setAgentCursor({ x: startPt.x, y: startPt.y, trail });

    for (let i = 1; i <= totalSteps; i++) {
      const targetAt = t0 + (path.durationMs * i) / totalSteps;
      const wait = targetAt - performance.now();
      if (wait > 1) await Bun.sleep(wait);

      // Advance any active UI layout springs so liveTargetBox reflects real in-flight positions
      this.surface.draw();
      if (this.surface.animating) this.surface.stepAnimations();
      const liveBox = resolveBox();
      if (liveBox) {
        const liveEnd = { x: liveBox.x + liveBox.width / 2, y: liveBox.y + liveBox.height / 2 };
        path = retargetPointerPath(path, liveEnd);
      }

      const s = minimumJerk(i / totalSteps);
      const pt = evalCubicBezier(path.start, path.cp1, path.cp2, path.end, s);
      trail.push(pt);
      if (trail.length > 6) trail.shift();
      this.surface.setAgentCursor({ x: pt.x, y: pt.y, trail });
      if (emitHover) {
        this.surface.handle({ type: "pointer", x: pt.x, y: pt.y - this.surface.state.scroll });
      }
    }

    // Final landing: track any remaining spring settle to exact live center and clear trail cleanly
    this.surface.draw();
    const finalBox = resolveBox();
    const finalPt = finalBox ? { x: finalBox.x + finalBox.width / 2, y: finalBox.y + finalBox.height / 2 } : path.end;
    if (emitHover) this.surface.handle({ type: "pointer", x: finalPt.x, y: finalPt.y - this.surface.state.scroll });
    this.surface.draw();
    this.settleHoverAnimations();
    // Re-read after settling any animations so cursor parks squarely on settled target
    const settledBox = resolveBox();
    const parked = settledBox ? { x: settledBox.x + settledBox.width / 2, y: settledBox.y + settledBox.height / 2 } : finalPt;
    this.surface.setAgentCursor({ x: parked.x, y: parked.y });
  }

  /** Settles micro hover/layout springs synchronously so parked cursors leave 0 idle redraws. */
  private settleHoverAnimations(): void {
    let safety = 0;
    while (this.surface.animating && safety < 60) {
      this.surface.advance(POINTER_FRAME_MS);
      safety++;
    }
    // Flush any queued microtask draw cleanly before returning
    this.surface.draw();
  }

  /** Types one character after the other. If the input starts with the same text, only the rest. */
  private async type(command: DriveCommand): Promise<void> {
    const text = command.args[1] ?? "";
    const element = this.control(command, "Input");
    this.surface.point(element, true);
    const before: string = element.props.value;
    const characters = [...graphemes.segment(text)].map(({ index, segment }) => text.slice(0, index + segment.length));
    const missing = text.startsWith(before) ? characters.filter((value) => value.length > before.length) : ["", ...characters];
    await this.paced(command.pace ?? TYPE_MS, missing, (value) => {
      this.surface.showTyping(this.control(command, "Input"));
      this.asAgent(() => usable(this.control(command, "Input"), (props) => props.value !== value && props.onChange(value)));
    }).finally(() => this.surface.showTyping(undefined));
  }

  private async draw(command: DriveCommand): Promise<void> {
    const lines = command.lines ?? [];
    if (lines.length === 0) throw new Error(`Use it like this: draw "Label" "M10 10 L90 40"`);
    this.surface.point(this.control(command, "Canvas"), true);
    let drawn = 0;
    await this.paced(command.pace ?? DRAW_MS, pointsOf(lines.map(filled)), ({ point, isFirst }) => {
      this.asAgent(() => usable(this.control(command, "Canvas"), (props) => (isFirst ? props.onStart : props.onMove)?.(point)));
      if (isFirst) drawn++;
      this.summary = `Drew ${drawn} ${drawn === 1 ? "line" : "lines"}. The last step:`;
    });
  }

  /** The agent only hears about the last one, because it knows the others. */
  private async paced<T>(pace: number, items: T[], run: (item: T) => void): Promise<void> {
    const start = performance.now();
    let last: Outcome | undefined;
    for (const [index, item] of items.entries()) {
      // Timers are late now and then. This catches up.
      const early = start + index * pace - performance.now();
      if (early > 1) await Bun.sleep(early);
      const steps: Outcome[] = (this.steps = []);
      try {
        run(item);
      } finally {
        this.steps = undefined;
      }
      const wrong = steps.find(({ error, failedChecks }) => error || failedChecks.length > 0);
      last = wrong ?? steps.at(-1) ?? last;
      if (wrong) break;
    }
    if (last) this.saw(last);
  }

  private async settle(): Promise<void> {
    const end = performance.now() + REPLY_WAIT_MS;
    while (this.engine.pendingCount > 0 && performance.now() < end) await Bun.sleep(CHECK_MS);
  }
}

function needed(value: string | undefined, example: string): string {
  if (value === undefined) throw new Error(`Use it like this: ${example}`);
  return value;
}

function parse(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`This isn't JSON: ${text}`);
  }
}

function parsePoint(text: string): Point | undefined {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return undefined;
  return { x: Number(m[1]), y: Number(m[2]) };
}

/** The same line with more points. */
function filled(line: number[]): number[] {
  const points = line.slice(0, 2);
  for (let index = 2; index < line.length; index += 2) {
    const [x, y, toX, toY] = [line[index - 2]!, line[index - 1]!, line[index]!, line[index + 1]!];
    const steps = Math.max(1, Math.ceil(Math.hypot(toX - x, toY - y) / POINT_GAP));
    for (let step = 1; step <= steps; step++) points.push(x + ((toX - x) * step) / steps, y + ((toY - y) * step) / steps);
  }
  return points;
}
