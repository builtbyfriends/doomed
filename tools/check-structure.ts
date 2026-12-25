// Mechanical folder-shape and progressive-disclosure doc-budget checker.
// Mirrors Blood's `folder-shape` + `docs-budget.tsv` guardrails:
//   - Breadth: review >25 non-test source files per folder; fail >40.
//   - Prefix folding: fail on 3+ `p-*.ts(x)` or `p.ts(x)` / `p/` + 2+ `p-*.ts(x)`.
//   - No stutter: fail on `x/x.ts(x)` (use facade `x.ts` beside `x/`).
//   - No catch-all folders: fail on `util/`, `utils/`, `misc/`, `helpers/`, `common/`.
//   - Doc budgets & link integrity: enforce `tools/docs-budget.tsv` byte caps and local markdown links.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

export type StructureIssueCode =
  | "breadth-exceeded"
  | "prefix-cluster"
  | "folder-stutter"
  | "catch-all-folder"
  | "doc-missing"
  | "doc-budget-exceeded"
  | "broken-markdown-link"
  | "budget-file-missing";

export interface StructureIssue {
  code: StructureIssueCode;
  path: string;
  message: string;
}

export interface StructureReport {
  ok: boolean;
  issues: StructureIssue[];
  warnings: StructureIssue[];
  stats: {
    directoriesChecked: number;
    maxBreadth: number;
    maxBreadthDir: string;
    docsBudgeted: number;
  };
}

export interface StructureOptions {
  rootDir: string;
  sourceRoots?: string[];
  budgetFile?: string;
  breadthWarn?: number;
  breadthFail?: number;
}

const CATCH_ALL_DIRS = new Set(["util", "utils", "misc", "helpers", "common"]);
const IGNORED_DIRS = new Set(["node_modules", ".git", "dist", "target", ".doomed"]);

function isSourceFile(name: string): boolean {
  if (!/\.(ts|tsx)$/.test(name)) return false;
  if (/\.test\.tsx?$/.test(name) || /\.d\.ts$/.test(name)) return false;
  return true;
}

function stemOf(file: string): string {
  return file.replace(/\.tsx?$/, "");
}

function checkDirectoryTree(
  rootDir: string,
  absDir: string,
  breadthWarn: number,
  breadthFail: number,
  issues: StructureIssue[],
  warnings: StructureIssue[],
  stats: StructureReport["stats"],
): void {
  if (!existsSync(absDir)) return;
  const relDir = relative(rootDir, absDir).replaceAll("\\", "/") || ".";
  const dirName = basename(absDir);
  const entries = readdirSync(absDir).sort();

  const childDirs: string[] = [];
  const sourceFiles: string[] = [];

  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry)) continue;
    const full = join(absDir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      childDirs.push(entry);
      if (CATCH_ALL_DIRS.has(entry.toLowerCase())) {
        issues.push({
          code: "catch-all-folder",
          path: join(relDir, entry).replaceAll("\\", "/"),
          message: `Catch-all folder "${entry}/" is forbidden; name folders by domain concept.`,
        });
      }
    } else if (st.isFile() && isSourceFile(entry)) {
      sourceFiles.push(entry);
    }
  }

  stats.directoriesChecked++;
  if (sourceFiles.length > stats.maxBreadth) {
    stats.maxBreadth = sourceFiles.length;
    stats.maxBreadthDir = relDir;
  }

  if (sourceFiles.length > breadthFail) {
    issues.push({
      code: "breadth-exceeded",
      path: relDir,
      message: `${relDir} has ${sourceFiles.length} non-test source files (fail limit: ${breadthFail}). Fold related files into a domain subfolder.`,
    });
  } else if (sourceFiles.length > breadthWarn) {
    warnings.push({
      code: "breadth-exceeded",
      path: relDir,
      message: `${relDir} has ${sourceFiles.length} non-test source files (review threshold: ${breadthWarn}; target ~15).`,
    });
  }

  // No stutter (`foo/foo.ts`) — facade belongs at `foo.ts` beside `foo/`.
  const stems = new Set(sourceFiles.map(stemOf));
  if (stems.has(dirName)) {
    issues.push({
      code: "folder-stutter",
      path: join(relDir, `${dirName}.ts`).replaceAll("\\", "/"),
      message: `Stuttering file inside "${dirName}/"; place facade "${dirName}.ts" beside "${dirName}/" instead.`,
    });
  }

  // Prefix folding: 3+ `p-*.ts`, or `p.ts` / child `p/` plus 2+ `p-*.ts`.
  const childDirSet = new Set(childDirs);
  const prefixed = new Map<string, string[]>();
  for (const file of sourceFiles) {
    const stem = stemOf(file);
    const dash = stem.indexOf("-");
    if (dash < 2) continue;
    const prefix = stem.slice(0, dash);
    const list = prefixed.get(prefix) ?? [];
    list.push(file);
    prefixed.set(prefix, list);
  }
  for (const [prefix, group] of prefixed) {
    const hasAnchor = stems.has(prefix) || childDirSet.has(prefix);
    if (group.length >= 3 || (hasAnchor && group.length >= 2)) {
      issues.push({
        code: "prefix-cluster",
        path: relDir,
        message: `${relDir} has prefix cluster "${prefix}-*" (${group.join(", ")}${hasAnchor ? ` with ${prefix}` : ""}); fold into ${prefix}/ beside ${prefix}.ts.`,
      });
    }
  }

  for (const child of childDirs) {
    checkDirectoryTree(rootDir, join(absDir, child), breadthWarn, breadthFail, issues, warnings, stats);
  }
}

function checkMarkdownLinks(rootDir: string, relFile: string, raw: string, issues: StructureIssue[]): void {
  const fileDir = dirname(resolve(rootDir, relFile));
  let inFence = false;
  for (const line of raw.split("\n")) {
    if (line.trimStart().startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    for (const match of line.matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g)) {
      const target = match[1]!;
      if (/^(https?:|mailto:|#)/.test(target)) continue;
      const clean = target.replace(/#.*$/, "");
      if (!clean) continue;
      const resolved = resolve(fileDir, clean);
      if (!existsSync(resolved)) {
        issues.push({
          code: "broken-markdown-link",
          path: relFile,
          message: `Broken markdown link "${target}" in ${relFile}.`,
        });
      }
    }
  }
}

export function checkRepoStructure(options: StructureOptions): StructureReport {
  const rootDir = resolve(options.rootDir);
  const sourceRoots = options.sourceRoots ?? [
    "packages/protocol/src",
    "packages/window/src",
    "packages/sync/src",
    "packages/ui/src",
    "packages/updater/src",
    "packages/web/src",
    "packages/cli/src",
    "packages/doomed/src",
    "packages/code/src",
  ];
  const budgetRel = options.budgetFile ?? "tools/docs-budget.tsv";
  const breadthWarn = options.breadthWarn ?? 25;
  const breadthFail = options.breadthFail ?? 40;

  const issues: StructureIssue[] = [];
  const warnings: StructureIssue[] = [];
  const stats = { directoriesChecked: 0, maxBreadth: 0, maxBreadthDir: "", docsBudgeted: 0 };

  for (const srcRoot of sourceRoots) {
    checkDirectoryTree(rootDir, resolve(rootDir, srcRoot), breadthWarn, breadthFail, issues, warnings, stats);
  }

  const budgetAbs = resolve(rootDir, budgetRel);
  if (!existsSync(budgetAbs)) {
    issues.push({
      code: "budget-file-missing",
      path: budgetRel,
      message: `Missing doc budget manifest: ${budgetRel}`,
    });
  } else {
    const raw = readFileSync(budgetAbs, "utf8");
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const [relPath, capText] = trimmed.split("\t");
      const cap = Number(capText);
      if (!relPath || !Number.isFinite(cap)) continue;
      stats.docsBudgeted++;
      const absDoc = resolve(rootDir, relPath);
      if (!existsSync(absDoc)) {
        issues.push({
          code: "doc-missing",
          path: relPath,
          message: `Budgeted doc is missing: ${relPath}`,
        });
        continue;
      }
      const docRaw = readFileSync(absDoc, "utf8");
      const bytes = Buffer.byteLength(docRaw, "utf8");
      if (bytes > cap) {
        issues.push({
          code: "doc-budget-exceeded",
          path: relPath,
          message: `${relPath} is ${bytes} B (cap: ${cap} B in ${budgetRel}).`,
        });
      }
      checkMarkdownLinks(rootDir, relPath, docRaw, issues);
    }
  }

  return { ok: issues.length === 0, issues, warnings, stats };
}

if (import.meta.main) {
  const report = checkRepoStructure({ rootDir: resolve(import.meta.dir, "..") });
  for (const w of report.warnings) console.warn(`WARN [${w.code}] ${w.message}`);
  for (const e of report.issues) console.error(`FAIL [${e.code}] ${e.message}`);
  if (!report.ok) process.exit(1);
  console.log(
    `check:structure: ok (${report.stats.directoriesChecked} dirs, max breadth ${report.stats.maxBreadth} in ${report.stats.maxBreadthDir}, ${report.stats.docsBudgeted} budgeted docs)`,
  );
}
