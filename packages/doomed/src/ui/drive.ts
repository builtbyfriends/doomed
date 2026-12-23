// Lets an agent use the running app, next to the person who uses it. The person sees what it does, while it does it.
import type { Page, Shape, Size } from "../window";
import type { Engine, Outcome } from "./engine";
import type { Element } from "./feature";
import { describeAll, outline, stateText, toMarkdown } from "./inspect";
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
}

export interface DriveReply {
  text: string;
  failed?: boolean;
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
const REPLY_WAIT_MS = 5_000;
const CHECK_MS = 15;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export class Drive {
  /** What happened since the last answer, also what the person did. */
  private news: Outcome[] = [];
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

  saw(outcome: Outcome): void {
    if (this.steps && this.isActing) return void this.steps.push(outcome);
    this.news.push(outcome);
    if (this.news.length > MAX_NEWS) this.news.shift();
  }

  /** Does one command. It has ended when the app has the replies to the requests that it led to. */
  async run(command: DriveCommand): Promise<DriveReply> {
    this.summary = undefined;
    try {
      const handler = Object.hasOwn(this.commands, command.command) ? this.commands[command.command] : undefined;
      if (!handler) throw new Error(`There is no "${command.command}". Commands: ${Object.keys(this.commands).join(", ")}`);
      const result = await handler(command);
      if (typeof result === "object") return result;
      if (result !== undefined) return { text: result };
      await this.settle();
      const summary = this.summary;
      const news = this.news.splice(0);
      const failed = news.some(({ entry, error, failedChecks }) => failedChecks.length > 0 || (error !== undefined && entry.type === "action" && entry.by === "agent"));
      return { text: [summary, describeAll(news)].filter(Boolean).join("\n") || "Nothing changed", failed };
    } catch (error) {
      return { text: error instanceof Error ? error.message : String(error), failed: true };
    }
  }

  private readonly commands: Record<string, (command: DriveCommand) => Promise<string | DriveReply | void> | string | DriveReply | void> = {
    outline: () => outline(this.engine.app),
    state: ({ args: [path] }) => stateText(this.engine, path),
    screen: ({ within }) => this.screen(within),
    map: () => toMarkdown(this.engine, this.elements),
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
    wait: ({ args: [ms = "1000"] }) => Bun.sleep(Number(ms)),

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
      return "Styled";
    },
  };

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
    while (this.engine.pending.length > 0 && performance.now() < end) await Bun.sleep(CHECK_MS);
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
