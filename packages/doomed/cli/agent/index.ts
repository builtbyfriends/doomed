// The commands that an agent uses to run, test and investigate an app without its window.
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { AppTest, cases } from "../../src/test";
import { short } from "../../src/ui/engine";
import type { Feature } from "../../src/ui/feature";
import { describe, describeShape } from "../../src/ui/fields";
import { recordingPath } from "../../src/ui/recording";
import { toText } from "../../src/ui/screen";
import type { Project } from "../project";
import { explore } from "./explore";
import { loadApp, type LoadedApp } from "./load";
import { brokenRules } from "./rules";
import { describeAll, Session } from "./session";
import { saveScreenshot } from "./screenshot";

export const AGENT_USAGE = `  outline                        The app's features: state, actions, reads, writes, timers, checks
  screen [--at N]                The screen as text
  state [path] [--at N]          State and fetched data, such as: state shop.cart
  do feature.action '{"a":1}'    Run an action
  press "Label" [--nth 2]        Press a button
  type "Label" "text"            Change an input
  submit "Label"                 Press Enter in an input
  choose "Label" "value"         Change a choice
  wait 5s                        Let time pass. Timers run
  sleep 60s                      Let time pass while the computer is asleep. Each timer then runs once, late
  log [--last N]                 What happened, what changed, and requests
  rewind N                       Go back to just after step N and continue from there. 0 is the start
  set feature '{"a":1}'          Put values into the state, to look at a situation
  data [path] ['json']           What the test server has. With a value, change it, as another person or device could
  hold feature.name              Keep replies to a read or write waiting
  release feature.name [--nth 2] Let one of them arrive
  fail feature.name "message"    Make replies fail
  succeed feature.name           End hold and fail
  open [file]                    Load the recording of the app's last run on this computer, or another recording
  shot file.png [--at N]         A picture of the screen (macOS)
  explore [--runs 300]           Use the app at random, and look for failed checks
  test ["part of a name"]        Run the tests in files that end in .test.ts
  check                          Types, rules, tests and explore. Run this after each change
  reset                          Start again. Holds and failures stay, so you can test the first load`;

export interface AgentOptions {
  at?: number;
  nth?: number;
  last?: number;
  runs?: number;
}

interface Context {
  project: Project;
  loaded: LoadedApp;
  session: Session;
  args: string[];
  options: AgentOptions;
}

const UNITS: Record<string, number> = { ms: 1, s: 1_000, m: 60_000, h: 3_600_000 };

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

function outline({ feature, definition }: Feature): string {
  const { uses, state, actions, reads, writes, timers, checks } = definition;
  const lines = (kind: string, items: object = {}, text: (name: string, item: any) => string = (name) => name) =>
    Object.entries(items).map(([name, item]) => `  ${kind.padEnd(8)}${text(name, item)}`);
  return [
    `feature ${feature}${uses ? ` (uses ${Object.keys(uses).join(", ")})` : ""}`,
    `  state   ${describeShape(state) || "none"}`,
    ...lines("action", actions, (name, { input }) => `${name}(${describeShape(input)})`),
    ...lines("read", reads, (name, { value }) => `${name}: ${describe(value)}`),
    ...lines("write", writes, (name, { input, queue, wait }) =>
      [`${name}(${describeShape(input)})`, queue && `in queue ${queue}`, wait && `waits ${wait} ms`].filter(Boolean).join(", "),
    ),
    ...lines("timer", timers),
    ...lines("check", checks),
  ].join("\n");
}

function showState({ loaded, session, args: [path], options }: Context): void {
  const engine = session.replay(options.at);
  const all = Object.fromEntries(
    loaded.app.features.map((feature) => {
      const isWrite = (name: string) => name in (feature.definition.writes ?? {});
      const reads = Object.entries(engine.data(feature)).map(([name, data]) => [name, isWrite(name) ? data : data.ready ? data.value : { status: data.status, error: data.error }]);
      return [feature.feature, { ...engine.state[feature.feature], ...Object.fromEntries(reads) }];
    }),
  );
  if (path) return console.log(JSON.stringify(valueAt(all, path), null, 1));
  for (const [feature, values] of Object.entries(all)) {
    console.log([feature, ...Object.entries(values).map(([name, value]) => `  ${name}: ${short(value, 100)}`)].join("\n"));
  }
}

/** Arrays of records can also be searched by id or name, such as products.Mug.stock. */
function step(value: any, key: string): string | undefined {
  if (value === null || typeof value !== "object") return undefined;
  if (key in value) return key;
  if (!Array.isArray(value)) return undefined;
  const index = value.findIndex((item) => item?.id === key || item?.name === key);
  return index === -1 ? undefined : String(index);
}

function valueAt(root: any, path: string): any {
  return path.split(".").reduce((value, key) => {
    const found = step(value, key);
    if (found === undefined) throw new Error(`There is no ${key} in ${path}`);
    return value[found];
  }, root);
}

function setAt(root: any, path: string, value: any): void {
  const keys = path.split(".");
  const last = keys.pop()!;
  const parent = keys.length > 0 ? valueAt(root, keys.join(".")) : root;
  parent[step(parent, last) ?? last] = value;
}

function runExplore(context: Context): Promise<boolean> | boolean {
  const { loaded, session, options } = context;
  const runs = options.runs ?? 300;
  const result = explore(loaded, runs);
  if (!result) {
    console.log(`explore: ${runs} runs, no failed checks or errors`);
    return true;
  }
  return session.load(result.found.entries).then((log) => {
    console.log(`explore: ${result.found.problem}\nFound on run ${result.run}. The shortest steps are:\n${describeAll(log)}`);
    console.log("These steps are now the session. Try: screen --at N, state --at N");
    return false;
  });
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

function checkRules({ loaded }: Context): boolean {
  const broken = brokenRules(loaded.directory);
  console.log(broken.length === 0 ? "rules: ok" : broken.join("\n"));
  return broken.length === 0;
}

/** Each returns false if it found a problem. */
export const agentCommands: Record<string, (context: Context) => Promise<boolean | void> | boolean | void> = {
  outline: ({ loaded }) => console.log(loaded.app.features.map(outline).join("\n")),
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
    return session.run((app) => app.use(label!, "Press", (props) => props.onPress(), (options.nth ?? 1) - 1));
  },
  type({ session, args, options }) {
    const [label, text] = required(args, 2, `type "Label" "text"`);
    return session.run((app) => app.use(label!, "Input", (props) => props.onChange(text), (options.nth ?? 1) - 1));
  },
  submit({ session, args, options }) {
    const [label] = required(args, 1, `submit "Label"`);
    return session.run((app) => app.use(label!, "Input", (props) => props.onSubmit?.(), (options.nth ?? 1) - 1));
  },
  choose({ session, args, options }) {
    const [label, value] = required(args, 2, `choose "Label" "value"`);
    return session.run((app) => app.choose(label!, value!, (options.nth ?? 1) - 1));
  },
  wait({ session, args }) {
    const ms = duration(args[0]);
    return session.run((app) => app.wait(ms));
  },
  sleep({ session, args }) {
    const ms = duration(args[0]);
    return session.run((app) => app.sleep(ms));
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
    return session.run((app) => void app.held.add(name!), { quiet: true });
  },
  release({ session, args, options }) {
    const [name] = required(args, 1, "release feature.name");
    return session.run((app) => app.release(name!, (options.nth ?? 1) - 1));
  },
  fail({ session, args }) {
    const [name, message = "Server error"] = required(args, 1, `fail feature.name "message"`);
    return session.run((app) => void app.failing.set(name!, message), { quiet: true });
  },
  succeed({ session, args }) {
    const [name] = required(args, 1, "succeed feature.name");
    return session.run((app) => {
      app.held.delete(name!);
      app.failing.delete(name!);
    });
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
    await saveScreenshot(session.replay(options.at), project.config.window, file!);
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
