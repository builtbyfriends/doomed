// The commands that an agent uses to run, test and investigate an app without its window.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { AppTest, cases } from "../../src/test";
import { short } from "../../src/ui/engine";
import { describeAll, outline, stateText, step, toMarkdown, valueAt } from "../../src/ui/inspect";
import { recordingPath } from "../../src/ui/recording";
import { findGroup, toText, type Where } from "../../src/ui/screen";
import { unreadable } from "../../src/ui/tokens";
import type { Project } from "../project";
import { explore } from "./explore";
import { loadApp, type LoadedApp } from "./load";
import { linesOf } from "./path";
import { brokenRules } from "./rules";
import { Session } from "./session";
import { saveClip, saveScreenshot } from "./screenshot";

export const AGENT_USAGE = `  outline                        The app's features: state, actions, reads, writes, timers, checks
  map [--at N]                   Semantic Markdown UI map: screen controls, live state, and actions
  screen [--at N]                The screen as text
  state [path] [--at N]          State and fetched data, such as: state shop.cart
  do feature.action '{"a":1}'    Run an action
  press "Label" [--nth 2]        Press a button. With --in "Group", the one in that group
  type "Label" "text"            Change an input
  submit "Label"                 Press Enter in an input
  choose "Label" "value"         Change a choice
  draw "Label" "M10 10 L90 40"   Draw in a canvas, with the path of an SVG
  wait 5s                        Let time pass. Timers run
  sleep 60s                      Let time pass while the computer is asleep. Each timer then runs once, late
  assert "text" [--in "Group"]   Verify text is on screen and record the assertion for save-test
  save-test file.test.ts ["name"] Export the session's semantic steps as a deterministic test file
  log [--last N]                 What happened, what changed, and requests
  rewind N                       Go back to just after step N and continue from there. 0 is the start
  set feature '{"a":1}'          Put values into the state, to look at a situation
  data [path] ['json']           What the test server has. With a value, change it, as another person or device could
  hold feature.name              Keep replies to a read or write waiting
  release feature.name [--nth 2] Let one of them arrive
  fail feature.name "message"    Make replies fail
  succeed feature.name           End hold and fail
  open [file]                    Load the recording of the app's last run on this computer, or another recording
  shot file.png|jpg [--theme dark] Picture of the screen (macOS). Also takes --at N
  clip file.gif [--from 0 --to N] Animated GIF across ticks (macOS). Also takes --fps 6 --theme dark
  explore [--runs 300]           Use the app at random, and look for failed checks
  test ["part of a name"]        Run the tests in files that end in .test.ts
  check                          Types, rules, tests and explore. Run this after each change
  reset                          Start again. Holds and failures stay, so you can test the first load`;

export interface AgentOptions {
  at?: number;
  from?: number;
  to?: number;
  fps?: number;
  nth?: number;
  in?: string;
  last?: number;
  runs?: number;
  theme?: string;
}

interface Context {
  project: Project;
  loaded: LoadedApp;
  session: Session;
  args: string[];
  options: AgentOptions;
}

const UNITS: Record<string, number> = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 };

const where = ({ in: within, nth }: AgentOptions): Where => ({ within, nth });

function whereArg({ in: within, nth }: AgentOptions): string {
  const parts: string[] = [];
  if (within !== undefined) parts.push(`in: ${JSON.stringify(within)}`);
  if (nth !== undefined) parts.push(`nth: ${nth}`);
  return parts.length > 0 ? `, { ${parts.join(", ")} }` : "";
}

function duration(text = ""): number {
  const [, amount, unit = "s"] = /^([\d.]+)(ms|s|m|h)?$/.exec(text) ?? [];
  if (amount === undefined) throw new Error("Give a time such as 500ms, 5s or 2m");
  return Number(amount) * UNITS[unit]!;
}

function required(args: string[], count: number, example: string): string[] {
  if (args.length < count) throw new Error(`Use it like this: doomed ${example}`);
  return args;
}

function json(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`This isn't JSON: ${text}`);
  }
}

function showState({ session, args: [path], options }: Context): void {
  console.log(stateText(session.replay(options.at), path));
}

function setAt(root: any, path: string, value: any): void {
  const keys = path.split(".");
  const last = keys.pop()!;
  const parent = keys.length > 0 ? valueAt(root, keys.join(".")) : root;
  parent[step(parent, last) ?? last] = value;
}

async function runExplore({ loaded, session, options }: Context): Promise<boolean> {
  const runs = options.runs ?? 300;
  const result = await explore(loaded, runs);
  if (!result) {
    console.log(`explore: ${runs} runs, no failed checks or errors`);
    return true;
  }
  const log = await session.load(result.found.entries);
  console.log(`explore: ${result.found.problem}\nFound on run ${result.run}. The shortest steps are:\n${describeAll(log)}`);
  console.log("These steps are now the session. Try: screen --at N, state --at N");
  return false;
}

async function runTests({ loaded, args: [only = ""] }: Context): Promise<boolean> {
  const files = readdirSync(loaded.directory, { recursive: true }).map(String);
  for (const file of files.filter((name) => name.endsWith(".test.ts") && !name.includes("node_modules")).sort()) await import(resolve(loaded.directory, file));
  const picked = cases.filter(({ name }) => name.includes(only));
  const failed = picked.filter(({ name, run }) => {
    try {
      run(new AppTest(loaded.app, loaded.createServer));
      return false;
    } catch (error) {
      console.log(`FAILED ${name}\n    ${(error as Error).message.replaceAll("\n", "\n    ")}`);
      return true;
    }
  });
  console.log(`tests: ${picked.length - failed.length} of ${picked.length} passed`);
  return failed.length === 0;
}

async function checkTypes({ project }: Context): Promise<boolean> {
  const compiler = resolve(Bun.resolveSync("typescript/package.json", import.meta.dir), "..", "bin", "tsc");
  const { exitCode, stdout } = await Bun.$`${process.execPath} ${compiler} -p .`.cwd(project.directory).nothrow().quiet();
  console.log(exitCode === 0 ? "types: ok" : stdout.toString().trimEnd());
  return exitCode === 0;
}

function checkRules({ loaded, project }: Context): boolean {
  const broken = [...brokenRules(loaded.directory), ...unreadable(project.config.design)];
  console.log(broken.length === 0 ? "rules: ok" : broken.join("\n"));
  return broken.length === 0;
}

/** Each returns false if it found a problem. */
export const agentCommands: Record<string, (context: Context) => Promise<boolean | void> | boolean | void> = {
  outline: ({ loaded }) => console.log(outline(loaded.app)),
  map: ({ session, options }) => console.log(toMarkdown(session.replay(options.at))),
  screen: ({ session, options }) => console.log(toText(session.replay(options.at).render(() => {})) || "(empty)"),
  state: showState,
  log: ({ session, options }) => console.log(describeAll(session.replay().log.slice(options.last ? -options.last : 0)) || "Empty"),

  do({ session, args }) {
    const [name, input = "{}"] = required(args, 1, `do feature.action '{"a":1}'`);
    const value = json(input);
    return session.run((app) => void app.apply({ type: "action", name: name!, input: value, by: "agent" }));
  },
  press({ session, args, options }) {
    const [label] = required(args, 1, `press "Label"`);
    return session.run((app) => app.use(label!, "Press", (props) => props.onPress(), where(options)), {
      step: `t.press(${JSON.stringify(label)}${whereArg(options)});`,
    });
  },
  type({ session, args, options }) {
    const [label, text] = required(args, 2, `type "Label" "text"`);
    return session.run((app) => app.use(label!, "Input", (props) => props.onChange(text), where(options)), {
      step: `t.type(${JSON.stringify(label)}, ${JSON.stringify(text)}${whereArg(options)});`,
    });
  },
  submit({ session, args, options }) {
    const [label] = required(args, 1, `submit "Label"`);
    return session.run((app) => app.use(label!, "Input", (props) => props.onSubmit?.(), where(options)), {
      step: `t.submit(${JSON.stringify(label)}${whereArg(options)});`,
    });
  },
  choose({ session, args, options }) {
    const [label, value] = required(args, 2, `choose "Label" "value"`);
    return session.run((app) => app.choose(label!, value!, where(options)), {
      step: `t.choose(${JSON.stringify(label)}, ${JSON.stringify(value)}${whereArg(options)});`,
    });
  },
  draw({ session, args, options }) {
    const [label, path] = required(args, 2, `draw "Label" "M10 10 L90 40"`);
    const lines = linesOf(path!);
    const drawSteps = lines.map((pts) => `t.draw(${JSON.stringify(label)}, ${JSON.stringify(pts)}${whereArg(options)});`).join("\n  ");
    return session.run((app) => app.draw(label!, lines, where(options)), { step: drawSteps });
  },
  wait({ session, args }) {
    const ms = duration(args[0]);
    return session.run((app) => app.wait(ms), { step: `t.wait(${ms / 1000});` });
  },
  sleep({ session, args }) {
    const ms = duration(args[0]);
    return session.run((app) => app.sleep(ms), { step: `t.sleep(${ms / 1000});` });
  },
  async assert({ session, args, options }) {
    const [text] = required(args, 1, `assert "text"`);
    const elements = session.replay().render(() => {});
    const rendered = options.in ? toText(findGroup(elements, options.in).props.children) : toText(elements);
    if (!rendered.includes(text!)) {
      console.log(`Assertion failed: expected ${JSON.stringify(text)}${options.in ? ` in "${options.in}"` : ""} on screen`);
      return false;
    }
    const call = options.in ? `t.sees(${JSON.stringify(text)}, ${JSON.stringify(options.in)});` : `t.sees(${JSON.stringify(text)});`;
    await session.recordStep(call);
    console.log(`ok: ${call}`);
  },
  async "save-test"({ project, session, args }) {
    const [file, name = "recorded flow"] = required(args, 1, `save-test flow.test.ts "Adding a mug updates the cart"`);
    const target = resolve(project.directory, file!);
    const recorded = session.steps.map((s) => s.code);
    if (recorded.length === 0) throw new Error("No semantic steps in this session yet. Run press, type, choose, or assert first");
    const hasAssertion = recorded.some((line) => line.startsWith("t.sees") || line.startsWith("t.equal") || line.startsWith("t.disabled") || line.startsWith("t.enabled"));
    if (!hasAssertion) {
      const visible = toText(session.replay().render(() => {}))
        .split("\n")
        .map((l) => l.trim().replace(/^#\s*/, ""))
        .filter((l) => l.length > 0 && !l.startsWith("["));
      if (visible[0]) recorded.push(`t.sees(${JSON.stringify(visible[0])});`);
    }
    const block = `\ntest(${JSON.stringify(name)}, (t) => {\n${recorded.map((line) => `  ${line}`).join("\n")}\n});\n`;
    await mkdir(dirname(target), { recursive: true });
    if (existsSync(target)) {
      const existing = readFileSync(target, "utf8");
      await Bun.write(target, `${existing.trimEnd()}\n${block}`);
    } else {
      await Bun.write(target, `import { test } from "doomed/test";\n${block}`);
    }
    console.log(`Saved ${recorded.length} steps to ${file}`);
  },
  set({ session, args }) {
    const [name, value] = required(args, 2, `set feature '{"a":1}'`);
    const values = json(value!);
    return session.run((app) => void app.apply({ type: "set", name: name!, value: values }));
  },
  async data({ session, args: [path, value] }) {
    if (value === undefined) return console.log(JSON.stringify(path ? valueAt(session.server, path) : session.server, null, 1));
    const parsed = json(value);
    await session.run((app) => setAt(app.server.data, path!, parsed), { quiet: true });
    console.log(`The server's ${path} is now ${short(parsed)}. The app sees it when it fetches again`);
  },

  hold({ session, args }) {
    const [name] = required(args, 1, "hold feature.name");
    return session.run((app) => void app.held.add(name!), { quiet: true, step: `t.hold(${JSON.stringify(name)});` });
  },
  release({ session, args, options }) {
    const [name] = required(args, 1, "release feature.name");
    const which = (options.nth ?? 1) - 1;
    return session.run((app) => app.release(name!, which), {
      step: which > 0 ? `t.release(${JSON.stringify(name)}, ${which});` : `t.release(${JSON.stringify(name)});`,
    });
  },
  fail({ session, args }) {
    const [name, message = "Server error"] = required(args, 1, `fail feature.name "message"`);
    return session.run((app) => void app.failing.set(name!, message), {
      quiet: true,
      step: `t.fail(${JSON.stringify(name)}, ${JSON.stringify(message)});`,
    });
  },
  succeed({ session, args }) {
    const [name] = required(args, 1, "succeed feature.name");
    return session.run(
      (app) => {
        app.held.delete(name!);
        app.failing.delete(name!);
      },
      { step: `t.succeed(${JSON.stringify(name)});` },
    );
  },

  rewind: ({ session, args }) => session.rewind(Number(required(args, 1, "rewind N")[0])),
  reset: ({ session }) => session.reset(),
  async open({ project, session, args: [path] }) {
    const log = await session.loadRecording(path ?? recordingPath(project.config.id));
    const wrong = log.filter(({ error, failedChecks }) => error || failedChecks.length > 0);
    console.log(`${log.length} steps, ${wrong.length} with an error or a failed check${wrong.length > 0 ? `: ${wrong.map(({ number }) => `#${number}`).slice(0, 20).join(", ")}` : ""}`);
    console.log("Try: log --last 20, screen --at N, state --at N");
  },
  async shot({ project, session, args, options }) {
    const [file] = required(args, 1, "shot file.png");
    await saveScreenshot(session.replay(options.at), project.config, file!, options.theme === "dark");
  },
  async clip({ project, session, args, options }) {
    const [file] = required(args, 1, "clip file.gif");
    await saveClip(session, project.config, file!, {
      from: options.from,
      to: options.to,
      fps: options.fps,
      isDark: options.theme === "dark",
    });
  },

  explore: runExplore,
  test: runTests,
  async check(context) {
    const types = await checkTypes(context);
    const rules = checkRules(context);
    const tests = await runTests({ ...context, args: [] });
    return (await runExplore(context)) && types && rules && tests;
  },
};

export async function runAgentCommand(command: string, project: Project, args: string[], options: AgentOptions): Promise<boolean> {
  const loaded = await loadApp(project);
  const session = await Session.open(project, loaded);
  return (await agentCommands[command]!({ project, loaded, session, args, options })) !== false;
}
