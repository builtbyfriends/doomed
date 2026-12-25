#!/usr/bin/env bun
// Pluggable headless before/after one-shot UI evaluation runner for Doomed.
// Usage:
//   bun tools/eval-ui/run.ts --arm arm0-baseline --generator claude --seeds 3 --limit 5
//   bun tools/eval-ui/run.ts --arm arm2b-design --generator claude --repair design --max-turns 2
//   bun tools/eval-ui/run.ts --arm smoke-examples --generator fixtures
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { loadProject } from "../../packages/doomed/cli/project";
import { loadApp } from "../../packages/doomed/cli/agent/load";
import { renderScreenshotBytes } from "../../packages/doomed/cli/agent/screenshot";
import { inspectRules } from "../../packages/doomed/cli/agent/rules";
import { estimatedMetrics } from "../../packages/doomed/src/text";
import { Engine } from "../../packages/doomed/src/ui/engine";
import { auditFrame, type AuditFinding } from "../../packages/doomed/src/ui/inspect/audit";
import { Surface } from "../../packages/doomed/src/ui/surface";
import { unreadable } from "../../packages/doomed/src/ui/tokens";
import { analyzePerceptualPng, type PerceptualMetrics } from "./perceptual";

interface PromptSpec {
  id: string;
  category: string;
  title: string;
  prompt: string;
}

interface ViewportSpec {
  name: string;
  width: number;
  height: number;
  isDark: boolean;
}

const VIEWPORTS: readonly ViewportSpec[] = [
  { name: "wide-light", width: 1280, height: 800, isDark: false },
  { name: "wide-dark", width: 1280, height: 800, isDark: true },
  { name: "narrow-light", width: 420, height: 800, isDark: false },
  { name: "narrow-dark", width: 420, height: 800, isDark: true },
];

const REPO = resolve(import.meta.dir, "../..");
const PROMPTS_FILE = resolve(import.meta.dir, "prompts.json");
const RUNS_DIR = resolve(import.meta.dir, "runs");

const { values } = parseArgs({
  options: {
    arm: { type: "string", default: "arm0-baseline" },
    generator: { type: "string", default: "claude" }, // "claude" | "fixtures" | "cmd:<shell command>"
    model: { type: "string" },
    seeds: { type: "string", default: "1" },
    limit: { type: "string" },
    only: { type: "string" },
    repair: { type: "string", default: "none" }, // "none" | "generic" | "design"
    families: { type: "string" }, // optional comma-separated DesignFamily list for ablations
    "from-arm": { type: "string" }, // branch repair/re-eval from an existing arm's generated code (paired baseline)
    "re-eval": { type: "boolean", default: false }, // re-evaluate existing app/src/app.tsx files in --arm without regenerating
    "max-turns": { type: "string", default: "1" },
    concurrency: { type: "string", default: "4" },
    "no-shots": { type: "boolean", default: false },
  },
});

const DOOMED_CONTEXT = [
  readFileSync(join(REPO, "packages/doomed/AGENTS.md"), "utf8"),
  readFileSync(join(REPO, "packages/doomed/docs/guide/ui.md"), "utf8"),
].join("\n\n---\n\n");

function buildOneShotPrompt(spec: PromptSpec, seed: number): string {
  return `You are building a single-screen Doomed TypeScript app in one shot.
Follow Doomed's exact API and rules below. Output ONLY a single TypeScript TSX module (no markdown fences, no commentary) that default-exports \`app({ title, features, view })\` and optionally named-exports \`design\` (a Doomed \`Design\` object).
- Put realistic, domain-authentic sample data directly in feature state defaults so the initial render looks complete and alive.
- Use \`import { ... } from "doomed";\` (never React, hooks, async, fetch, Date.now, Math.random, or raw CSS).
- Aim for calm, high-craft visual design, crisp hierarchy, balanced spacing, and effortless readability in both light and dark themes.
- Variation seed: ${seed}

DOOMED REFERENCE:
${DOOMED_CONTEXT}

TASK (${spec.title}):
${spec.prompt}`;
}

function stripFences(raw: string): string {
  const fenced = /```(?:tsx|ts|typescript)?\n([\s\S]*?)```/.exec(raw);
  return (fenced ? fenced[1]! : raw).trim();
}

async function generateCode(promptText: string, generator: string, model?: string): Promise<string> {
  if (generator === "claude") {
    const args = ["claude", "-p", promptText, "--output-format", "text", "--tools", "", "--no-session-persistence"];
    if (model) args.push("--model", model);
    const proc = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (code !== 0) throw new Error(`claude exited ${code}: ${stderr.trim()}`);
    return stripFences(stdout);
  }
  if (generator.startsWith("cmd:")) {
    const cmd = generator.slice(4);
    const proc = Bun.spawn(["sh", "-lc", cmd], { stdin: new Blob([promptText]), stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (code !== 0) throw new Error(`generator cmd exited ${code}: ${stderr.trim()}`);
    return stripFences(stdout);
  }
  throw new Error(`Unknown generator "${generator}". Use "claude", "fixtures", or "cmd:<command>".`);
}

let scaffoldSeq = 0;
function scaffoldTempApp(dir: string, title: string, appTsx: string): string {
  const rev = ++scaffoldSeq;
  // Write canonical dir/src/app.tsx for diffs/--from-arm AND a fresh revisioned directory so loadProject never hits Bun's ESM path cache.
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src/app.tsx"), appTsx, "utf8");
  const evalDir = join(dir, `.rev-${rev}`);
  mkdirSync(join(evalDir, "src"), { recursive: true });
  writeFileSync(join(evalDir, "src/app.tsx"), appTsx, "utf8");
  writeFileSync(
    join(evalDir, "doomed.config.ts"),
    `import { defineConfig } from "doomed";
import * as appMod from "./src/app";
export default defineConfig({
  id: "com.doomed.eval",
  name: ${JSON.stringify(title)},
  version: "0.1.0",
  entry: "src/app.tsx",
  window: { width: 1280, height: 800 },
  design: (appMod as any).design,
});
`,
    "utf8",
  );
  writeFileSync(
    join(evalDir, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ESNext",
          module: "ESNext",
          moduleResolution: "bundler",
          jsx: "react-jsx",
          jsxImportSource: "doomed",
          strict: true,
          noEmit: true,
          paths: { doomed: [join(REPO, "packages/doomed/src/index.ts")] },
        },
        include: ["doomed.config.ts", "src/**/*"],
      },
      null,
      2,
    ),
    "utf8",
  );
  return evalDir;
}

interface EvalRunRecord {
  promptId: string;
  category: string;
  title: string;
  seed: number;
  arm: string;
  compiled: boolean;
  compileError?: string;
  ruleViolations: number;
  contrastIssues: number;
  auditErrors: number;
  auditWarnings: number;
  designErrors: number;
  designWarnings: number;
  findings: Record<string, AuditFinding[]>;
  designFindings: Record<string, unknown[]>;
  ruleViolationList?: unknown[];
  contrastIssueList?: string[];
  turns?: number;
  gateReverts?: number;
  perceptual?: Record<string, PerceptualMetrics>;
  shots: Record<string, string>;
  elapsedMs: number;
}

function dedupeFeedback(record: EvalRunRecord, activeFamilies?: Set<string>) {
  const seenAudit = new Set<string>();
  const auditFindings: { viewport: string; rule: string; severity: string; detail: string }[] = [];
  for (const [vp, list] of Object.entries(record.findings)) {
    for (const f of list) {
      const key = `${f.rule}:${f.label ?? ""}:${f.detail}`;
      if (seenAudit.has(key)) continue;
      seenAudit.add(key);
      auditFindings.push({ viewport: vp, rule: f.rule, severity: f.severity, detail: f.detail });
    }
  }
  const seenDesign = new Set<string>();
  const designFindings: { viewport: string; family: string; rule: string; severity: string; detail: string; fix: string }[] = [];
  for (const [vp, list] of Object.entries(record.designFindings)) {
    for (const raw of list as any[]) {
      if (activeFamilies && !activeFamilies.has(raw.family)) continue;
      const key = `${raw.rule}:${raw.label ?? ""}:${raw.detail}`;
      if (seenDesign.has(key)) continue;
      seenDesign.add(key);
      designFindings.push({ viewport: vp, family: raw.family, rule: raw.rule, severity: raw.severity, detail: raw.detail, fix: raw.fix });
    }
  }
  return {
    ...(record.compileError ? { compileError: record.compileError } : {}),
    ...(record.ruleViolationList?.length ? { ruleViolations: record.ruleViolationList } : {}),
    ...(record.contrastIssueList?.length ? { contrastIssues: record.contrastIssueList } : {}),
    auditFindings: auditFindings.slice(0, 12),
    designFindings: designFindings.slice(0, 15),
  };
}

async function evaluateProjectDir(
  projectDir: string,
  outDir: string,
  meta: { promptId: string; category: string; title: string; seed: number; arm: string },
  takeShots: boolean,
): Promise<EvalRunRecord> {
  const started = performance.now();
  mkdirSync(outDir, { recursive: true });

  // Optional dynamic import of experimental auditDesign once Phase 2 lands.
  let auditDesignFn: ((surface: Surface, opts?: any) => any[]) | undefined;
  try {
    const mod = await import("../../packages/doomed/src/ui/inspect/design");
    auditDesignFn = mod.auditDesign;
  } catch {}

  const record: EvalRunRecord = {
    ...meta,
    compiled: false,
    ruleViolations: 0,
    contrastIssues: 0,
    auditErrors: 0,
    auditWarnings: 0,
    designErrors: 0,
    designWarnings: 0,
    findings: {},
    designFindings: {},
    perceptual: {},
    shots: {},
    elapsedMs: 0,
  };

  try {
    const project = await loadProject(projectDir);
    const loaded = await loadApp(project);
    const rvs = inspectRules(loaded.directory);
    const cis = unreadable(project.config.design);
    record.ruleViolations = rvs.length;
    record.contrastIssues = cis.length;
    record.ruleViolationList = rvs;
    record.contrastIssueList = cis;

    for (const vp of VIEWPORTS) {
      const engine = new Engine(loaded.app, undefined, false, false);
      const surface = new Surface({
        metrics: estimatedMetrics,
        width: vp.width,
        height: vp.height,
        design: project.config.design,
        isDark: vp.isDark,
        render: () => engine.render(() => {}),
        draw() {},
        copy() {},
      });
      try {
        const f = auditFrame(surface);
        record.findings[vp.name] = f;
        record.auditErrors += f.filter((x) => x.severity === "error").length;
        record.auditWarnings += f.filter((x) => x.severity === "warning").length;

        if (auditDesignFn) {
          const df = auditDesignFn(surface);
          record.designFindings[vp.name] = df;
          record.designErrors += df.filter((x: any) => x.severity === "error").length;
          record.designWarnings += df.filter((x: any) => x.severity === "warning").length;
        }
      } finally {
        surface.close();
      }

      if (takeShots) {
        const shotEngine = new Engine(loaded.app, undefined, false, false);
        const bytes = await renderScreenshotBytes(
          shotEngine,
          { ...project.config, window: { ...project.config.window, width: vp.width, height: vp.height } },
          vp.isDark,
          "png",
        );
        const file = join(outDir, `${vp.name}.png`);
        await Bun.write(file, bytes);
        record.shots[vp.name] = `${vp.name}.png`;
        record.perceptual![vp.name] = analyzePerceptualPng(bytes);
      }
    }
    record.compiled = true;
  } catch (error) {
    record.compiled = false;
    record.compileError = error instanceof Error ? error.message : String(error);
  }

  record.elapsedMs = Math.round(performance.now() - started);
  writeFileSync(join(outDir, "result.json"), JSON.stringify(record, null, 2), "utf8");
  return record;
}

async function main(): Promise<void> {
  const arm = values.arm!;
  const generator = values.generator!;
  const takeShots = !values["no-shots"];
  const armDir = join(RUNS_DIR, arm);
  mkdirSync(armDir, { recursive: true });

  const results: EvalRunRecord[] = [];

  if (generator === "fixtures") {
    const examples = ["shop", "sink", "seven-years"].filter((e) => existsSync(join(REPO, "examples", e, "doomed.config.ts")));
    for (const ex of examples) {
      const exDir = join(REPO, "examples", ex);
      const outDir = join(armDir, `${ex}-s1`);
      console.log(`[eval-ui] fixture ${ex} -> ${arm}`);
      const rec = await evaluateProjectDir(
        exDir,
        outDir,
        { promptId: ex, category: "example-fixture", title: ex, seed: 1, arm },
        takeShots,
      );
      results.push(rec);
      console.log(
        `  compiled=${rec.compiled} audit=${rec.auditErrors}E/${rec.auditWarnings}W design=${rec.designErrors}E/${rec.designWarnings}W (${rec.elapsedMs}ms)`,
      );
    }
  } else {
    let prompts = JSON.parse(readFileSync(PROMPTS_FILE, "utf8")) as PromptSpec[];
    if (values.only) {
      const wanted = new Set(values.only.split(",").map((s) => s.trim()));
      prompts = prompts.filter((p) => wanted.has(p.id) || wanted.has(p.category));
    }
    if (values.limit) prompts = prompts.slice(0, Number(values.limit));

    const seeds = Math.max(1, Number(values.seeds ?? "1"));
    const repairMode = values["re-eval"] ? "none" : (values.repair ?? "none");
    const maxTurns = values["re-eval"] ? 1 : Math.max(1, Number(values["max-turns"] ?? "1"));
    const fromArm = values["re-eval"] ? arm : values["from-arm"];
    const activeFamilies = values.families
      ? new Set(values.families.split(",").map((s) => s.trim()).filter(Boolean))
      : undefined;
    const concurrency = Math.max(1, Number(values.concurrency ?? "4"));

    const tasks: { spec: PromptSpec; seed: number }[] = [];
    for (const spec of prompts) {
      for (let seed = 1; seed <= seeds; seed++) tasks.push({ spec, seed });
    }

    let cursor = 0;
    const worker = async () => {
      while (cursor < tasks.length) {
        const { spec, seed } = tasks[cursor++]!;
        const runKey = `${spec.id}-s${seed}`;
        const outDir = join(armDir, runKey);
        const appDir = join(outDir, "app");
        mkdirSync(appDir, { recursive: true });
        console.log(`[eval-ui] ${arm} :: ${runKey} (generator=${generator}, repair=${repairMode}${fromArm ? `, from=${fromArm}` : ""})`);

        let code: string;
        if (fromArm) {
          const srcFile = join(RUNS_DIR, fromArm, runKey, "app", "src", "app.tsx");
          if (!existsSync(srcFile)) throw new Error(`--from-arm ${fromArm} missing ${srcFile}`);
          code = readFileSync(srcFile, "utf8");
        } else {
          code = await generateCode(buildOneShotPrompt(spec, seed), generator, values.model);
        }
        const evalDir1 = scaffoldTempApp(appDir, spec.title, code);
        let best = await evaluateProjectDir(evalDir1, outDir, { promptId: spec.id, category: spec.category, title: spec.title, seed, arm }, takeShots);
        let bestCode = code;
        let turnsUsed = 1;
        let gateReverts = 0;

        // Compute-matched repair loop with monotonic accept gate (rejects patches that increase error counts).
        if (repairMode !== "none" && maxTurns > 1) {
          for (let turn = 2; turn <= maxTurns; turn++) {
            const fbObj = dedupeFeedback(best, activeFamilies);
            // Skip repair if mechanical audit is already completely clean and compiled.
            if (
              repairMode === "design" &&
              best.compiled &&
              !fbObj.ruleViolations?.length &&
              !fbObj.contrastIssues?.length &&
              fbObj.auditFindings.length === 0 &&
              fbObj.designFindings.length === 0
            ) {
              break;
            }
            turnsUsed = turn;
            const feedback =
              repairMode === "design"
                ? JSON.stringify(fbObj, null, 2)
                : "Critique your own Doomed UI for visual hierarchy, spacing, alignment, typography, color restraint, dark/light readability, and usability across desktop (1280x800) and narrow (420x800) viewports, then return an improved version.";
            const repairPrompt = `Fix and improve the following Doomed app. Return ONLY the complete updated TypeScript TSX module (no markdown fences, no commentary). Preserve all realistic sample data and Doomed API rules.\n\nFEEDBACK:\n${feedback}\n\nCURRENT CODE:\n${bestCode}`;
            const candidateCode = await generateCode(repairPrompt, generator, values.model);
            const candDir = scaffoldTempApp(appDir, spec.title, candidateCode);
            const candidate = await evaluateProjectDir(
              candDir,
              outDir,
              { promptId: spec.id, category: spec.category, title: spec.title, seed, arm },
              takeShots,
            );
            const scoreOf = (r: EvalRunRecord) => {
              const df = activeFamilies
                ? Object.values(r.designFindings).flat().filter((x: any) => activeFamilies.has(x.family))
                : Object.values(r.designFindings).flat();
              const dErr = df.filter((x: any) => x.severity === "error").length;
              const dWarn = df.length - dErr;
              return (r.compiled ? 0 : 1000) + r.ruleViolations * 25 + r.contrastIssues * 25 + r.auditErrors * 10 + dErr * 5 + dWarn;
            };
            // Generic critique arm accepts any compiling improved draft (no mechanical gate); design arm enforces monotonic accept gate.
            const accept =
              repairMode === "generic"
                ? candidate.compiled || !best.compiled
                : scoreOf(candidate) <= scoreOf(best);
            if (accept) {
              best = candidate;
              bestCode = candidateCode;
            } else {
              gateReverts++;
              const revDir = scaffoldTempApp(appDir, spec.title, bestCode);
              best = await evaluateProjectDir(revDir, outDir, { promptId: spec.id, category: spec.category, title: spec.title, seed, arm }, takeShots);
            }
          }
        }
        best.turns = turnsUsed;
        best.gateReverts = gateReverts;
        writeFileSync(join(outDir, "result.json"), JSON.stringify(best, null, 2), "utf8");
        results.push(best);
        console.log(
          `  ${runKey}: compiled=${best.compiled} rules=${best.ruleViolations} audit=${best.auditErrors}E/${best.auditWarnings}W design=${best.designErrors}E/${best.designWarnings}W reverts=${gateReverts} (${best.elapsedMs}ms)`,
        );
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));
    results.sort((a, b) => `${a.promptId}-s${a.seed}`.localeCompare(`${b.promptId}-s${b.seed}`));
  }

  writeFileSync(join(armDir, "summary.json"), JSON.stringify({ arm, createdAt: new Date().toISOString(), results }, null, 2), "utf8");
  console.log(`\nSaved ${results.length} runs to ${join(armDir, "summary.json")}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
