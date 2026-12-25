// Feature-hashed incremental test/explore verdict cache and signed check receipt builder.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import {
  receiptSignedText,
  receiptSigningPayload,
  type DoomedCheckReceipt,
  type FeatureHashSummary,
  type VeinCheckReceipt,
} from "@doomed/updater/receipt";
import { exportPublicKeySsh, publicKeySha256, readOrCreatePrivateKey, signEd25519, signSshSig } from "../keys";
import { outputPath, type Project } from "../project";
import { releasedStates } from "../releases";
import { lostState } from "../saved-shape";
import type { AppAnalysis } from "./analyze";
import type { LoadedApp } from "./load";

interface CachedTestVerdict {
  coneHash: string;
  passed: number;
  total: number;
  timestamp: number;
}

interface CachedExploreVerdict {
  key: string;
  runs: number;
  timestamp: number;
}

interface FeatureCacheFile {
  version: 1;
  testSuiteSha: string;
  tests: Record<string, CachedTestVerdict>;
  explore?: CachedExploreVerdict;
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function listProjectFiles(directory: string, predicate: (rel: string) => boolean): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { recursive: true })
    .map(String)
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => !f.includes("node_modules/") && !f.startsWith("dist/") && !f.startsWith(".git/") && !f.startsWith("releases/") && !f.startsWith("keys/"))
    .filter(predicate)
    .sort();
}

/** Computes a deterministic SHA-256 of every test file, config, and feature invariant check block. */
export function computeDoomedTestSuiteSha(project: Project, loaded: LoadedApp): string {
  const testFiles = listProjectFiles(project.directory, (f) => f.endsWith(".test.ts") || f.endsWith(".test.tsx"));
  const parts: string[] = [];
  for (const rel of testFiles) {
    const content = readFileSync(join(project.directory, rel), "utf8");
    parts.push(`test:${rel}:${sha256(content)}`);
  }
  const cfgPath = join(project.directory, "doomed.config.ts");
  if (existsSync(cfgPath)) {
    parts.push(`config:${sha256(readFileSync(cfgPath, "utf8"))}`);
  }
  for (const f of loaded.app.features) {
    const checks = Object.entries(f.definition.checks ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, fn]) => `${name}:${Function.prototype.toString.call(fn)}`);
    parts.push(`checks:${f.feature}:${sha256(checks.join("\n"))}`);
  }
  return `sha256:${sha256(parts.join("\n"))}`;
}

const SCRIPTS = { ".ts": "ts", ".tsx": "tsx", ".mts": "ts", ".cts": "ts", ".js": "js", ".jsx": "jsx", ".mjs": "js", ".cjs": "js" } as const;

/**
 * Hashes the code that the app, its tests and its config import, except for the files with features, which have their own hashes.
 * So it changes with a component, the app's own file, a package of the workspace, or Doomed itself.
 */
export function computeSharedCodeSha(project: Project, loaded: LoadedApp, analysis: AppAnalysis, testFiles: string[]): string {
  // `Bun.resolveSync` follows links, so these do too. Otherwise one file has two paths.
  const real = (...path: string[]) => [resolve(...path)].filter((file) => existsSync(file)).map((file) => realpathSync(file));
  const featureFiles = new Set(analysis.features.flatMap(({ file }) => (file ? real(project.directory, file) : [])));
  const entry = resolve(project.directory, project.config.entry);
  const seen = new Set([...real(entry), ...real(dirname(entry), "api.ts"), ...real(project.directory, "doomed.config.ts"), ...testFiles.flatMap((file) => real(loaded.directory, file))]);
  const waiting = [...seen];
  const parts: string[] = [];
  for (let file = waiting.pop(); file; file = waiting.pop()) {
    const content = readFileSync(file);
    if (!featureFiles.has(file)) parts.push(`${file}:${createHash("sha256").update(content).digest("hex")}`);
    const loader = SCRIPTS[extname(file) as keyof typeof SCRIPTS];
    if (!loader) continue;
    for (const { path } of new Bun.Transpiler({ loader }).scanImports(content)) {
      let found: string;
      try {
        found = Bun.resolveSync(path, dirname(file));
      } catch {
        // It isn't on this computer, such as code for another platform.
        continue;
      }
      // Modules of Bun and Node have no file.
      if (seen.has(found) || !existsSync(found)) continue;
      seen.add(found);
      waiting.push(found);
    }
  }
  return sha256(parts.sort().join("\n"));
}

/**
 * Returns the exact Git `HEAD^{tree}` SHA when inside a clean Git checkout (matching Vein's `tree_sha`),
 * or a deterministic content tree hash when outside Git or with uncommitted edits.
 */
export async function computeProjectTreeSha(directory: string): Promise<{ treeSha: string; gitClean: boolean }> {
  const treeRes = await Bun.$`git rev-parse HEAD^{tree}`.cwd(directory).nothrow().quiet();
  if (treeRes.exitCode === 0) {
    const headTree = treeRes.stdout.toString().trim();
    const statusRes = await Bun.$`git status --porcelain`.cwd(directory).nothrow().quiet();
    if (statusRes.exitCode === 0 && statusRes.stdout.toString().trim() === "") {
      return { treeSha: headTree, gitClean: true };
    }
  }
  const files = listProjectFiles(directory, (f) => /\.(tsx?|json|ts)$/.test(f));
  const manifest = files.map((rel) => `${rel}:${sha256(readFileSync(join(directory, rel), "utf8"))}`).join("\n");
  return { treeSha: `tree_${sha256(manifest)}`, gitClean: false };
}

export function envFingerprint(): string {
  return `${process.platform}-${process.arch}-bun-${Bun.version}`;
}

export function cacheFilePath(project: Project): string {
  return outputPath(project, "feature-cache.json");
}

export function loadFeatureCache(project: Project, currentTestSuiteSha: string): FeatureCacheFile {
  const path = cacheFilePath(project);
  if (!existsSync(path)) return { version: 1, testSuiteSha: currentTestSuiteSha, tests: {} };
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as FeatureCacheFile;
    // Security invariant: any change to the test suite or feature checks invalidates the entire cache.
    if (parsed.version !== 1 || parsed.testSuiteSha !== currentTestSuiteSha) {
      return { version: 1, testSuiteSha: currentTestSuiteSha, tests: {} };
    }
    return parsed;
  } catch {
    return { version: 1, testSuiteSha: currentTestSuiteSha, tests: {} };
  }
}

export async function saveFeatureCache(project: Project, cache: FeatureCacheFile): Promise<void> {
  const path = cacheFilePath(project);
  await mkdir(dirname(path), { recursive: true });
  await Bun.write(path, JSON.stringify(cache, null, 2));
}

/**
 * Computes the dependency cone hash for a single `.test.ts` file.
 * If the test explicitly declares `// @doomed-features: a, b` or only references specific features,
 * we bind its cone to those features' transitive hashes; otherwise we safely bind it to `featureGraphHash`.
 */
export function computeTestFileConeHash(
  project: Project,
  loadedDir: string,
  testFileRel: string,
  analysis: AppAnalysis,
  testSuiteSha: string,
): { coneHash: string; coveredFeatures: string[] } {
  const abs = resolve(loadedDir, testFileRel);
  const content = readFileSync(abs, "utf8");
  const fileHash = sha256(content);
  const byName = new Map(analysis.features.map((f) => [f.name, f]));

  // Optional explicit feature pragma: `// @doomed-features: cart, checkout`
  const pragmaMatch = /\/\/\s*@doomed-features:\s*([^\n]+)/.exec(content);
  if (pragmaMatch) {
    const requested = pragmaMatch[1]!
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const valid = requested.filter((name) => byName.has(name));
    if (valid.length > 0 && valid.length === requested.length) {
      const featureHashes = valid.sort().map((n) => `${n}:${byName.get(n)!.transitiveHash}`);
      return {
        coneHash: sha256([testFileRel, fileHash, testSuiteSha, ...featureHashes].join("\n")),
        coveredFeatures: valid,
      };
    }
  }

  // Otherwise, check if the test sits next to a single matching feature file (`<feature>.test.ts`).
  const baseName = testFileRel
    .split("/")
    .pop()!
    .replace(/\.test\.tsx?$/, "");
  const matched = byName.get(baseName);
  if (matched) {
    const depHashes = [matched.name, ...matched.uses]
      .sort()
      .map((n) => `${n}:${byName.get(n)?.transitiveHash ?? "missing"}`);
    const entryPath = resolve(project.directory, project.config.entry);
    const entryHash = existsSync(entryPath) ? sha256(readFileSync(entryPath, "utf8")) : "";
    return {
      coneHash: sha256([testFileRel, fileHash, testSuiteSha, entryHash, ...depHashes].join("\n")),
      coveredFeatures: [matched.name],
    };
  }

  return {
    coneHash: sha256([testFileRel, fileHash, testSuiteSha, analysis.featureGraphHash].join("\n")),
    coveredFeatures: analysis.features.map((f) => f.name),
  };
}

export function exploreCacheKey(analysis: AppAnalysis, testSuiteSha: string, runs: number): string {
  return sha256([analysis.featureGraphHash, testSuiteSha, `runs:${runs}`].join("\n"));
}

export async function inspectSavedShapeCompatibility(project: Project, loaded: LoadedApp): Promise<{ compatible: boolean; issues: string[] }> {
  const states = await releasedStates(project);
  if (states.length === 0) return { compatible: true, issues: [] };
  const issues = [...new Set(states.flatMap((state) => lostState(state, loaded.app)))];
  return { compatible: issues.length === 0, issues };
}

export interface BuildReceiptInput {
  project: Project;
  analysis: AppAnalysis;
  doomedTestSuiteSha: string;
  cachedFeatures: Set<string>;
  savedShape: { compatible: boolean; issues: string[] };
  checks: DoomedCheckReceipt["checks"];
  ok: boolean;
  durationMs: number;
  logTail: string;
  bundleId?: string;
  checkName?: string;
  treeShaOverride?: string;
  testSuiteShaOverride?: string;
  runnerId?: string;
}

/** Builds and cryptographically signs a `DoomedCheckReceipt` (with both Ed25519 and OpenSSH SSHSIG for Vein). */
export async function buildSignedCheckReceipt(input: BuildReceiptInput): Promise<DoomedCheckReceipt> {
  const { project, analysis, doomedTestSuiteSha, cachedFeatures, savedShape, checks, ok, durationMs, logTail } = input;
  const privateKey = await readOrCreatePrivateKey(project);
  const { treeSha: computedTreeSha } = await computeProjectTreeSha(project.directory);
  const treeSha = input.treeShaOverride || computedTreeSha;
  const testSuiteSha = input.testSuiteShaOverride || doomedTestSuiteSha;
  const envFp = envFingerprint();
  const bundleId = input.bundleId || `doomed_${treeSha.slice(0, 12)}`;
  const checkName = input.checkName || "doomed:check";
  const runnerId = input.runnerId || "doomed-cli";
  const exitCode = ok && savedShape.compatible ? 0 : 1;
  const logDigest = `sha256:${sha256(
    JSON.stringify({
      ok,
      savedShapeCompatible: savedShape.compatible,
      featureGraphHash: analysis.featureGraphHash,
      checks,
      logTail,
    }),
  )}`;

  const payload = receiptSigningPayload({
    bundle_id: bundleId,
    check_name: checkName,
    tree_sha: treeSha,
    test_suite_sha: testSuiteSha,
    env_fingerprint: envFp,
    exit_code: exitCode,
    log_digest: logDigest,
  });

  const doomedSig = signEd25519(payload, privateKey);
  const sshSig = signSshSig(payload, "vein-receipt", privateKey);
  const pubSsh = exportPublicKeySsh(privateKey, project.config.id);
  const pubSha = publicKeySha256(privateKey);

  const veinReceipt: VeinCheckReceipt = {
    id: `rcp_doomed_${sha256(payload).slice(0, 16)}`,
    bundle_id: bundleId,
    check_name: checkName,
    command: "doomed check --receipt",
    tree_sha: treeSha,
    test_suite_sha: testSuiteSha,
    env_fingerprint: envFp,
    exit_code: exitCode,
    duration_ms: durationMs,
    log_digest: logDigest,
    log_tail: logTail.slice(-4096),
    runner_id: runnerId,
    trust_tier: "SelfReported",
    signature: sshSig,
    provider: "doomed",
    verdict_digest: `sha256:${analysis.featureGraphHash}`,
  };

  const features: FeatureHashSummary[] = analysis.features.map((f) => ({
    name: f.name,
    file: f.file,
    contentHash: f.contentHash,
    transitiveHash: f.transitiveHash,
    uses: f.uses,
    cached: cachedFeatures.has(f.name),
  }));

  const receipt = {
    schemaVersion: 1 as const,
    app: project.config.id,
    treeSha,
    testSuiteSha,
    envFingerprint: envFp,
    featureGraphHash: analysis.featureGraphHash,
    features,
    savedShapeCompatible: savedShape.compatible,
    savedShapeIssues: savedShape.issues,
    checks,
    ok: ok && savedShape.compatible,
    durationMs,
    publicKeySha256: pubSha,
    publicKeySsh: pubSsh,
    payload,
    signature: doomedSig,
    veinReceipt,
  };
  return { ...receipt, receiptSignature: signEd25519(receiptSignedText(receipt), privateKey) };
}
