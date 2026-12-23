// Debounced, content-deduplicated source file watcher for `doomed dev`.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, watch, type FSWatcher } from "node:fs";
import { extname, join, relative, resolve } from "node:path";

const IGNORED_DIRS = new Set(["dist", "node_modules", ".git", "releases", "keys", ".doomed", ".turbo", ".cache"]);
const SOURCE_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs", ".json"]);
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/i;

export interface WatchChange {
  files: string[];
  configChanged: boolean;
}

export interface WatchOptions {
  debounceMs?: number;
}

/** Returns true if `relPath` (project-relative) is a non-test source/config file that should trigger HMR. */
export function shouldWatchPath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!normalized) return false;
  const parts = normalized.split("/");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (!part || part.startsWith(".")) return false;
    if (i < parts.length - 1 && IGNORED_DIRS.has(part)) return false;
  }
  const base = parts[parts.length - 1]!;
  if (base === "package-lock.json" || base === "bun.lock" || base === "bun.lockb") return false;
  if (TEST_FILE.test(base)) return false;
  return SOURCE_EXTS.has(extname(base).toLowerCase());
}

/** Walks `root` collecting sorted project-relative paths of all watched source/config files. */
function collectWatchedFiles(root: string, current = root, out: string[] = []): string[] {
  let entries;
  try {
    entries = readdirSync(current, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = join(current, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) collectWatchedFiles(root, full, out);
      continue;
    }
    if (!entry.isFile()) continue;
    const rel = relative(root, full).replace(/\\/g, "/");
    if (shouldWatchPath(rel)) out.push(rel);
  }
  return out;
}

/** Content digest across all watched source/config files so no-op saves or touch events don't trigger swaps. */
export function sourceFingerprint(directory: string): { digest: string; hashes: Map<string, string> } {
  const root = resolve(directory);
  const files = collectWatchedFiles(root).sort();
  const total = createHash("sha256");
  const hashes = new Map<string, string>();
  for (const rel of files) {
    try {
      const bytes = readFileSync(join(root, rel));
      const fileHash = createHash("sha256").update(bytes).digest("hex");
      hashes.set(rel, fileHash);
      total.update(rel);
      total.update("\0");
      total.update(fileHash);
      total.update("\n");
    } catch {
      // File may be mid-rename during atomic editor save; next debounce pass picks it up cleanly.
    }
  }
  return { digest: total.digest("hex"), hashes };
}

function collectWatchDirs(root: string, current = root, out: string[] = []): string[] {
  out.push(current);
  let entries;
  try {
    entries = readdirSync(current, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".") || IGNORED_DIRS.has(entry.name)) continue;
    collectWatchDirs(root, join(current, entry.name), out);
  }
  return out;
}

/**
 * Watches a Doomed project directory for source/config changes with atomic-save debouncing and content deduplication.
 * Returns a `close()` cleanup function.
 */
export function watchProject(directory: string, onChange: (change: WatchChange) => void, options: WatchOptions = {}): () => void {
  const root = resolve(directory);
  const debounceMs = options.debounceMs ?? 50;
  let last = sourceFingerprint(root);
  let pendingFiles = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  const watchers: FSWatcher[] = [];

  const flush = () => {
    timer = undefined;
    if (closed) return;
    const next = sourceFingerprint(root);
    if (next.digest === last.digest) {
      pendingFiles.clear();
      return;
    }

    // Compute exact changed/added/removed files from content hashes (accurate even when fs.watch omits filename).
    const changed = new Set<string>();
    for (const [file, hash] of next.hashes) {
      if (last.hashes.get(file) !== hash) changed.add(file);
    }
    for (const file of last.hashes.keys()) {
      if (!next.hashes.has(file)) changed.add(file);
    }
    for (const file of pendingFiles) {
      if (changed.size === 0 && shouldWatchPath(file)) changed.add(file);
    }
    pendingFiles.clear();
    last = next;

    const files = [...changed].sort();
    if (files.length === 0) return;
    const configChanged = files.includes("doomed.config.ts");
    onChange({ files, configChanged });
  };

  const schedule = (rawFilename?: string | Buffer | null, baseDir = root) => {
    if (closed) return;
    if (rawFilename) {
      const name = String(rawFilename);
      const full = resolve(baseDir, name);
      const rel = relative(root, full).replace(/\\/g, "/");
      // Ignore known noisy directories/files early before scheduling a hash pass.
      const firstSeg = rel.split("/")[0] ?? "";
      if (IGNORED_DIRS.has(firstSeg) || firstSeg.startsWith(".")) return;
      if (existsSync(full)) {
        try {
          if (statSync(full).isFile() && !shouldWatchPath(rel)) return;
        } catch {}
      } else if (extname(rel) && !shouldWatchPath(rel)) {
        return;
      }
      if (shouldWatchPath(rel)) pendingFiles.add(rel);
    }
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(flush, debounceMs);
  };

  try {
    watchers.push(
      watch(root, { recursive: true }, (_event, filename) => {
        schedule(filename, root);
      }),
    );
  } catch {
    // Fallback for platforms where `fs.watch({ recursive: true })` is unsupported.
    for (const dir of collectWatchDirs(root)) {
      try {
        watchers.push(
          watch(dir, (_event, filename) => {
            schedule(filename, dir);
          }),
        );
      } catch {}
    }
  }

  return () => {
    closed = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    for (const w of watchers) {
      try {
        w.close();
      } catch {}
    }
    watchers.length = 0;
  };
}
