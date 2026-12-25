// CI doc-drift, token-budget, and security-hygiene linter for AGENTS.md, SKILL.md, and guide docs.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { KNOWN_DOOMED_COMMANDS } from "./guide";

export type DocLintCode =
  | "missing-agents-md"
  | "line-budget-exceeded"
  | "byte-budget-exceeded"
  | "skill-line-budget-exceeded"
  | "hidden-unicode"
  | "dead-local-path"
  | "invalid-skill-frontmatter"
  | "unknown-doomed-command";

export interface DocLintIssue {
  code: DocLintCode;
  file: string;
  line?: number;
  message: string;
  remediation: string;
}

export interface DocLintOptions {
  rootDir: string;
  agentsMd?: string;
  maxAgentsLines?: number;
  maxAgentsBytes?: number;
  maxSkillLines?: number;
  skillsDir?: string;
  docsDir?: string;
}

export interface DocLintReport {
  ok: boolean;
  stats: {
    agentsLines: number;
    agentsBytes: number;
    skillsChecked: number;
    docsChecked: number;
  };
  issues: DocLintIssue[];
  next_actions: { command: string; description: string }[];
}

// Catches zero-width chars, directional/bidi overrides, BOM mid-file, and Unicode Tag block (U+E0000..U+E007F).
const HIDDEN_UNICODE_RE = /[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]|\u{E0000}-\u{E007F}/u;
const UNICODE_TAG_RE = /[\u{E0000}-\u{E007F}]/u;

function hasHiddenUnicode(line: string): boolean {
  return HIDDEN_UNICODE_RE.test(line) || UNICODE_TAG_RE.test(line);
}

function scanHiddenUnicode(file: string, raw: string, issues: DocLintIssue[]): void {
  const lines = raw.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (hasHiddenUnicode(lines[i]!)) {
      issues.push({
        code: "hidden-unicode",
        file,
        line: i + 1,
        message: "Hidden zero-width, bidi override, or Unicode tag character detected",
        remediation: "Strip invisible control/bidi Unicode characters from instruction files to prevent prompt injection.",
      });
    }
  }
}

const LOCAL_PATH_PREFIXES = ["docs/", "scripts/", "skills/", ".agents/", "examples/", "packages/"];

function scanLocalPaths(rootDir: string, file: string, raw: string, issues: DocLintIssue[]): void {
  let inFence = false;
  const lines = raw.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trimStart().startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    for (const match of line.matchAll(/`([^`\n]+)`/g)) {
      const token = match[1]!.trim();
      if (token.includes(" ") || token.includes("*") || token.includes("<") || token.includes("{") || token.includes("$")) continue;
      if (!LOCAL_PATH_PREFIXES.some((prefix) => token.startsWith(prefix))) continue;
      const cleanPath = token.replace(/#.*$/, "").replace(/\/+$/, "");
      if (!cleanPath) continue;
      if (!existsSync(resolve(rootDir, cleanPath))) {
        issues.push({
          code: "dead-local-path",
          file,
          line: i + 1,
          message: `Referenced local path does not exist: ${cleanPath}`,
          remediation: `Create ${cleanPath} or remove the stale reference from ${file}.`,
        });
      }
    }
  }
}

function scanDoomedCommands(file: string, raw: string, issues: DocLintIssue[]): void {
  const lines = raw.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    for (const match of line.matchAll(/`doomed ([a-z][a-z0-9-]*)(?:\s|`)/g)) {
      const cmd = match[1]!;
      if (!KNOWN_DOOMED_COMMANDS.has(cmd)) {
        issues.push({
          code: "unknown-doomed-command",
          file,
          line: i + 1,
          message: `Referenced unknown doomed CLI command: doomed ${cmd}`,
          remediation: "Check `doomed guide --schema --json` for valid CLI command names.",
        });
      }
    }
  }
}

function validateSkillFile(file: string, raw: string, expectedName: string, maxSkillLines: number, issues: DocLintIssue[]): void {
  const lines = raw.trimEnd().split("\n");
  if (lines.length > maxSkillLines) {
    issues.push({
      code: "skill-line-budget-exceeded",
      file,
      message: `${file} has ${lines.length} lines (limit: ${maxSkillLines})`,
      remediation: "Trim verbose prose and point to `doomed guide <topic>` or `vein guide <topic>` instead.",
    });
  }
  const fmMatch = /^---\n([\s\S]*?)\n---\n/.exec(raw);
  if (!fmMatch) {
    issues.push({
      code: "invalid-skill-frontmatter",
      file,
      line: 1,
      message: "SKILL.md must begin with YAML frontmatter delimited by ---",
      remediation: `Add frontmatter with \`name: ${expectedName}\` and a concise \`description:\`.`,
    });
  } else {
    const fm = fmMatch[1]!;
    const nameMatch = /^name:\s*(.+)$/m.exec(fm);
    const descMatch = /^description:\s*(.+)$/m.exec(fm);
    if (!nameMatch || nameMatch[1]!.trim() !== expectedName || !descMatch || !descMatch[1]!.trim()) {
      issues.push({
        code: "invalid-skill-frontmatter",
        file,
        line: 1,
        message: `SKILL.md frontmatter must set \`name: ${expectedName}\` and a non-empty \`description:\``,
        remediation: `Update YAML frontmatter in ${file} so name matches its directory and description is non-empty.`,
      });
    }
  }
  scanHiddenUnicode(file, raw, issues);
  scanDoomedCommands(file, raw, issues);
}

export function lintAgentDocs(options: DocLintOptions): DocLintReport {
  const rootDir = resolve(options.rootDir);
  const agentsRel = options.agentsMd ?? "AGENTS.md";
  const maxLines = options.maxAgentsLines ?? 130;
  const maxBytes = options.maxAgentsBytes ?? 9_500;
  const maxSkillLines = options.maxSkillLines ?? 110;
  const issues: DocLintIssue[] = [];

  let agentsLines = 0;
  let agentsBytes = 0;
  let skillsChecked = 0;
  let docsChecked = 0;

  const agentsAbs = resolve(rootDir, agentsRel);
  if (!existsSync(agentsAbs)) {
    issues.push({
      code: "missing-agents-md",
      file: agentsRel,
      message: `Missing ${agentsRel}`,
      remediation: `Create a lean ${agentsRel} (<= ${maxLines} lines) with commands, invariants, and guide pointers.`,
    });
  } else {
    const raw = readFileSync(agentsAbs, "utf8");
    agentsLines = raw.trimEnd().split("\n").length;
    agentsBytes = Buffer.byteLength(raw, "utf8");
    if (agentsLines > maxLines) {
      issues.push({
        code: "line-budget-exceeded",
        file: agentsRel,
        message: `${agentsRel} has ${agentsLines} lines (budget: <= ${maxLines})`,
        remediation: "Move reference prose into topic guides (`docs/guide/*.md`) and keep only non-inferable rules + passive index in AGENTS.md.",
      });
    }
    if (agentsBytes > maxBytes) {
      issues.push({
        code: "byte-budget-exceeded",
        file: agentsRel,
        message: `${agentsRel} is ${agentsBytes} bytes (budget: <= ${maxBytes})`,
        remediation: "Compress verbose prose into concise tables or topic guide pointers to protect KV-cached prompt budget.",
      });
    }
    scanHiddenUnicode(agentsRel, raw, issues);
    scanLocalPaths(rootDir, agentsRel, raw, issues);
    scanDoomedCommands(agentsRel, raw, issues);
  }

  if (options.skillsDir) {
    const skillsAbs = resolve(rootDir, options.skillsDir);
    if (existsSync(skillsAbs)) {
      for (const entry of readdirSync(skillsAbs).sort()) {
        const entryAbs = join(skillsAbs, entry);
        if (!statSync(entryAbs).isDirectory()) continue;
        const skillFile = join(entryAbs, "SKILL.md");
        if (!existsSync(skillFile)) continue;
        skillsChecked++;
        const rel = join(options.skillsDir, entry, "SKILL.md");
        const raw = readFileSync(skillFile, "utf8");
        validateSkillFile(rel, raw, basename(entryAbs), maxSkillLines, issues);
        scanLocalPaths(rootDir, rel, raw, issues);
      }
    }
  }

  if (options.docsDir) {
    const docsAbs = resolve(rootDir, options.docsDir);
    if (existsSync(docsAbs)) {
      for (const file of readdirSync(docsAbs).filter((f) => f.endsWith(".md")).sort()) {
        docsChecked++;
        const rel = join(options.docsDir, file);
        const raw = readFileSync(join(docsAbs, file), "utf8");
        scanHiddenUnicode(rel, raw, issues);
        scanLocalPaths(rootDir, rel, raw, issues);
        scanDoomedCommands(rel, raw, issues);
      }
    }
  }

  const ok = issues.length === 0;
  return {
    ok,
    stats: { agentsLines, agentsBytes, skillsChecked, docsChecked },
    issues,
    next_actions: ok
      ? [{ command: "doomed check --json", description: "Run full code & behavioral verification" }]
      : [{ command: "doomed guide cli --json", description: "Verify CLI commands and doc structure" }],
  };
}
