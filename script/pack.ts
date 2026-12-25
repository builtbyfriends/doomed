#!/usr/bin/env bun
// OpenCode-style workspace packer for Doomed — no npmjs.org required.
//
// Usage:
//   bun run pack
//   bun run pack --version 0.2.0
//   bun run pack --version 0.2.0 --url https://github.com/builtbyfriends/doomed/releases/download/v0.2.0
//   bun run pack --version 0.2.0 --registry https://builtbyfriends.github.io/doomed
//
// Packages are packed in topological DAG order into `dist/packages/*.tgz` as raw TypeScript
// (Bun >= 1.5 executes, typechecks, and AOT-compiles `.ts` directly out of `node_modules`).
//
// - With `--url <base>`, `"workspace:*"` deps are rewritten to direct sibling tarball URLs during
//   `bun pm pack` (and original `package.json` files are restored in `finally`), so external apps
//   can `bun add <base>/doomed-<version>.tgz` with zero registry config.
// - With `--registry <base>`, static registry manifests are also emitted into `dist/registry/`
//   for zero-server hosting on Cloudflare R2 or GitHub Pages (`[install.scopes] "@doomed" = "<base>"`).
import { createHash } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { $ } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");
const PACKAGES_DIR = path.join(ROOT, "packages");
const OUT_DIR = path.join(ROOT, "dist", "packages");
const REGISTRY_DIR = path.join(ROOT, "dist", "registry");

/** Strict topological DAG order (leaf contracts first, umbrella and add-ons last). */
export const PACK_ORDER = [
  "protocol",
  "window",
  "sync",
  "ui",
  "updater",
  "web",
  "cli",
  "doomed",
  "code",
] as const;

interface Manifest {
  name: string;
  version: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  [key: string]: unknown;
}

interface PackOptions {
  version?: string;
  tarballBaseUrl?: string;
  registryBaseUrl?: string;
}

function parseArgs(argv: string[]): PackOptions {
  const options: PackOptions = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--version" && argv[i + 1]) options.version = argv[++i]!;
    else if (arg === "--url" && argv[i + 1]) options.tarballBaseUrl = argv[++i]!.replace(/\/+$/, "");
    else if (arg === "--registry" && argv[i + 1]) options.registryBaseUrl = argv[++i]!.replace(/\/+$/, "");
    else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "Usage: bun run pack [--version <semver>] [--url <release-base-url>] [--registry <static-registry-url>]",
          "",
          "Examples:",
          "  bun run pack",
          "  bun run pack --version 0.2.0 --url https://github.com/builtbyfriends/doomed/releases/download/v0.2.0",
          "  bun run pack --version 0.2.0 --registry https://pkg.doomed.dev",
        ].join("\n"),
      );
      process.exit(0);
    }
  }
  return options;
}

function tarballFileName(pkgName: string, version: string): string {
  return `${pkgName.replace(/^@/, "").replace("/", "-")}-${version}.tgz`;
}

function resolveCatalog(
  deps: Record<string, string> | undefined,
  catalog: Record<string, string>,
  workspaceSpecs: Map<string, string>,
): Record<string, string> | undefined {
  if (!deps) return undefined;
  return Object.fromEntries(
    Object.entries(deps).map(([name, spec]) => {
      if (spec === "catalog:") {
        const resolved = catalog[name];
        if (!resolved) throw new Error(`Missing catalog entry for "${name}"`);
        return [name, resolved];
      }
      if (spec.startsWith("workspace:") || (spec.startsWith("file:../") && workspaceSpecs.has(name))) {
        const resolved = workspaceSpecs.get(name);
        if (!resolved) throw new Error(`Missing workspace package "${name}"`);
        return [name, resolved];
      }
      return [name, spec];
    }),
  );
}

async function packAll(options: PackOptions): Promise<void> {
  const rootPkg = (await Bun.file(path.join(ROOT, "package.json")).json()) as {
    workspaces?: { catalog?: Record<string, string> };
  };
  const catalog = rootPkg.workspaces?.catalog ?? {};

  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });
  if (options.registryBaseUrl) {
    await rm(REGISTRY_DIR, { recursive: true, force: true });
    await mkdir(REGISTRY_DIR, { recursive: true });
  }

  // Load original manifests so we can always restore them in `finally`.
  const originals = new Map<string, { file: string; raw: string; manifest: Manifest }>();
  const workspaceSpecs = new Map<string, string>();

  for (const dirName of PACK_ORDER) {
    const file = path.join(PACKAGES_DIR, dirName, "package.json");
    const raw = await Bun.file(file).text();
    const manifest = JSON.parse(raw) as Manifest;
    const version = options.version ?? manifest.version;
    originals.set(dirName, { file, raw, manifest });
    const spec = options.tarballBaseUrl
      ? `${options.tarballBaseUrl}/${tarballFileName(manifest.name, version)}`
      : version;
    workspaceSpecs.set(manifest.name, spec);
  }

  const packed: { manifest: Manifest; tarball: string; integrity: string; shasum: string }[] = [];

  try {
    for (const dirName of PACK_ORDER) {
      const entry = originals.get(dirName)!;
      const version = options.version ?? entry.manifest.version;
      const pkgDir = path.join(PACKAGES_DIR, dirName);
      const rewritten: Manifest = {
        ...entry.manifest,
        version,
        ...(entry.manifest.dependencies
          ? { dependencies: resolveCatalog(entry.manifest.dependencies, catalog, workspaceSpecs) }
          : {}),
        ...(entry.manifest.peerDependencies
          ? { peerDependencies: resolveCatalog(entry.manifest.peerDependencies, catalog, workspaceSpecs) }
          : {}),
        ...(entry.manifest.optionalDependencies
          ? { optionalDependencies: resolveCatalog(entry.manifest.optionalDependencies, catalog, workspaceSpecs) }
          : {}),
      };
      // Drop workspace-only devDependencies from published tarballs.
      delete rewritten.devDependencies;

      await Bun.write(entry.file, JSON.stringify(rewritten, null, 2) + "\n");
      const filename = tarballFileName(rewritten.name, version);
      const tarball = path.join(OUT_DIR, filename);
      await $`bun pm pack --quiet --filename ${tarball}`.cwd(pkgDir);

      const bytes = new Uint8Array(await Bun.file(tarball).arrayBuffer());
      const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
      const shasum = createHash("sha1").update(bytes).digest("hex");
      packed.push({ manifest: rewritten, tarball, integrity, shasum });
      console.log(`packed ${rewritten.name}@${version} -> dist/packages/${filename} (${(bytes.length / 1024).toFixed(1)} KB)`);
    }
  } finally {
    for (const { file, raw } of originals.values()) {
      await Bun.write(file, raw);
    }
  }

  if (options.registryBaseUrl) {
    for (const item of packed) {
      const filename = path.basename(item.tarball);
      const tarballUrl = `${options.registryBaseUrl}/packages/${filename}`;
      const doc = {
        name: item.manifest.name,
        "dist-tags": { latest: item.manifest.version },
        versions: {
          [item.manifest.version]: {
            ...item.manifest,
            dist: {
              tarball: tarballUrl,
              shasum: item.shasum,
              integrity: item.integrity,
            },
          },
        },
      };
      const metaPath = path.join(REGISTRY_DIR, ...item.manifest.name.split("/"));
      await mkdir(path.dirname(metaPath), { recursive: true });
      await Bun.write(metaPath, JSON.stringify(doc, null, 2) + "\n");
    }
    console.log(`\nWrote ${packed.length} static registry manifests to dist/registry/`);
  }
}

if (import.meta.main) {
  await packAll(parseArgs(process.argv.slice(2)));
}
