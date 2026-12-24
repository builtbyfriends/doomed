// Static + runtime dependency graph, feature content hashes, and dead-code analyzer (`doomed outline --deps --dead`).
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { App, Feature } from "../../src/ui/feature";
import { tokenizeTs } from "./rules";

export interface FeatureGraphNode {
  name: string;
  file?: string;
  contentHash: string;
  transitiveHash: string;
  uses: string[];
  stateFields: string[];
  actions: string[];
  timers: string[];
  checks: string[];
  mutatorsCalled: string[];
  collectionsRead: string[];
}

export interface DeadCodeItem {
  kind: "unused-action" | "unused-state" | "unused-mutator" | "unused-collection" | "unchecked-feature";
  target: string;
  detail: string;
}

export interface AppAnalysis {
  title: string;
  featureGraphHash: string;
  features: FeatureGraphNode[];
  collections: string[];
  mutators: string[];
  dead: DeadCodeItem[];
}

function sha256Text(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function scanSources(directory?: string, rootDir?: string): { corpus: string; tokens: ReturnType<typeof tokenizeTs>; files: Map<string, string> } {
  if (!directory || !existsSync(directory)) return { corpus: "", tokens: [], files: new Map() };
  const base = rootDir ?? directory;
  const fileNames = readdirSync(directory, { recursive: true })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f) && !f.includes("node_modules") && !f.startsWith("dist/") && !f.endsWith(".test.ts") && !f.endsWith(".test.tsx"))
    .sort();
  const files = new Map<string, string>();
  const chunks: string[] = [];
  for (const f of fileNames) {
    const abs = join(directory, f);
    const content = readFileSync(abs, "utf8");
    const rel = relative(base, abs).replaceAll("\\", "/");
    files.set(rel, content);
    chunks.push(content);
  }
  const corpus = chunks.join("\n");
  return { corpus, tokens: tokenizeTs(corpus), files };
}

function locateFeatureFiles(files: Map<string, string>): Map<string, { file: string; content: string }> {
  const located = new Map<string, { file: string; content: string }>();
  for (const [file, content] of files) {
    const matches = content.matchAll(/\bfeature\(\s*(["'`])([^"'`]+)\1/g);
    for (const match of matches) {
      const name = match[2]!;
      if (!located.has(name)) located.set(name, { file, content });
    }
  }
  return located;
}

function extractDotTargets(source: string, receiver: string): string[] {
  const tokens = tokenizeTs(source);
  const found = new Set<string>();
  for (let i = 0; i + 2 < tokens.length; i++) {
    if (tokens[i]!.kind === "ident" && tokens[i]!.value === receiver && tokens[i + 1]!.value === "." && tokens[i + 2]!.kind === "ident") {
      found.add(tokens[i + 2]!.value);
    }
  }
  return [...found].sort();
}

function functionText(fn: unknown): string {
  return typeof fn === "function" ? Function.prototype.toString.call(fn) : "";
}

function featureCodeBlob(f: Feature): string {
  const d = f.definition;
  const parts: string[] = [functionText(d.view), functionText(d.onRejected)];
  for (const sel of Object.values<any>(d.derived ?? {})) parts.push(functionText(sel));
  for (const a of Object.values<any>(d.actions ?? {})) parts.push(functionText(a?.run));
  for (const l of Object.values<any>(d.on ?? {})) parts.push(functionText(l));
  for (const t of Object.values<any>(d.timers ?? {})) parts.push(functionText(t?.every), functionText(t?.run));
  for (const s of Object.values<any>(d.shortcuts ?? {})) parts.push(functionText(s));
  for (const c of Object.values<any>(d.checks ?? {})) parts.push(functionText(c));
  return parts.join("\n");
}

/** Builds a feature dependency graph and dead-code report from a loaded Doomed app and its source directory. */
export function analyzeApp(app: App<any>, sourceDir?: string, rootDir?: string): AppAnalysis {
  const collections = Object.keys(app.sync?.collections ?? {});
  const mutators = Object.keys(app.sync?.mutators ?? {});
  const collectionSet = new Set(collections);
  const mutatorSet = new Set(mutators);
  const { tokens: allTokens, files: sourceFiles } = scanSources(sourceDir, rootDir);
  const featureFiles = locateFeatureFiles(sourceFiles);
  const sharedHashInput: string[] = [];
  if (app.sync) sharedHashInput.push(`sync:${app.sync.schemaHash}`);
  const cfgContent = sourceFiles.get("doomed.config.ts");
  if (cfgContent) sharedHashInput.push(`config:${sha256Text(cfgContent)}`);
  const sharedBaseHash = sha256Text(sharedHashInput.join("\n"));

  // Count `.prop` references across all non-test app source files as a fallback when functions call helper modules.
  const dotPropCounts = new Map<string, number>();
  for (let i = 1; i < allTokens.length; i++) {
    if (allTokens[i - 1]!.value === "." && allTokens[i]!.kind === "ident") {
      const name = allTokens[i]!.value;
      dotPropCounts.set(name, (dotPropCounts.get(name) ?? 0) + 1);
    }
  }

  const featureNodes: FeatureGraphNode[] = [];
  const calledMutatorsGlobal = new Set<string>();
  const touchedCollectionsGlobal = new Set<string>();

  for (const f of app.features) {
    const d = f.definition;
    const uses = Object.values<Feature>(d.uses ?? {}).map((u) => u.feature);
    const stateFields = Object.keys(d.state ?? {});
    const actions = Object.keys(d.actions ?? {});
    const timers = Object.keys(d.timers ?? {});
    const checks = Object.keys(d.checks ?? {});
    const blob = featureCodeBlob(f);
    const blobTokens = tokenizeTs(blob);

    const mutatorsCalled = new Set<string>();
    const collectionsRead = new Set<string>();
    for (let i = 1; i < blobTokens.length; i++) {
      if (blobTokens[i - 1]!.value !== "." || blobTokens[i]!.kind !== "ident") continue;
      const prop = blobTokens[i]!.value;
      if (mutatorSet.has(prop)) {
        mutatorsCalled.add(prop);
        calledMutatorsGlobal.add(prop);
      }
      if (collectionSet.has(prop)) {
        collectionsRead.add(prop);
        touchedCollectionsGlobal.add(prop);
      }
    }

    const located = featureFiles.get(f.feature);
    const contentHash = sha256Text(located ? `${located.file}\n${located.content}` : `${f.feature}\n${blob}`);

    featureNodes.push({
      name: f.feature,
      file: located?.file,
      contentHash,
      transitiveHash: contentHash,
      uses,
      stateFields,
      actions,
      timers,
      checks,
      mutatorsCalled: [...mutatorsCalled].sort(),
      collectionsRead: [...collectionsRead].sort(),
    });
  }

  // Compute transitive dependency hashes (feature content + shared sync/config + all `uses` features).
  const nodeByName = new Map(featureNodes.map((n) => [n.name, n]));
  const computedTransitive = new Map<string, string>();
  const visiting = new Set<string>();
  const computeTransitive = (name: string): string => {
    const cached = computedTransitive.get(name);
    if (cached) return cached;
    const node = nodeByName.get(name);
    if (!node) return sha256Text(`missing:${name}`);
    if (visiting.has(name)) return node.contentHash;
    visiting.add(name);
    const depHashes = [...node.uses].sort().map((dep) => `${dep}:${computeTransitive(dep)}`);
    visiting.delete(name);
    const h = sha256Text([node.name, node.contentHash, sharedBaseHash, ...depHashes].join("\n"));
    computedTransitive.set(name, h);
    return h;
  };
  for (const node of featureNodes) {
    node.transitiveHash = computeTransitive(node.name);
  }
  const featureGraphHash = sha256Text(
    [
      sharedBaseHash,
      ...featureNodes
        .map((n) => `${n.name}:${n.transitiveHash}:[${[...n.uses].sort().join(",")}]`)
        .sort(),
    ].join("\n"),
  );

  // Also scan mutator bodies for collection writes (`tx.<col>.put/patch/delete`).
  for (const mut of Object.values<any>(app.sync?.mutators ?? {})) {
    const body = `${functionText(mut?.run)}\n${functionText(mut?.inverse)}`;
    for (const prop of extractDotTargets(body, "tx")) {
      if (collectionSet.has(prop)) touchedCollectionsGlobal.add(prop);
    }
    const mutTokens = tokenizeTs(body);
    for (let i = 1; i < mutTokens.length; i++) {
      if (mutTokens[i - 1]!.value === "." && mutTokens[i]!.kind === "ident" && collectionSet.has(mutTokens[i]!.value)) {
        touchedCollectionsGlobal.add(mutTokens[i]!.value);
      }
    }
  }

  const dead: DeadCodeItem[] = [];
  const allFeatureBlobs = app.features.map(featureCodeBlob).join("\n");
  const allRuntimeTokens = tokenizeTs(allFeatureBlobs);
  const runtimeDotProps = new Set<string>();
  for (let i = 1; i < allRuntimeTokens.length; i++) {
    if (allRuntimeTokens[i - 1]!.value === "." && allRuntimeTokens[i]!.kind === "ident") {
      runtimeDotProps.add(allRuntimeTokens[i]!.value);
    }
  }

  for (const node of featureNodes) {
    for (const action of node.actions) {
      if (!runtimeDotProps.has(action) && (dotPropCounts.get(action) ?? 0) === 0) {
        dead.push({
          kind: "unused-action",
          target: `${node.name}.${action}`,
          detail: `Action "${node.name}.${action}" is never called from any view, timer, onRejected, or sibling feature`,
        });
      }
    }
    for (const field of node.stateFields) {
      if (!runtimeDotProps.has(field) && (dotPropCounts.get(field) ?? 0) === 0) {
        dead.push({
          kind: "unused-state",
          target: `${node.name}.${field}`,
          detail: `State field "${node.name}.${field}" is never referenced in any view, action, timer, or check`,
        });
      }
    }
    if (node.stateFields.length > 0 && node.checks.length === 0) {
      dead.push({
        kind: "unchecked-feature",
        target: node.name,
        detail: `Feature "${node.name}" has ${node.stateFields.length} state fields but declares 0 invariant checks`,
      });
    }
  }

  for (const mutator of mutators) {
    if (!calledMutatorsGlobal.has(mutator) && (dotPropCounts.get(mutator) ?? 0) === 0) {
      dead.push({
        kind: "unused-mutator",
        target: `sync.${mutator}`,
        detail: `Sync mutator "${mutator}" is never invoked by any feature`,
      });
    }
  }
  for (const col of collections) {
    if (!touchedCollectionsGlobal.has(col) && (dotPropCounts.get(col) ?? 0) === 0) {
      dead.push({
        kind: "unused-collection",
        target: `db.${col}`,
        detail: `Sync collection "${col}" is never read or written by any feature or mutator`,
      });
    }
  }

  return { title: app.title, featureGraphHash, features: featureNodes, collections, mutators, dead };
}

export function formatAnalysis(analysis: AppAnalysis, options: { deps?: boolean; dead?: boolean }): string {
  const sections: string[] = [];
  if (options.deps) {
    const lines = [`dependencies (graph ${analysis.featureGraphHash.slice(0, 12)}):`];
    for (const f of analysis.features) {
      const parts = [
        f.file && `file=${f.file}`,
        `hash=${f.transitiveHash.slice(0, 12)}`,
        f.uses.length > 0 && `uses=[${f.uses.join(", ")}]`,
        f.collectionsRead.length > 0 && `reads=[${f.collectionsRead.join(", ")}]`,
        f.mutatorsCalled.length > 0 && `mutates=[${f.mutatorsCalled.join(", ")}]`,
      ].filter(Boolean);
      lines.push(`  ${f.name}: ${parts.join("  ") || "(standalone)"}`);
    }
    sections.push(lines.join("\n"));
  }
  if (options.dead) {
    if (analysis.dead.length === 0) {
      sections.push("dead-code: ok (0 unused actions, state fields, mutators, or collections)");
    } else {
      const lines = [`dead-code (${analysis.dead.length} findings):`];
      for (const item of analysis.dead) lines.push(`  [${item.kind}] ${item.target}: ${item.detail}`);
      sections.push(lines.join("\n"));
    }
  }
  return sections.join("\n\n");
}
