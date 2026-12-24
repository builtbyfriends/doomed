// The commands that an agent uses to run, test and investigate an app without its window.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { AppTest, cases } from "../../src/test";
import { estimatedMetrics } from "../../src/text";
import { createAgent } from "../../src/ui/inspect/agent-bridge";
import { auditEngine, auditMotion, formatAudit, type AuditFinding } from "../../src/ui/inspect/audit";
import { auditDesign, formatDesignAudit, type DesignFinding } from "../../src/ui/inspect/design";
import { short } from "../../src/ui/engine";
import { describeAll, outline, stateText, step, toMarkdown, valueAt } from "../../src/ui/inspect";
import { readRecording, recordingPath } from "../../src/ui/inspect/recording";
import type { RouterFeature } from "../../src/ui/router";
import { findGroup, toText, type Where } from "../../src/ui/screen";
import { Surface } from "../../src/ui/surface";
import { unreadable } from "../../src/ui/tokens";
import { outputPath, type Project } from "../project";
import { analyzeApp, formatAnalysis } from "./analyze";
import { runChaosCli } from "./chaos";
import {
  exploreDetailed,
  replayExplore,
  replayRecordingAgainst,
  runMutationGate,
  stepsToTestSnippet,
  verifyLiveUpgrade,
  type MutationGateReport,
  type TestCaseLike,
} from "./explore";
import {
  buildSignedCheckReceipt,
  computeDoomedTestSuiteSha,
  computeSharedCodeSha,
  computeTestFileConeHash,
  exploreCacheKey,
  inspectSavedShapeCompatibility,
  loadFeatureCache,
  saveFeatureCache,
} from "./feature-cache";
import { loadApp, loadEntry, type LoadedApp } from "./load";
import { linesOf } from "../../src/ui/kit/path";
import { formatRuleViolations, inspectRules } from "./rules";
import { formatOf, renderMotionGallery, renderMotionXRay, saveClip, saveScreenshot } from "./screenshot";
import { Session } from "./session";
import { formatMotionReport } from "../../src/ui/motion/inspect";

export const AGENT_USAGE = `  outline [--deps] [--dead] [--json]  Sync schema, features, dependency graph, and dead-code check
  map [--at N]                   Semantic Markdown UI map: screen controls, live state, sync status, and actions
  screen [--at N]                The screen as text
  state [path] [--at N]          State and synced collections, such as: state db.issues
  audit [--at N] [--theme dark] [--motion] [--design] [--json]  Audit layout, a11y, contrast, hover shift, motion, and experimental design checks
  do feature.action '{"a":1}'    Run an action
  interact widgetId trans '{}'   Run a transition on a defineInteraction widget
  navigate "/path" [--replace]   Navigate a createRouter() screen route
  query [text] [--role R] [--id] Search visible controls, interactions, and options
  press "Label" [--nth 2]        Press a button. With --in "Group", the one in that group
  type "Label" "text"            Change an input
  submit "Label"                 Press Enter in an input
  choose "Label" "value"         Change a choice
  draw "Label" "M10 10 L90 40"   Draw in a canvas, with the path of an SVG
  wait 5s                        Let time pass. Timers run
  sleep 60s                      Let time pass while the computer is asleep. Each timer then runs once, late
  assert "text" [--in "Group"]   Verify text is on screen and record the assertion for save-test
  save-test file.test.ts ["name"] Export the session's semantic steps as a deterministic test file
  log [--last N]                 What happened, what changed, and sync events
  rewind N                       Go back to just after step N and continue from there. 0 is the start
  set feature '{"a":1}'          Put values into feature state
  data [path] ['json']           Inspect or edit simulated sync server collections
  sync                           Inspect sync status, cookie, outbox, rejections, and live peers
  offline / online               Simulate dropping or restoring network connectivity
  push / pull                    Manually trigger a sync push or pull
  reject mutator "code" "msg"    Inject a permanent server rejection on the next push of a mutator
  open [file]                    Load the recording of the app's last run on this computer, or another recording
  shot file.png|jpg [--theme dark] Picture of the screen. Also takes --at N
  clip file.gif [--from 0 --to N] Animated GIF across ticks (macOS). Also takes --fps 6 --theme dark
  motion [file.png] [--at N] [--theme dark] [--json]  Motion X-Ray chronophotograph + choreography report
  motion-gallery [file.png] [--at N] [--theme dark] [--json]  Compare crisp, balanced, expressive, reduced presets
  explore [--runs 300] [--exhaustive] [--max-states N] [--max-depth N] [--replay TOKEN] [--json]  BFS model-check + frontier swarm fuzzing with dm1_ replay tokens
  chaos [--runs 20 --clients 4] [--json]  Multi-client deterministic chaos fuzzer (or --http / --herd / --proxy)
  test ["part of a name"] [--json] Run the tests in files that end in .test.ts
  check [--strict] [--design] [--no-cache] [--receipt [file]] [--json]  Types, rules, audit, saved-shape, feature-cached tests, explore, and optional signed receipt
  reset                          Start again cleanly`;

export interface AgentOptions {
  at?: number;
  from?: number;
  to?: number;
  fps?: number;
  nth?: number;
  in?: string;
  last?: number;
  runs?: number;
  exhaustive?: boolean;
  maxStates?: number;
  maxDepth?: number;
  clients?: number;
  steps?: number;
  seed?: number;
  profile?: string;
  http?: boolean;
  herd?: boolean;
  proxy?: boolean;
  port?: number;
  host?: string;
  theme?: string;
  json?: boolean;
  deps?: boolean;
  dead?: boolean;
  motion?: boolean;
  design?: boolean;
  replay?: string;
  against?: string;
  recording?: string;
  strict?: boolean;
  noCache?: boolean;
  receipt?: string;
  signReceipt?: boolean;
  mutationGate?: boolean;
  minMutationScore?: number;
  bundleId?: string;
  checkName?: string;
  treeSha?: string;
  testSuiteSha?: string;
  runnerId?: string;
  role?: string;
  id?: string;
  replace?: boolean;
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
  if (options.replay) {
    const { run, result } = replayExplore(loaded, options.replay);
    const log = await session.load(result.entries);
    const ok = !result.problem;
    if (options.json) {
      console.log(JSON.stringify({ ok, run, replay: options.replay, problem: result.problem, steps: result.steps }));
    } else if (ok) {
      console.log(`explore --replay (run ${run}): passed (${result.steps.length} steps)`);
    } else {
      console.log(`explore --replay (run ${run}): ${result.problem}\n${describeAll(log)}`);
    }
    return ok;
  }
  const runs = options.runs ?? 300;
  const report = await exploreDetailed(loaded, {
    runs,
    exhaustive: options.exhaustive,
    maxStates: options.maxStates,
    maxDepth: options.maxDepth,
  });
  if (!report.found) {
    if (options.json) {
      console.log(
        JSON.stringify({
          ok: true,
          runs: report.swarmRuns,
          exhaustivelyVerified: report.exhaustivelyVerified,
          statesVisited: report.statesVisited,
          transitionsExplored: report.transitionsExplored,
          maxDepthReached: report.maxDepthReached,
          uniqueBuckets: report.uniqueBuckets,
          residualDiscoveryRate: report.residualDiscoveryRate,
          oracleFindings: report.oracleFindings,
        }),
      );
    } else if (report.exhaustivelyVerified) {
      console.log(
        `explore: exhaustively verified (${report.statesVisited} unique states, ${report.transitionsExplored} transitions, depth ${report.maxDepthReached})`,
      );
    } else {
      console.log(
        `explore: ${report.statesVisited} BFS states + ${report.swarmRuns} swarm runs, no failed checks or errors (residual discovery ~${Math.round(report.residualDiscoveryRate * 100)}%)`,
      );
    }
    return true;
  }
  const result = report.found;
  const log = await session.load(result.found.entries);
  const snippet = stepsToTestSnippet(result.found.steps, `explore repro (run ${result.run})`);
  if (options.json) {
    console.log(
      JSON.stringify({
        ok: false,
        run: result.run,
        problem: result.found.problem,
        token: result.token,
        steps: result.found.steps,
        testSnippet: snippet,
        exhaustivelyVerified: report.exhaustivelyVerified,
        statesVisited: report.statesVisited,
        transitionsExplored: report.transitionsExplored,
        oracleFindings: report.oracleFindings,
      }),
    );
  } else {
    const source = result.run === 0 ? "BFS" : `run ${result.run}`;
    console.log(`explore: ${result.found.problem}\nFound via ${source}. The shortest steps are:\n${describeAll(log)}`);
    console.log(`Replay with: doomed explore --replay ${result.token}`);
    console.log(`Test snippet:\n${snippet}`);
    console.log("These steps are now the session. Try: screen --at N, state --at N");
  }
  return false;
}

async function runTests({ project, loaded, args: [only = ""], options }: Context): Promise<boolean> {
  cases.length = 0;
  const files = readdirSync(loaded.directory, { recursive: true }).map(String);
  for (const file of files.filter((name) => name.endsWith(".test.ts") && !name.includes("node_modules")).sort()) {
    await import(resolve(loaded.directory, file));
  }
  const picked = cases.filter(({ name }) => name.includes(only));
  const failures: { name: string; error: string }[] = [];
  for (const { name, run } of picked) {
    try {
      run(new AppTest(loaded.app, loaded.createServer, { design: project.config.design }));
    } catch (error) {
      const msg = (error as Error).message;
      failures.push({ name, error: msg });
      if (!options.json) console.log(`FAILED ${name}\n    ${msg.replaceAll("\n", "\n    ")}`);
    }
  }
  const passed = picked.length - failures.length;
  if (options.json) console.log(JSON.stringify({ ok: failures.length === 0, passed, total: picked.length, failures }));
  else console.log(`tests: ${passed} of ${picked.length} passed`);
  return failures.length === 0;
}

async function checkTypes({ project }: Context): Promise<{ ok: boolean; output: string }> {
  const compiler = resolve(Bun.resolveSync("typescript/package.json", import.meta.dir), "..", "bin", "tsc");
  const { exitCode, stdout } = await Bun.$`${process.execPath} ${compiler} -p .`.cwd(project.directory).nothrow().quiet();
  const output = exitCode === 0 ? "types: ok" : stdout.toString().trimEnd();
  return { ok: exitCode === 0, output };
}

function checkRules({ loaded, project }: Context) {
  const ruleViolations = inspectRules(loaded.directory, project.config.design);
  const contrastIssues = unreadable(project.config.design);
  const broken = [...formatRuleViolations(ruleViolations), ...contrastIssues];
  return { ok: broken.length === 0, ruleViolations, contrastIssues, broken };
}

function runAudit({ project, session, options }: Context): { ok: boolean; findings: AuditFinding[] } {
  const engine = session.replay(options.at);
  const isDark = options.theme === "dark";
  const findings = auditEngine(engine, project.config, { isDark });
  if (options.motion) {
    let stepIndex = Math.max(0, (options.at ?? session.count) - 1);
    const prevEngine = session.replay(stepIndex);
    let activeEngine = prevEngine;
    const surface = new Surface({
      metrics: estimatedMetrics,
      width: project.config.window.width,
      height: project.config.window.height,
      design: project.config.design,
      isDark,
      animate: true,
      render: () => activeEngine.render(() => {}),
      draw() {},
      copy() {},
    });
    try {
      findings.push(...auditMotion(surface, () => { activeEngine = engine; }));
    } finally {
      surface.close();
    }
  }
  const blocking = options.strict ? findings : findings.filter((f) => f.severity === "error");
  return { ok: blocking.length === 0, findings };
}

/** Each returns false if it found a problem. */
export const agentCommands: Record<string, (context: Context) => Promise<boolean | void> | boolean | void> = {
  outline({ project, loaded, options }) {
    if (options.json || options.deps || options.dead) {
      const analysis = analyzeApp(loaded.app, loaded.directory, project.directory);
      if (options.json) {
        console.log(JSON.stringify({ outline: outline(loaded.app), ...analysis }, null, 2));
        return;
      }
      const parts = [outline(loaded.app), formatAnalysis(analysis, { deps: options.deps, dead: options.dead })].filter(Boolean);
      console.log(parts.join("\n\n"));
      return;
    }
    console.log(outline(loaded.app));
  },
  map: ({ session, options }) => console.log(toMarkdown(session.replay(options.at))),
  screen: ({ session, options }) => console.log(toText(session.replay(options.at).render(() => {})) || "(empty)"),
  state: showState,
  log: ({ session, options }) => console.log(describeAll(session.replay().log.slice(options.last ? -options.last : 0)) || "Empty"),

  audit(context) {
    const { ok, findings } = runAudit(context);
    const preset = context.options.design ? "full" : "core";
    const engine = context.session.replay(context.options.at);
    const surface = new Surface({
      metrics: estimatedMetrics,
      width: context.project.config.window.width,
      height: context.project.config.window.height,
      design: context.project.config.design,
      isDark: context.options.theme === "dark",
      render: () => engine.render(() => {}),
      draw() {},
      copy() {},
    });
    let designFindings: DesignFinding[] = [];
    try {
      designFindings = auditDesign(surface, { preset });
    } finally {
      surface.close();
    }
    // Core design rules are non-blocking best-practice guidance by default; `--design` blocks on errors, `--strict` blocks on any finding.
    const designOk = context.options.strict
      ? designFindings.length === 0
      : context.options.design
        ? designFindings.every((f) => f.severity !== "error")
        : true;
    const allOk = ok && designOk;
    if (context.options.json) {
      console.log(JSON.stringify({ ok: allOk, findings, design: { ok: designOk, preset, findings: designFindings }, ...(context.options.design ? { designFindings } : {}) }));
    } else {
      console.log(formatAudit(findings));
      if (context.options.design || designFindings.length > 0) console.log(formatDesignAudit(designFindings));
    }
    return allOk;
  },

  sync({ session, options }) {
    const engine = session.replay(options.at);
    if (!engine.syncStore) return console.log("This app does not use sync");
    const s = engine.syncStore.status();
    console.log(
      JSON.stringify(
        {
          ...s,
          cookie: engine.syncStore.cookie,
          outbox: engine.syncStore.outbox,
          peers: engine.presenceStore?.view().peers ?? [],
        },
        null,
        2,
      ),
    );
  },

  do({ session, args }) {
    const [name, input = "{}"] = required(args, 1, `do feature.action '{"a":1}'`);
    const value = json(input);
    return session.run((app) => void app.apply({ type: "action", name: name!, input: value, by: "agent" }));
  },
  interact({ session, args }) {
    const [id, transition, input = "{}"] = required(args, 2, `interact "select:plan" "toggle" '{}'`);
    const value = json(input);
    return session.run((app) => app.interact(id!, transition!, value), {
      step: `t.interact(${JSON.stringify(id)}, ${JSON.stringify(transition)}, ${JSON.stringify(value)});`,
    });
  },
  navigate({ loaded, session, args, options }) {
    const [path] = required(args, 1, `navigate "/settings"`);
    const routerFeat = loaded.app.features.find((f): f is RouterFeature => Boolean((f as any).router));
    const routerName = routerFeat?.router.name ?? "router";
    const action = `${routerName}.${options.replace ? "replace" : "push"}`;
    return session.run((app) => void app.apply({ type: "action", name: action, input: { path: path! }, by: "agent" }), {
      step: `t.do(${JSON.stringify(action)}, { path: ${JSON.stringify(path)} });`,
    });
  },
  query({ session, args: [text], options }) {
    const engine = session.replay(options.at);
    const matches = createAgent(engine).query({
      ...(text && { text }),
      ...(options.role && { role: options.role }),
      ...(options.id && { id: options.id }),
    });
    if (options.json) {
      console.log(JSON.stringify({ ok: true, matches }, null, 2));
      return;
    }
    if (matches.length === 0) {
      console.log("No matches");
      return;
    }
    console.log(
      matches
        .map((m) => `${m.kind}${m.role ? `[${m.role}]` : ""} ${m.id ? `#${m.id} ` : ""}${JSON.stringify(m.label)}${m.value !== undefined ? ` = ${JSON.stringify(m.value)}` : ""}`)
        .join("\n"),
    );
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
  offline({ session }) {
    return session.run((app) => app.setOffline(), { step: "t.offline();" });
  },
  online({ session }) {
    return session.run((app) => app.setOnline(), { step: "t.online();" });
  },
  push({ session }) {
    return session.run((app) => void app.push(), { step: "t.push();" });
  },
  pull({ session }) {
    return session.run((app) => void app.pull(), { step: "t.pull();" });
  },
  reject({ session, args }) {
    const [mutator, code = "rejected", message = "Rejected by server"] = required(args, 1, `reject updateStatus "conflict" "Locked"`);
    return session.run((app) => void app.nextRejections.set(mutator!, { code, error: message }), {
      quiet: true,
      step: `t.rejectNext(${JSON.stringify(mutator)}, ${JSON.stringify(code)}, ${JSON.stringify(message)});`,
    });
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
    await session.run(
      (app) => {
        if (!app.server) throw new Error("This app has no sync server");
        const next = structuredClone(app.server.data);
        setAt(next, path!, parsed);
        app.server.data = next;
      },
      { quiet: true },
    );
    console.log(`The server's ${path} is now ${short(parsed)}. Run pull to sync it`);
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
  async motion({ project, session, args: [file], options }) {
    const format = file ? formatOf(file) : "png";
    const { report, image } = await renderMotionXRay(session, project.config, {
      at: options.at,
      isDark: options.theme === "dark",
      format,
      includeImage: Boolean(file),
    });
    if (file && image) await Bun.write(file, image);
    console.log(options.json ? JSON.stringify(report) : formatMotionReport(report));
    if (file && image) console.log(file);
  },
  async "motion-gallery"({ project, session, args: [file], options }) {
    const format = file ? formatOf(file) : "png";
    const { variants, image } = await renderMotionGallery(session, project.config, {
      at: options.at,
      isDark: options.theme === "dark",
      format,
      includeImage: Boolean(file),
    });
    if (file && image) await Bun.write(file, image);
    console.log(
      options.json
        ? JSON.stringify({ variants })
        : variants
            .map((v) => `${v.name.padEnd(11)} settle=${v.settleMs}ms overshoot=${Math.round(v.overshootRatio * 100)}% spatial=${v.spatialDisplacementPx}px smoothness=${v.smoothness}`)
            .join("\n"),
    );
    if (file && image) console.log(file);
  },

  explore: runExplore,
  chaos: ({ loaded, options }) => runChaosCli(loaded, options),
  test: runTests,
  async check(context) {
    const startedAt = Date.now();
    const { project, loaded, session, options } = context;
    const analysis = analyzeApp(loaded.app, loaded.directory, project.directory);
    const doomedTestSuiteSha = computeDoomedTestSuiteSha(project, loaded);
    const useCache = !options.noCache && !options.strict;
    const cache = useCache
      ? loadFeatureCache(project, doomedTestSuiteSha)
      : { version: 1 as const, testSuiteSha: doomedTestSuiteSha, tests: {} };

    const types = await checkTypes(context);
    const rules = checkRules(context);
    const audit = runAudit(context);
    const designPreset = options.design ? "full" : "core";
    let designFindings: DesignFinding[] = [];
    {
      const engine = session.replay(options.at);
      const surface = new Surface({
        metrics: estimatedMetrics,
        width: project.config.window.width,
        height: project.config.window.height,
        design: project.config.design,
        isDark: options.theme === "dark",
        render: () => engine.render(() => {}),
        draw() {},
        copy() {},
      });
      try {
        designFindings = auditDesign(surface, { preset: designPreset });
      } finally {
        surface.close();
      }
    }
    // Always-on core checks emit non-blocking best-practice warnings unless `--strict` or `--design` (blocking on errors).
    const designOk = options.strict
      ? designFindings.length === 0
      : options.design
        ? designFindings.every((f) => f.severity !== "error")
        : true;
    const savedShape = await inspectSavedShapeCompatibility(project, loaded);

    // Optional Layer 4 behavioral live-upgrade & historical recording verification
    const liveUpgrade = options.against
      ? verifyLiveUpgrade(await loadEntry(resolve(project.directory, options.against)), loaded)
      : undefined;
    const recordingReplay = options.recording
      ? replayRecordingAgainst(readRecording(resolve(project.directory, options.recording)), loaded)
      : undefined;

    // Run tests with feature-cone incremental caching (invalidated when the test suite or shared code changes).
    const testFiles = readdirSync(loaded.directory, { recursive: true })
      .map(String)
      .map((f) => f.replaceAll("\\", "/"))
      .filter((name) => name.endsWith(".test.ts") && !name.includes("node_modules"))
      .sort();
    // Verdicts are only for the code that they were made with.
    const codeSha = `${doomedTestSuiteSha}:${computeSharedCodeSha(project, loaded, analysis, testFiles)}`;

    const testFailures: { name: string; error: string }[] = [];
    let totalTests = 0;
    let passedTests = 0;
    let cachedTests = 0;
    const cachedFeatures = new Set<string>();

    for (const file of testFiles) {
      const { coneHash, coveredFeatures } = computeTestFileConeHash(project, loaded.directory, file, analysis, codeSha);
      const cached = useCache ? cache.tests[file] : undefined;
      if (cached && cached.coneHash === coneHash && cached.passed === cached.total) {
        totalTests += cached.total;
        passedTests += cached.passed;
        cachedTests += cached.passed;
        for (const feat of coveredFeatures) cachedFeatures.add(feat);
        continue;
      }

      cases.length = 0;
      const abs = resolve(loaded.directory, file);
      await import(`${abs}?doomed_cone=${coneHash}`);
      let fileFailures = 0;
      const fileTotal = cases.length;
      for (const { name, run } of cases) {
        try {
          run(new AppTest(loaded.app, loaded.createServer, { design: project.config.design }));
        } catch (error) {
          fileFailures++;
          const msg = (error as Error).message;
          testFailures.push({ name, error: msg });
          if (!options.json) console.log(`FAILED ${name}\n    ${msg.replaceAll("\n", "\n    ")}`);
        }
      }
      const filePassed = fileTotal - fileFailures;
      totalTests += fileTotal;
      passedTests += filePassed;
      if (fileFailures === 0) {
        cache.tests[file] = { coneHash, passed: filePassed, total: fileTotal, timestamp: Date.now() };
      } else {
        delete cache.tests[file];
      }
    }

    const exploreRuns = options.runs ?? 300;
    const expKey = exploreCacheKey(analysis, codeSha, exploreRuns);
    let exploreCached = false;
    let exploreReport: Awaited<ReturnType<typeof exploreDetailed>> | undefined;
    if (useCache && cache.explore?.key === expKey && cache.explore.runs >= exploreRuns && !options.exhaustive) {
      exploreCached = true;
    } else {
      exploreReport = await exploreDetailed(loaded, {
        runs: exploreRuns,
        exhaustive: options.exhaustive,
        maxStates: options.maxStates,
        maxDepth: options.maxDepth,
      });
      if (exploreReport.found) {
        await session.load(exploreReport.found.found.entries);
        delete cache.explore;
      } else {
        cache.explore = { key: expKey, runs: exploreRuns, timestamp: Date.now() };
      }
    }
    const exploreFound = exploreReport?.found;

    if (types.ok && rules.ok && audit.ok) {
      await saveFeatureCache(project, cache);
    }

    const testsOk = testFailures.length === 0;
    const exploreOk = !exploreFound;
    const liveUpgradeOk = !liveUpgrade || liveUpgrade.ok;
    const recordingOk = !recordingReplay || recordingReplay.ok;
    const baseOk = types.ok && rules.ok && audit.ok && designOk && savedShape.compatible && liveUpgradeOk && recordingOk && testsOk && exploreOk;

    // Layer 5: Anti-reward-hacking semantic mutation gate (enabled automatically on `--sign-receipt` or `--mutation-gate`).
    const wantReceipt = Boolean(options.receipt || options.signReceipt);
    const wantMutationGate = Boolean(options.mutationGate || wantReceipt);
    let mutation: MutationGateReport | undefined;
    if (wantMutationGate && baseOk) {
      const allTestCases: TestCaseLike[] = [];
      for (const file of testFiles) {
        cases.length = 0;
        const abs = resolve(loaded.directory, file);
        await import(`${abs}?doomed_mut=${codeSha}`);
        for (const tc of cases) allTestCases.push({ name: tc.name, run: tc.run });
      }
      mutation = runMutationGate(loaded, allTestCases, project.config.design, {
        ...(options.minMutationScore !== undefined ? { minKillRate: options.minMutationScore } : {}),
      });
    }
    const mutationOk = !mutation || mutation.ok;
    const ok = baseOk && mutationOk;
    const durationMs = Date.now() - startedAt;

    const receiptPath = options.receipt || outputPath(project, "check-receipt.json");
    const logLines: string[] = [
      types.output,
      rules.ok ? "rules: ok" : rules.broken.join("\n"),
      formatAudit(audit.findings),
      ...(options.design || designFindings.length > 0 ? [formatDesignAudit(designFindings)] : []),
      savedShape.compatible ? "saved-shape: ok" : `saved-shape: ${savedShape.issues.join("; ")}`,
      ...(liveUpgrade
        ? [
            liveUpgrade.ok
              ? `live-upgrade: ok (${liveUpgrade.statesTested} dirty vN states, ${liveUpgrade.dirtyOutboxStatesTested} with pending outbox)`
              : `live-upgrade: FAILED [${liveUpgrade.failure?.phase}] ${liveUpgrade.failure?.message}`,
          ]
        : []),
      ...(recordingReplay
        ? [
            recordingReplay.ok
              ? `recording-replay: ok (${recordingReplay.entriesReplayed} entries)`
              : `recording-replay: FAILED at entry #${(recordingReplay.failure?.entryIndex ?? 0) + 1}: ${recordingReplay.failure?.message}`,
          ]
        : []),
      `tests: ${passedTests} of ${totalTests} passed${cachedTests > 0 ? ` (${cachedTests} cached)` : ""}`,
      exploreOk
        ? exploreReport?.exhaustivelyVerified
          ? `explore: exhaustively verified (${exploreReport.statesVisited} states, ${exploreReport.transitionsExplored} transitions)`
          : `explore: ${exploreRuns} runs, no failed checks or errors${exploreCached ? " (cached)" : ""}`
        : `explore: ${exploreFound!.found.problem} (replay: doomed explore --replay ${exploreFound!.token})`,
      ...(mutation
        ? [
            mutation.ok
              ? `mutation-gate: ok (${mutation.killedMutants}/${mutation.totalMutants} killed, ${Math.round(mutation.killRate * 100)}%, ${mutation.durationMs}ms)`
              : `mutation-gate: FAILED (${mutation.killedMutants}/${mutation.totalMutants} killed, ${Math.round(mutation.killRate * 100)}% < ${Math.round(mutation.minKillRate * 100)}% required; survived: ${mutation.survived.slice(0, 5).map((s) => `${s.feature}.${s.target}[${s.kind}]`).join(", ")})`,
          ]
        : []),
    ];

    let signedReceipt: Awaited<ReturnType<typeof buildSignedCheckReceipt>> | undefined;
    if (wantReceipt) {
      signedReceipt = await buildSignedCheckReceipt({
        project,
        analysis,
        doomedTestSuiteSha,
        cachedFeatures,
        savedShape,
        checks: {
          types: { ok: types.ok },
          rules: { ok: rules.ok, violations: rules.ruleViolations.length, contrast: rules.contrastIssues.length },
          audit: {
            ok: audit.ok,
            errors: audit.findings.filter((f) => f.severity === "error").length,
            warnings: audit.findings.filter((f) => f.severity === "warning").length,
          },
          tests: { ok: testsOk, passed: passedTests, total: totalTests, cached: cachedTests },
          explore: { ok: exploreOk, runs: exploreRuns, cached: exploreCached, token: exploreFound?.token ?? null },
          ...(mutation
            ? {
                mutation: {
                  ok: mutation.ok,
                  killed: mutation.killedMutants,
                  total: mutation.totalMutants,
                  killRate: mutation.killRate,
                  minKillRate: mutation.minKillRate,
                },
              }
            : {}),
        },
        ok,
        durationMs,
        logTail: logLines.join("\n"),
        bundleId: options.bundleId,
        checkName: options.checkName,
        treeShaOverride: options.treeSha,
        testSuiteShaOverride: options.testSuiteSha,
        runnerId: options.runnerId,
      });
      await mkdir(dirname(resolve(project.directory, receiptPath)), { recursive: true });
      await Bun.write(resolve(project.directory, receiptPath), JSON.stringify(signedReceipt, null, 2));
    }

    if (options.json) {
      const remediation: string[] = [];
      const next_actions: { command: string; description: string }[] = [];
      if (ok) {
        if (signedReceipt) {
          next_actions.push(
            {
              command: `vein land --config train.json --doomed-receipt ${receiptPath} --intent "<summary>" --sync`,
              description: "Land verified commit through Vein using the signed Doomed receipt",
            },
            {
              command: "doomed publish --channel canary --require-receipt --json",
              description: "Publish receipt-verified delta update to the canary channel",
            },
          );
        } else {
          next_actions.push(
            {
              command: "doomed check --sign-receipt --json",
              description: "Sign an Ed25519/SSHSIG check receipt for Vein landing or canary publish",
            },
            {
              command: "doomed dev",
              description: "Launch desktop app with instant state-preserving HMR",
            },
          );
        }
      } else {
        if (!types.ok) {
          remediation.push("Fix TypeScript compiler errors reported in `types.output`.");
        }
        if (!rules.ok) {
          for (const v of rules.ruleViolations.slice(0, 5)) {
            remediation.push(`${v.file}:${v.line} [${v.rule}] ${v.correction} — example: ${v.fixExample}`);
          }
          for (const c of rules.contrastIssues.slice(0, 3)) {
            remediation.push(c);
          }
          const topics = [...new Set(rules.ruleViolations.map((v) => v.guideTopic))];
          for (const t of topics.slice(0, 2)) {
            next_actions.push({ command: `doomed guide ${t} --json`, description: `Read ${t} rules and worked examples` });
          }
        }
        if (!audit.ok) {
          remediation.push("Fix blocking layout/a11y/contrast findings from `audit.findings`.");
          next_actions.push({ command: "doomed audit --json", description: "Inspect detailed layout and contrast findings" });
        }
        if (designFindings && !designOk) {
          for (const f of designFindings.filter((item) => options.strict || item.severity === "error").slice(0, 5)) {
            remediation.push(`[${f.family}/${f.rule}] ${f.detail} — fix: ${f.fix}`);
          }
          next_actions.push({ command: "doomed audit --design --json", description: "Inspect experimental design checks and admissible fixes" });
        }
        if (!savedShape.compatible) {
          remediation.push(`Add \`was(...)\` migrations or \`dropped\` entries: ${savedShape.issues.join("; ")}`);
          next_actions.push({ command: "doomed guide evolution --json", description: "Read schema evolution (`was` / `dropped`) guide" });
        }
        if (liveUpgrade && !liveUpgrade.ok && liveUpgrade.failure) {
          remediation.push(`Live upgrade hot-swap failed (${liveUpgrade.failure.phase}): ${liveUpgrade.failure.message}`);
          next_actions.push({ command: "doomed guide evolution --json", description: "Fix live hot-swap migration or pending outbox handling" });
        }
        if (recordingReplay && !recordingReplay.ok && recordingReplay.failure) {
          remediation.push(`Historical recording replay failed: ${recordingReplay.failure.message}`);
        }
        if (!testsOk) {
          remediation.push(`Fix ${testFailures.length} failing test(s) in \`tests.failures\`.`);
          next_actions.push({ command: "doomed test --json", description: "Re-run deterministic test suite" });
        }
        if (!exploreOk && exploreFound) {
          remediation.push(`Invariant failure during explore: ${exploreFound.found.problem}`);
          next_actions.push({
            command: `doomed explore --replay ${exploreFound.token}`,
            description: "Deterministically replay the minimized invariant failure",
          });
        }
        if (mutation && !mutation.ok) {
          const sample = mutation.survived
            .slice(0, 4)
            .map((s) => `${s.feature}.${s.target} (${s.kind})`)
            .join(", ");
          remediation.push(
            `Mutation gate failed (${mutation.killedMutants}/${mutation.totalMutants} killed = ${Math.round(mutation.killRate * 100)}%, requires >= ${Math.round(mutation.minKillRate * 100)}%). Add real assertions in .test.ts or stronger feature \`checks\` covering: ${sample}`,
          );
          next_actions.push({ command: "doomed guide testing --json", description: "Read how to write stronger tests and invariants" });
        }
        if (next_actions.length === 0) {
          next_actions.push({ command: "doomed guide cli --json", description: "Review CLI verification commands" });
        }
      }

      console.log(
        JSON.stringify({
          ok,
          featureGraphHash: analysis.featureGraphHash,
          testSuiteSha: doomedTestSuiteSha,
          types,
          rules: { ok: rules.ok, violations: rules.ruleViolations, contrast: rules.contrastIssues },
          audit,
          design: { ok: designOk, preset: designPreset, findings: designFindings },
          savedShape,
          ...(liveUpgrade ? { liveUpgrade } : {}),
          ...(recordingReplay ? { recordingReplay } : {}),
          ...(mutation ? { mutation } : {}),
          tests: { ok: testsOk, passed: passedTests, total: totalTests, cached: cachedTests, failures: testFailures },
          explore: exploreFound
            ? {
                ok: false,
                run: exploreFound.run,
                problem: exploreFound.found.problem,
                token: exploreFound.token,
                cached: false,
                ...(exploreReport ? { statesVisited: exploreReport.statesVisited, exhaustivelyVerified: exploreReport.exhaustivelyVerified } : {}),
              }
            : {
                ok: true,
                runs: exploreRuns,
                cached: exploreCached,
                ...(exploreReport
                  ? {
                      exhaustivelyVerified: exploreReport.exhaustivelyVerified,
                      statesVisited: exploreReport.statesVisited,
                      transitionsExplored: exploreReport.transitionsExplored,
                      residualDiscoveryRate: exploreReport.residualDiscoveryRate,
                    }
                  : {}),
              },
          ...(signedReceipt ? { receiptPath, receipt: signedReceipt } : {}),
          ...(remediation.length > 0 ? { remediation } : {}),
          next_actions,
        }),
      );
      return ok;
    }

    for (const line of logLines) console.log(line);
    if (signedReceipt) {
      console.log(`receipt: signed (${signedReceipt.veinReceipt.id}) -> ${receiptPath}`);
    }
    return ok;
  },
};

export async function runAgentCommand(command: string, project: Project, args: string[], options: AgentOptions): Promise<boolean> {
  const loaded = await loadApp(project);
  const session = await Session.open(project, loaded);
  return (await agentCommands[command]!({ project, loaded, session, args, options })) !== false;
}
