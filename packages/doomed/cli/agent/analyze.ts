// Static + runtime dependency graph and dead-code analyzer for Doomed apps (`doomed outline --deps --dead`).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { App, Feature } from "../../src/ui/feature";
import { tokenizeTs } from "./rules";

export interface FeatureGraphNode {
  name: string;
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
  features: FeatureGraphNode[];
  collections: string[];
  mutators: string[];
  dead: DeadCodeItem[];
}

function scanSources(directory?: string): { corpus: string; tokens: ReturnType<typeof tokenizeTs> } {
  if (!directory || !existsSync(directory)) return { corpus: "", tokens: [] };
  const files = readdirSync(directory, { recursive: true })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f) && !f.includes("node_modules") && !f.endsWith(".test.ts") && !f.endsWith(".test.tsx"))
    .sort();
  const chunks = files.map((f) => readFileSync(join(directory, f), "utf8"));
  const corpus = chunks.join("\n");
  return { corpus, tokens: tokenizeTs(corpus) };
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
  for (const a of Object.values<any>(d.actions ?? {})) parts.push(functionText(a?.run));
  for (const t of Object.values<any>(d.timers ?? {})) parts.push(functionText(t?.every), functionText(t?.run));
  for (const c of Object.values<any>(d.checks ?? {})) parts.push(functionText(c));
  return parts.join("\n");
}

/** Builds a feature dependency graph and dead-code report from a loaded Doomed app and its source directory. */
export function analyzeApp(app: App<any>, sourceDir?: string): AppAnalysis {
  const collections = Object.keys(app.sync?.collections ?? {});
  const mutators = Object.keys(app.sync?.mutators ?? {});
  const collectionSet = new Set(collections);
  const mutatorSet = new Set(mutators);
  const { tokens: allTokens } = scanSources(sourceDir);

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

    featureNodes.push({
      name: f.feature,
      uses,
      stateFields,
      actions,
      timers,
      checks,
      mutatorsCalled: [...mutatorsCalled].sort(),
      collectionsRead: [...collectionsRead].sort(),
    });
  }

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

  return { title: app.title, features: featureNodes, collections, mutators, dead };
}

export function formatAnalysis(analysis: AppAnalysis, options: { deps?: boolean; dead?: boolean }): string {
  const sections: string[] = [];
  if (options.deps) {
    const lines = ["dependencies:"];
    for (const f of analysis.features) {
      const parts = [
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
