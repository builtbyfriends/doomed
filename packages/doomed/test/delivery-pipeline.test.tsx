/** @jsxImportSource doomed */
// End-to-end tests for Doomed's feature-hash check cache, Ed25519 + OpenSSH SSHSIG receipts,
// canary/lkgr channels, receipt-gated publishing, crash incident quarantine, and rollback replay capture.
import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { exportPublicKeySsh, readOrCreatePrivateKey, readPublicKey } from "@doomed/cli/keys";
import { loadProject } from "@doomed/cli/project";
import { formatRecordingJsonl, type CrashIncident } from "@doomed/updater/incidents";
import { launch } from "@doomed/updater/launch";
import { verifyCheckReceipt, type DoomedCheckReceipt } from "@doomed/updater/receipt";
import { createRelease, TARGET } from "@doomed/updater/release";
import { startUpdateServer } from "@doomed/updater/server";
import { readRecording, recordingPath, startRecording } from "@doomed/ui/inspect/recording";
import { listenForReleases } from "@doomed/updater/stream";
import { Updater, type UpdateStep } from "@doomed/updater";
import { TestProject } from "./project";
import { waitFor } from "./wait";

const CLI = resolve(import.meta.dir, "../bin/doomed.ts");
const FRAMEWORK = resolve(import.meta.dir, "..");

function createMiniFeatureProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "doomed-pipe-"));
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name: "mini-pipe",
      private: true,
      dependencies: { doomed: `file:${resolve(import.meta.dir, "..")}` },
    }),
  );
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ESNext",
        module: "ESNext",
        moduleResolution: "bundler",
        jsx: "react-jsx",
        jsxImportSource: "doomed",
        strict: true,
        noEmit: true,
      },
    }),
  );
  writeFileSync(
    join(dir, "doomed.config.ts"),
    `import { defineConfig } from "doomed";
export default defineConfig({
  id: "com.test.pipeline",
  name: "Pipeline",
  version: "1.0.0",
  entry: "src/app.tsx",
  window: { width: 480, height: 360 },
});
`,
  );
  Bun.spawnSync(["mkdir", "-p", join(dir, "src")]);
  writeFileSync(
    join(dir, "src/catalog.tsx"),
    `import { feature, number, Press, Stack, Text } from "doomed";

export const Catalog = feature("catalog", {
  state: { count: number(1) },
  actions: {
    bump: { run: (s) => { s.count += 1; } },
  },
  checks: {
    "count is positive": (s) => s.count >= 1,
  },
  view: (s, a) => (
    <Stack gap="sm">
      <Text>{\`Items: \${s.count}\`}</Text>
      <Press label="Add Item" onPress={() => a.bump()} />
    </Stack>
  ),
});
`,
  );
  writeFileSync(
    join(dir, "src/cart.tsx"),
    `import { feature, number, Press, Stack, Text } from "doomed";
import { Catalog } from "./catalog";

export const Cart = feature("cart", {
  uses: { Catalog },
  state: { added: number(0) },
  actions: {
    add: { run: (s) => { s.added += 1; } },
  },
  checks: {
    "added is non-negative": (s) => s.added >= 0,
  },
  view: (s, a, _db, uses) => (
    <Stack gap="sm">
      <Text>{\`Cart: \${s.added} of \${uses.Catalog.state.count}\`}</Text>
      <Press label="Add to Cart" color="accent" onPress={() => a.add()} />
    </Stack>
  ),
});
`,
  );
  writeFileSync(
    join(dir, "src/app.tsx"),
    `import { app, Stack } from "doomed";
import { Cart } from "./cart";
import { Catalog } from "./catalog";

export default app({
  title: "Pipeline",
  features: [Catalog, Cart],
  view: () => (
    <Stack gap="md">
      <Catalog />
      <Cart />
    </Stack>
  ),
});
`,
  );
  writeFileSync(
    join(dir, "src/catalog.test.ts"),
    `import { test } from "doomed/test";

test("catalog increments", (t) => {
  t.sees("Items: 1");
  t.press("Add Item");
  t.sees("Items: 2");
});
`,
  );
  writeFileSync(
    join(dir, "src/cart.test.ts"),
    `import { test } from "doomed/test";

test("cart increments", (t) => {
  t.sees("Cart: 0 of 1");
  t.press("Add to Cart");
  t.sees("Cart: 1 of 1");
});
`,
  );
  // Link packages/doomed as node_modules/doomed (same layout as TestProject.create).
  mkdirSync(join(dir, "node_modules"), { recursive: true });
  symlinkSync(FRAMEWORK, join(dir, "node_modules", "doomed"), "junction");
  return dir;
}

test("check runs the tests again when code that isn't a feature changes", () => {
  const dir = createMiniFeatureProject();
  try {
    const check = () => {
      const { exitCode, stdout } = Bun.spawnSync([process.execPath, CLI, "check", "--runs", "5", "--json"], { cwd: dir });
      const { tests, explore } = JSON.parse(stdout.toString());
      return { exitCode, passed: tests.passed, cached: tests.cached, isExploreCached: explore.cached };
    };
    // A component in the app, and one in a package that the app has.
    mkdirSync(join(dir, "node_modules/parts"));
    writeFileSync(join(dir, "node_modules/parts/package.json"), '{ "name": "parts", "exports": "./index.ts" }');
    writeFileSync(join(dir, "node_modules/parts/index.ts"), 'export const add = "Add to Cart";');
    writeFileSync(join(dir, "src/names.ts"), 'export { add } from "parts";\nexport const items = "Items";\n');
    const edit = (file: string, from: string, to: string) => {
      const code = readFileSync(join(dir, file), "utf8");
      expect(code).toContain(from);
      writeFileSync(join(dir, file), code.replace(from, to));
    };
    edit("src/cart.tsx", 'label="Add to Cart"', "label={add}");
    writeFileSync(join(dir, "src/cart.tsx"), `import { add } from "./names";\n${readFileSync(join(dir, "src/cart.tsx"), "utf8")}`);

    expect(check()).toEqual({ exitCode: 0, passed: 2, cached: 0, isExploreCached: false });
    expect(check()).toEqual({ exitCode: 0, passed: 2, cached: 2, isExploreCached: true });
    edit("src/names.ts", '"Items"', '"Things"');
    expect(check()).toEqual({ exitCode: 0, passed: 2, cached: 0, isExploreCached: false });
    edit("node_modules/parts/index.ts", "Add to Cart", "Buy");
    expect(check()).toMatchObject({ exitCode: 1, passed: 1, cached: 0 });
    edit("node_modules/parts/index.ts", "Buy", "Add to Cart");

    // What only the config imports, and what only a CommonJS file requires.
    writeFileSync(join(dir, "src/sizes.cjs"), "module.exports = { sm: 8 };\n");
    writeFileSync(join(dir, "src/space.cts"), 'module.exports = require("./sizes.cjs");\n');
    const config = readFileSync(join(dir, "doomed.config.ts"), "utf8");
    writeFileSync(join(dir, "doomed.config.ts"), `import "./src/space.cts";\n${config}`);
    expect(check()).toMatchObject({ exitCode: 0, cached: 0 });
    expect(check()).toMatchObject({ exitCode: 0, cached: 2, isExploreCached: true });
    edit("src/sizes.cjs", "8", "6");
    expect(check()).toMatchObject({ exitCode: 0, cached: 0, isExploreCached: false });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);

test("a change in one feature keeps the results of the others when the code is behind a link", () => {
  const dir = createMiniFeatureProject();
  try {
    renameSync(join(dir, "src"), join(dir, "node_modules/code"));
    symlinkSync(join(dir, "node_modules/code"), join(dir, "src"), "junction");
    const check = () => JSON.parse(Bun.spawnSync([process.execPath, CLI, "check", "--runs", "5", "--json"], { cwd: dir }).stdout.toString()).tests;
    expect(check()).toMatchObject({ passed: 2, cached: 0 });
    const file = join(dir, "src/cart.tsx");
    writeFileSync(file, `${readFileSync(file, "utf8")}\n// Changed`);
    expect(check()).toMatchObject({ passed: 2, cached: 1 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);

describe("Feature-hash graph, incremental check cache, and signed Ed25519 + SSHSIG receipts", () => {
  test("transitive hashes isolate sibling features, cache reuses untouched cones, and test tampering invalidates cache", async () => {
    const dir = createMiniFeatureProject();
    try {
      const runCli = (args: string[]) => {
        const res = Bun.spawnSync([process.execPath, CLI, ...args], { cwd: dir });
        return {
          exitCode: res.exitCode,
          stdout: res.stdout.toString(),
          stderr: res.stderr.toString(),
        };
      };

      // 1. Inspect initial outline --deps --json hashes
      const o1 = runCli(["outline", "--deps", "--json"]);
      expect(o1.exitCode).toBe(0);
      const parsedO1 = JSON.parse(o1.stdout);
      const cat1 = parsedO1.features.find((f: any) => f.name === "catalog");
      const cart1 = parsedO1.features.find((f: any) => f.name === "cart");
      expect(cat1.file).toBe("src/catalog.tsx");
      expect(cart1.file).toBe("src/cart.tsx");
      expect(cart1.uses).toEqual(["catalog"]);
      expect(cat1.transitiveHash).toHaveLength(64);
      expect(cart1.transitiveHash).toHaveLength(64);

      // 2. First check with --sign-receipt runs everything fresh (cached = 0) and writes a signed receipt
      const c1 = runCli([
        "check",
        "--runs",
        "20",
        "--sign-receipt",
        "--bundle-id",
        "bnd_test_1",
        "--check-name",
        "doomed:check",
        "--json",
      ]);
      expect(c1.exitCode).toBe(0);
      const r1 = JSON.parse(c1.stdout);
      expect(r1.ok).toBe(true);
      expect(r1.tests.passed).toBe(2);
      expect(r1.tests.cached).toBe(0);
      expect(r1.explore.cached).toBe(false);
      expect(existsSync(join(dir, "dist/check-receipt.json"))).toBe(true);

      const receipt: DoomedCheckReceipt = r1.receipt;
      expect(receipt.schemaVersion).toBe(1);
      expect(receipt.app).toBe("com.test.pipeline");
      expect(receipt.savedShapeCompatible).toBe(true);
      expect(receipt.signature.startsWith("doomed-ed25519:")).toBe(true);
      expect(receipt.veinReceipt.signature.startsWith("ssh-ed25519:-----BEGIN SSH SIGNATURE-----")).toBe(true);
      expect(receipt.publicKeySsh.startsWith("com.test.pipeline ssh-ed25519 ")).toBe(true);

      // 3. Verify Ed25519 receipt signature (accepts real key, rejects rogue key & tampered payload)
      const project = await loadProject(dir);
      const pubKey = await readPublicKey(project);
      expect(verifyCheckReceipt(receipt, "com.test.pipeline", pubKey)).toEqual({ ok: true });

      const rogue = generateKeyPairSync("ed25519");
      const rogueCheck = verifyCheckReceipt(receipt, "com.test.pipeline", rogue.publicKey);
      expect(rogueCheck.ok).toBe(false);
      if (!rogueCheck.ok) expect(rogueCheck.code).toBe("bad_signature");

      const tampered = { ...receipt, veinReceipt: { ...receipt.veinReceipt, exit_code: 1 } };
      const tamperedCheck = verifyCheckReceipt(tampered, "com.test.pipeline", pubKey);
      expect(tamperedCheck.ok).toBe(false);

      // 4. Verify OpenSSH SSHSIG signature natively with `ssh-keygen -Y verify` (exact Vein verification path!)
      const sshDir = mkdtempSync(join(tmpdir(), "doomed-sshvfy-"));
      try {
        const signersPath = join(sshDir, "allowed_signers");
        const msgPath = join(sshDir, "payload.txt");
        const sigPath = join(sshDir, "payload.txt.sig");
        writeFileSync(signersPath, `${receipt.publicKeySsh}\n`);
        writeFileSync(msgPath, receipt.payload);
        writeFileSync(sigPath, receipt.veinReceipt.signature.slice("ssh-ed25519:".length));

        const fp = Bun.spawnSync(["ssh-keygen", "-Y", "find-principals", "-f", signersPath, "-s", sigPath]);
        expect(fp.exitCode).toBe(0);
        expect(fp.stdout.toString().trim()).toBe("com.test.pipeline");

        const vf = Bun.spawnSync([
          "/bin/sh",
          "-c",
          'ssh-keygen -Y verify -f "$1" -I "$2" -n vein-receipt -s "$3" < "$4"',
          "--",
          signersPath,
          "com.test.pipeline",
          sigPath,
          msgPath,
        ]);
        expect(vf.exitCode).toBe(0);
      } finally {
        rmSync(sshDir, { recursive: true, force: true });
      }

      // 5. Second check with no edits hits both test cache (2/2 cached) and explore cache
      const c2 = runCli(["check", "--runs", "20", "--json"]);
      expect(c2.exitCode).toBe(0);
      const r2 = JSON.parse(c2.stdout);
      expect(r2.tests.cached).toBe(2);
      expect(r2.explore.cached).toBe(true);

      // 6. Edit ONLY cart.tsx: catalog.transitiveHash stays identical -> catalog.test.ts stays cached, cart.test.ts reruns!
      const cartPath = join(dir, "src/cart.tsx");
      writeFileSync(cartPath, readFileSync(cartPath, "utf8").replace("Add to Cart", "Add To Cart"));
      const o2 = JSON.parse(runCli(["outline", "--deps", "--json"]).stdout);
      expect(o2.features.find((f: any) => f.name === "catalog").transitiveHash).toBe(cat1.transitiveHash);
      expect(o2.features.find((f: any) => f.name === "cart").transitiveHash).not.toBe(cart1.transitiveHash);

      // Update cart.test.ts? No — leave cart.test.ts untouched first, edit cart.tsx back to same label with a comment so test passes
      writeFileSync(cartPath, `${readFileSync(cartPath, "utf8").replace("Add To Cart", "Add to Cart")}\n// cart changed\n`);
      const c3 = runCli(["check", "--runs", "20", "--json"]);
      expect(c3.exitCode).toBe(0);
      const r3 = JSON.parse(c3.stdout);
      expect(r3.tests.passed).toBe(2);
      expect(r3.tests.cached).toBe(1); // catalog.test.ts cached, cart.test.ts re-executed!
      expect(r3.explore.cached).toBe(false); // featureGraphHash changed so explore re-ran!

      // 7. Editing a test file changes testSuiteSha and invalidates ALL cached test verdicts (anti-tamper)
      const catTestPath = join(dir, "src/catalog.test.ts");
      writeFileSync(catTestPath, `${readFileSync(catTestPath, "utf8")}\n// edited test\n`);
      const c4 = runCli(["check", "--runs", "20", "--json"]);
      expect(c4.exitCode).toBe(0);
      const r4 = JSON.parse(c4.stdout);
      expect(r4.tests.cached).toBe(0);
      expect(r4.testSuiteSha).not.toBe(r1.testSuiteSha);

      // 8. `doomed keys --ssh` prints the exact OpenSSH allowed_signers line
      const k = runCli(["keys", "--ssh"]);
      expect(k.exitCode).toBe(0);
      expect(k.stdout.trim()).toBe(receipt.publicKeySsh);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("Update server channels (canary -> lkgr), receipt gating, and crash incident quarantine", () => {
  const keys = generateKeyPairSync("ed25519");
  const rogueKeys = generateKeyPairSync("ed25519");

  async function makeSignedReceipt(privateKey: typeof keys.privateKey, appId: string, overrides: Partial<DoomedCheckReceipt> = {}) {
    const dir = createMiniFeatureProject();
    try {
      const project = await loadProject(dir);
      await readOrCreatePrivateKey(project);
      // Sign directly with the test key so we control valid vs rogue keys cleanly.
      const { signEd25519, signSshSig, publicKeySha256 } = await import("@doomed/cli/keys");
      const { receiptSignedText, receiptSigningPayload } = await import("@doomed/updater/receipt");
      const veinReceipt = {
        id: "rcp_doomed_test",
        bundle_id: "bnd_1",
        check_name: "doomed:check",
        command: "doomed check --receipt",
        tree_sha: "tree_abc",
        test_suite_sha: "sha256:suite",
        env_fingerprint: "darwin-arm64",
        exit_code: 0,
        duration_ms: 42,
        log_digest: "sha256:log",
        log_tail: "ok",
        runner_id: "doomed-cli",
        trust_tier: "SelfReported" as const,
        signature: "",
      };
      const payload = receiptSigningPayload(veinReceipt);
      veinReceipt.signature = signSshSig(payload, "vein-receipt", privateKey);
      const receipt = {
        schemaVersion: 1 as const,
        app: appId,
        treeSha: "tree_abc",
        testSuiteSha: "sha256:suite",
        envFingerprint: "darwin-arm64",
        featureGraphHash: "graph_1",
        features: [],
        savedShapeCompatible: true,
        savedShapeIssues: [],
        checks: {
          types: { ok: true },
          rules: { ok: true, violations: 0, contrast: 0 },
          audit: { ok: true, errors: 0, warnings: 0 },
          tests: { ok: true, passed: 1, total: 1, cached: 0 },
          explore: { ok: true, runs: 20, cached: false, token: null },
        },
        ok: true,
        durationMs: 42,
        publicKeySha256: publicKeySha256(privateKey),
        publicKeySsh: exportPublicKeySsh(privateKey, appId),
        payload,
        signature: signEd25519(payload, privateKey),
        veinReceipt,
        ...overrides,
      };
      return { ...receipt, receiptSignature: signEd25519(receiptSignedText(receipt), privateKey) };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test("canary isolates unverified releases, receipt gate blocks unverified publishes, and crash incidents quarantine + block lkgr promotion", async () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-channels-"));
    const appId = "com.test.chan";
    const server = await startUpdateServer({
      app: appId,
      publicKey: keys.publicKey,
      directory: dir,
      port: 0,
      requireReceipt: true,
    });

    const mkWhole = (version: number, byte: number) => {
      const bin = new Uint8Array(16).fill(byte);
      return createRelease({ app: appId, target: TARGET, version, contract: "c1", treeSha: "tree_abc" }, bin, zstdCompressSync(bin), keys.privateKey);
    };

    try {
      const validReceipt = await makeSignedReceipt(keys.privateKey, appId);
      const rogueReceipt = await makeSignedReceipt(rogueKeys.privateKey, appId);

      // 1. Missing receipt rejected (400); rogue receipt rejected (403)
      const noRec = await fetch(`${server.url}releases?channel=canary`, {
        method: "POST",
        body: JSON.stringify([mkWhole(1000, 1)]),
      });
      expect(noRec.status).toBe(400);

      const badRec = await fetch(`${server.url}releases?channel=canary`, {
        method: "POST",
        body: JSON.stringify({ releases: [mkWhole(1000, 1)], receipt: rogueReceipt }),
      });
      expect(badRec.status).toBe(403);

      // 2. Connect canary and lkgr subscribers
      const canaryVersions: number[] = [];
      const lkgrVersions: number[] = [];
      const abort = new AbortController();
      const canaryStream = listenForReleases(
        `${server.url}`,
        {
          version: () => 500,
          onDownloadStart() {},
          async onRelease(s) {
            canaryVersions.push(JSON.parse(s.payload).version);
          },
          onNewest() {},
        },
        abort.signal,
        "canary",
      );
      const lkgrStream = listenForReleases(
        `${server.url}`,
        {
          version: () => 500,
          onDownloadStart() {},
          async onRelease(s) {
            lkgrVersions.push(JSON.parse(s.payload).version);
          },
          onNewest() {},
        },
        abort.signal,
        "lkgr",
      );

      try {
        // 3. Publish v1000 to canary with valid receipt -> canary gets it, lkgr does NOT
        const pub1 = await fetch(`${server.url}releases?channel=canary`, {
          method: "POST",
          body: JSON.stringify({ releases: [mkWhole(1000, 1)], receipt: validReceipt }),
        });
        expect(pub1.status).toBe(200);
        await waitFor("canary receives v1000", () => (canaryVersions.includes(1000) ? true : undefined));
        await Bun.sleep(100);
        expect(lkgrVersions).toEqual([]);

        // 4. Promote canary -> lkgr -> lkgr client receives v1000 live!
        const prom1 = await fetch(`${server.url}channels/promote`, {
          method: "POST",
          body: JSON.stringify({ from: "canary", to: "lkgr" }),
        });
        expect(prom1.status).toBe(200);
        await waitFor("lkgr receives v1000", () => (lkgrVersions.includes(1000) ? true : undefined));

        // 5. Publish broken v2000 to canary, then report a crash incident with deterministic recording
        const pub2 = await fetch(`${server.url}releases?channel=canary`, {
          method: "POST",
          body: JSON.stringify({ releases: [mkWhole(2000, 2)], receipt: validReceipt }),
        });
        expect(pub2.status).toBe(200);
        await waitFor("canary receives v2000", () => (canaryVersions.includes(2000) ? true : undefined));

        const incRes = await fetch(`${server.url}incidents`, {
          method: "POST",
          body: JSON.stringify({
            app: appId,
            target: TARGET,
            version: 2000,
            fallbackVersion: 1000,
            channel: "canary",
            reason: "Trial failed: TypeError: boom",
            stage: "trial",
            timestamp: Date.now(),
            recording: {
              from: { state: { cart: { added: 0 } } },
              entries: [{ type: "action", name: "cart.add", input: {}, by: "person", at: 1, seed: 7 }],
            },
          }),
        });
        expect(incRes.status).toBe(201);
        const { id } = (await incRes.json()) as { id: string };

        // 6. The report alone already blocks promotion (409 Conflict). Confirming it also moves canary back.
        const blocked = await fetch(`${server.url}channels/promote`, {
          method: "POST",
          body: JSON.stringify({ from: "canary", to: "lkgr", version: 2000 }),
        });
        expect(blocked.status).toBe(409);

        const confirmed = await fetch(`${server.url}incidents/${id}/confirm`, { method: "POST" });
        expect(await confirmed.json()).toMatchObject({ quarantined: true, rolledBack: { canary: 1000 } });

        // 7. Fetching incident returns deterministic recording playable by `readRecording` / `doomed open`
        const fetched = (await (await fetch(`${server.url}incidents/${id}`)).json()) as CrashIncident;
        expect(fetched.recording?.entries).toHaveLength(1);
        const recPath = join(dir, "repro.jsonl");
        writeFileSync(recPath, formatRecordingJsonl(fetched.recording!));
        const loadedRec = readRecording(recPath);
        expect(loadedRec.entries).toHaveLength(1);
        expect(loadedRec.from).toEqual({ state: { cart: { added: 0 } } });

        // 8. Publishing fixed v3000 to canary and promoting bypasses quarantined v2000 cleanly!
        const pub3 = await fetch(`${server.url}releases?channel=canary`, {
          method: "POST",
          body: JSON.stringify({ releases: [mkWhole(3000, 3)], receipt: validReceipt }),
        });
        expect(pub3.status).toBe(200);
        const prom3 = await fetch(`${server.url}channels/promote`, {
          method: "POST",
          body: JSON.stringify({ from: "canary", to: "lkgr" }),
        });
        expect(prom3.status).toBe(200);
        await waitFor("lkgr receives healed v3000", () => (lkgrVersions.includes(3000) ? true : undefined));
        expect(lkgrVersions).not.toContain(2000);
      } finally {
        abort.abort();
        await Promise.allSettled([canaryStream, lkgrStream]);
      }

      // 9. Restarting server preserves channels.json & incidents on disk
      await server.stop();
      const restarted = await startUpdateServer({
        app: appId,
        publicKey: keys.publicKey,
        directory: dir,
        port: 0,
      });
      try {
        const ch = (await (await fetch(`${restarted.url}channels`)).json()) as any;
        expect(ch.channels.lkgr[TARGET]).toBe(3000);
        expect(ch.quarantined[TARGET]["2000"]).toHaveLength(1);
        const list = (await (await fetch(`${restarted.url}incidents?status=open`)).json()) as { incidents: CrashIncident[] };
        expect(list.incidents).toHaveLength(1);
      } finally {
        await restarted.stop();
      }
    } finally {
      await server.stop().catch(() => {});
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Live Updater rollback automatically reports crash incident with deterministic recording", () => {
  const ORANGE = 0xff5a36;
  const BLUE = 0x3a7bff;
  const square = (color: number, more = "") => `
    import type { AppContext } from "doomed";
    export function start({ window }: AppContext) {
      window.draw([{ x: 220, y: 140, width: 200, height: 200, color: ${color} }]);
      ${more}
    }
  `;

  test("Updater trial crash rolls back to previous binary AND auto-reports an open incident + recording to the server", async () => {
    await using project = await TestProject.create(square(ORANGE));
    const appId = `dev.doomed.updater.rollback.${Date.now()}`;
    const pubPem = readFileSync(join(project.directory, "keys/update-public.pem"), "utf8");
    const privPem = readFileSync(join(project.directory, "keys/update-private.pem"), "utf8");
    const { createPrivateKey, createPublicKey } = await import("node:crypto");
    const privKey = createPrivateKey(privPem);
    const pubKey = createPublicKey(pubPem);
    const srvDir = mkdtempSync(join(tmpdir(), "doomed-upd-rb-"));
    const server = await startUpdateServer({
      app: appId,
      publicKey: pubKey,
      directory: srvDir,
      port: 0,
    });

    // Write a real redacted recording.jsonl for this app so Updater captures it on rollback.
    const recFile = recordingPath(appId);
    const recWriter = startRecording(recFile, { state: { cart: { added: 1 } } }, () => ({ state: { cart: { added: 1 } } }));
    recWriter({ type: "action", name: "cart.add", input: {}, by: "person", at: 100, seed: 42 });
    recWriter.close();

    // Compile a second executable that crashes 120ms into trial startup.
    const goodBytes = await Bun.file(project.executable).bytes();
    await project.publish(square(BLUE, `setTimeout(() => { throw new Error("boom in trial"); }, 120);`));
    const { latestVersions, readLatest } = await import("@doomed/cli/releases");
    const { windowContract } = await import("@doomed/cli/compile");
    const projObj = await loadProject(project.directory);
    const [brokenVersion] = await latestVersions(projObj);
    const brokenExec = (await readLatest(projObj, brokenVersion!)).executable;
    const contract = await windowContract();

    const updateOpts = { server: `${server.url}`, publicKey: pubPem, channel: "canary" };
    const launched = launch(appId, 1, updateOpts);
    // Seed v1 executable into update store so Updater can spawn it cleanly without execPath == bun.
    const v1Path = launched.store.executable(1);
    await Bun.write(v1Path, goodBytes);
    Bun.spawnSync(["chmod", "+x", v1Path]);

    const drawnColors: number[] = [];
    const steps: UpdateStep[] = [];
    const updater = new Updater(
      appId,
      0, // own != 1 so Updater executes store.executable(1)
      contract,
      updateOpts,
      launched,
      {
        size: () => ({ width: 640, height: 480 }),
        onDraw(shapes) {
          const first = shapes[0] as { color?: number } | undefined;
          if (first?.color !== undefined) drawnColors.push(first.color);
        },
        onTitle() {},
        onCopy() {},
        onSync() {},
        onExit() {},
        onStep(step) {
          steps.push(step);
        },
      },
    );

    // Seed v1 as the saved release in UpdateStore so Updater boots v1 cleanly.
    const v1Rel = createRelease({ app: appId, target: TARGET, version: 1, contract }, goodBytes, zstdCompressSync(goodBytes), privKey);
    launched.store.save({ release: { payload: v1Rel.payload, signature: v1Rel.signature } });

    try {
      await updater.start();
      await waitFor("v1 draws ORANGE", () => (drawnColors.includes(ORANGE) ? true : undefined));

      // Publish broken v2 onto canary channel
      const v2Version = 2;
      const v2Rel = createRelease(
        { app: appId, target: TARGET, version: v2Version, contract },
        brokenExec,
        zstdCompressSync(brokenExec),
        privKey,
      );
      const pub = await fetch(`${server.url}releases?channel=canary`, {
        method: "POST",
        body: JSON.stringify([v2Rel]),
      });
      expect(pub.status).toBe(200);

      // Watch Updater install v2 -> draw BLUE -> crash -> roll back to ORANGE -> auto-report incident!
      await waitFor("Updater draws BLUE then rolls back to ORANGE", () => {
        const blueIdx = drawnColors.indexOf(BLUE);
        if (blueIdx === -1) return undefined;
        return drawnColors.slice(blueIdx + 1).includes(ORANGE) ? true : undefined;
      });

      const incidents = await waitFor("server receives automatic crash incident", async () => {
        const res = await fetch(`${server.url}incidents?status=open`);
        const body = (await res.json()) as { incidents: CrashIncident[] };
        return body.incidents.length > 0 ? body.incidents : undefined;
      });
      expect(incidents[0]!.version).toBe(2);
      expect(incidents[0]!.fallbackVersion).toBe(1);
      expect(incidents[0]!.channel).toBe("canary");
      expect(incidents[0]!.stage).toBe("trial");
      expect(incidents[0]!.reason).toContain("boom in trial");
      expect(incidents[0]!.recording?.entries).toHaveLength(1);
      expect(incidents[0]!.recording?.from).toEqual({ state: { cart: { added: 1 } } });

      // The report must block promotion to lkgr
      const blocked = await fetch(`${server.url}channels/promote`, {
        method: "POST",
        body: JSON.stringify({ from: "canary", to: "lkgr", version: 2 }),
      });
      expect(blocked.status).toBe(409);
    } finally {
      await updater.close();
      await server.stop();
      rmSync(srvDir, { recursive: true, force: true });
      rmSync(join(recFile, ".."), { recursive: true, force: true });
    }
  }, 60_000);
});
