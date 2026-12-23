// Lets an agent use the running app, next to the person who uses it. The person sees what it does, while it does it.
import type { Page, Shape, Size } from "../window";
import { auditFrame, formatAudit } from "./audit";
import type { Engine, Outcome } from "./engine";
import type { Element } from "./feature";
import { describeAll, outline, stateText, toMarkdown } from "./inspect";
import { formatPerf } from "./perf";
import { allIn, findGroup, findLabeled, search, toShortText, type Where } from "./screen";
import type { Surface } from "./surface";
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
const MUTATING = new Set(["do", "press", "choose", "submit", "type", "draw"]);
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
    this.surface.point(this.control(command, type), true);
    const { pace = LOOK_MS } = command;
    if (pace > 0) await Bun.sleep(pace);
    // The app can be different by now.
    this.asAgent(() => usable(this.control(command, type), run));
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
