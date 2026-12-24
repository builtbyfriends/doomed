import { describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auditMacKeychain } from "../cli/keychain";
import type { Project } from "../cli/project";
import {
  buildEntitlementsPlist,
  formatCodesignError,
  inspectBinaryCodeSignature,
  parseProvisioningProfilePlist,
  resolveKeychainEntitlements,
  signExecutable,
} from "../cli/sign";
import {
  createNativeMacKeychainDriver,
  describeSecurityStatus,
  disableLegacyKeychainPrompts,
  ERR_SEC_INTERACTION_NOT_ALLOWED,
  ERR_SEC_ITEM_NOT_FOUND,
  ERR_SEC_MISSING_ENTITLEMENT,
  ERR_SEC_NOT_AVAILABLE,
  ERR_SEC_SUCCESS,
  inspectMacCodeSignature,
  isLegacyKeychainInteractionAllowed,
  MacKeychainAuthStorage,
  resolveMacKeychainPlan,
  type MacCodeSignatureInfo,
  type MacKeychainDriver,
  type MacKeychainQuery,
} from "../src/sync/keychain-macos";
import { createDesktopAuthStorage, FileAuthStorage } from "../src/sync/storage/sqlite";
import { UpdateStore } from "../src/updater/store";

const APP_ID = "com.example.shop";

const SIG_PROVISIONED: MacCodeSignatureInfo = {
  signed: true,
  adHoc: false,
  identifier: APP_ID,
  teamIdentifier: "TEAM123456",
  applicationIdentifier: `TEAM123456.${APP_ID}`,
  keychainAccessGroups: [`TEAM123456.${APP_ID}`],
  hasDataProtectionEntitlement: true,
  matchesAppId: true,
  hasStableIdentity: true,
};

const SIG_DEV_ID_UNPROVISIONED: MacCodeSignatureInfo = {
  signed: true,
  adHoc: false,
  identifier: APP_ID,
  teamIdentifier: "TEAM123456",
  applicationIdentifier: null,
  keychainAccessGroups: [],
  hasDataProtectionEntitlement: false,
  matchesAppId: true,
  hasStableIdentity: true,
};

const SIG_ADHOC: MacCodeSignatureInfo = {
  signed: true,
  adHoc: true,
  identifier: APP_ID,
  teamIdentifier: null,
  applicationIdentifier: null,
  keychainAccessGroups: [],
  hasDataProtectionEntitlement: false,
  matchesAppId: true,
  hasStableIdentity: false,
};

const SIG_BUN_HOST: MacCodeSignatureInfo = {
  signed: true,
  adHoc: false,
  identifier: "bun",
  teamIdentifier: "7FRXF46ZSN",
  applicationIdentifier: null,
  keychainAccessGroups: [],
  hasDataProtectionEntitlement: false,
  matchesAppId: false,
  hasStableIdentity: false,
};

function makeMockDriver(opts: { readStatus?: number; writeStatus?: number; removeStatus?: number } = {}) {
  const store = new Map<string, string>();
  const calls: Array<{ op: "read" | "write" | "remove"; query: MacKeychainQuery; value?: string }> = [];
  const keyOf = (q: MacKeychainQuery) => `${q.store}|${q.accessGroup ?? ""}|${q.service}|${q.account}`;

  const driver: MacKeychainDriver = {
    disableLegacyPrompts: () => true,
    read(query) {
      calls.push({ op: "read", query });
      if (opts.readStatus !== undefined) return { status: opts.readStatus, value: null };
      const val = store.get(keyOf(query));
      return val === undefined ? { status: ERR_SEC_ITEM_NOT_FOUND, value: null } : { status: ERR_SEC_SUCCESS, value: val };
    },
    write(query, value) {
      calls.push({ op: "write", query, value });
      if (opts.writeStatus !== undefined) return opts.writeStatus;
      store.set(keyOf(query), value);
      return ERR_SEC_SUCCESS;
    },
    remove(query) {
      calls.push({ op: "remove", query });
      if (opts.removeStatus !== undefined) return opts.removeStatus;
      return store.delete(keyOf(query)) ? ERR_SEC_SUCCESS : ERR_SEC_ITEM_NOT_FOUND;
    },
  };
  return { driver, store, calls };
}

describe("macOS Keychain policy planner (zero password prompts)", () => {
  test("auto mode picks Data Protection Keychain only when signed with Team ID, matching app id, and DP entitlements", () => {
    const plan = resolveMacKeychainPlan({ appId: APP_ID, signature: SIG_PROVISIONED, env: {} });
    expect(plan.backend).toBe("data-protection");
    expect(plan.promptsDisabled).toBe(true);
    expect(plan.accessGroup).toBe(`TEAM123456.${APP_ID}`);
    expect(plan.service).toBe(APP_ID);
    expect(plan.account).toBe("sync-auth");
  });

  test("auto mode skips legacy login Keychain for ad-hoc, dev, bun host, hidden tests, and un-provisioned Developer ID builds", () => {
    const adHoc = resolveMacKeychainPlan({ appId: APP_ID, signature: SIG_ADHOC, env: {} });
    expect(adHoc.backend).toBe("file");
    expect(adHoc.reason).toContain("ad-hoc");

    const devMode = resolveMacKeychainPlan({ appId: APP_ID, signature: SIG_PROVISIONED, isDev: true, env: {} });
    expect(devMode.backend).toBe("file");
    expect(devMode.reason).toContain("doomed dev");

    const bunHost = resolveMacKeychainPlan({ appId: APP_ID, signature: SIG_BUN_HOST, env: {} });
    expect(bunHost.backend).toBe("file");
    expect(bunHost.reason).toContain('"bun"');

    const hidden = resolveMacKeychainPlan({ appId: APP_ID, signature: SIG_PROVISIONED, env: { DOOMED_HIDDEN: "1" } });
    expect(hidden.backend).toBe("file");
    expect(hidden.reason).toContain("DOOMED_HIDDEN=1");

    const unprovisioned = resolveMacKeychainPlan({ appId: APP_ID, signature: SIG_DEV_ID_UNPROVISIONED, env: {} });
    expect(unprovisioned.backend).toBe("file");
    expect(unprovisioned.reason).toContain("embedded.provisionprofile");
  });

  test("explicit legacy opt-in allows non-interactive legacy Keychain ONLY for stable Developer ID binaries matching app id", () => {
    const allowed = resolveMacKeychainPlan({ appId: APP_ID, config: "legacy", signature: SIG_DEV_ID_UNPROVISIONED, env: {} });
    expect(allowed.backend).toBe("legacy");
    expect(allowed.promptsDisabled).toBe(true);

    // Still refuses ad-hoc, dev, and mismatched host binaries even if mode="legacy" is set.
    expect(resolveMacKeychainPlan({ appId: APP_ID, config: "legacy", signature: SIG_ADHOC, env: {} }).backend).toBe("file");
    expect(resolveMacKeychainPlan({ appId: APP_ID, config: "legacy", signature: SIG_BUN_HOST, env: {} }).backend).toBe("file");
    expect(resolveMacKeychainPlan({ appId: APP_ID, config: "legacy", signature: SIG_DEV_ID_UNPROVISIONED, isDev: true, env: {} }).backend).toBe(
      "file",
    );
  });

  test("DOOMED_KEYCHAIN_MODE env overrides config mode cleanly", () => {
    const forcedFile = resolveMacKeychainPlan({
      appId: APP_ID,
      config: "data-protection",
      signature: SIG_PROVISIONED,
      env: { DOOMED_KEYCHAIN_MODE: "file" },
    });
    expect(forcedFile.backend).toBe("file");
    expect(forcedFile.requestedMode).toBe("file");
  });
});

describe("MacKeychainAuthStorage runtime behavior & fallback guarantees", () => {
  test("persists in Data Protection Keychain, migrates prior auth.json, and wipes both on signOut", () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-kc-dp-"));
    const authFile = join(dir, "auth.json");
    try {
      const fileFallback = new FileAuthStorage(APP_ID, authFile);
      fileFallback.save({ token: "legacy_file_tok", refreshToken: "legacy_ref" });
      expect(existsSync(authFile)).toBe(true);

      const { driver, calls } = makeMockDriver();
      const auth = new MacKeychainAuthStorage(APP_ID, {
        fallback: fileFallback,
        driver,
        signature: SIG_PROVISIONED,
        env: {},
      });

      // Load migrates preexisting auth.json into Data Protection Keychain and deletes the plaintext file.
      expect(auth.load()).toEqual({ token: "legacy_file_tok", refreshToken: "legacy_ref" });
      expect(existsSync(authFile)).toBe(false);
      expect(auth.diagnostic().migratedFromFile).toBe(true);
      expect(auth.diagnostic().activeBackend).toBe("data-protection");
      expect(calls.some((c) => c.op === "write" && c.query.store === "data-protection")).toBe(true);

      // Update credentials in Keychain without re-creating plaintext file.
      auth.save({ token: "fresh_tok", refreshToken: "fresh_ref" });
      expect(existsSync(authFile)).toBe(false);
      expect(auth.load()).toEqual({ token: "fresh_tok", refreshToken: "fresh_ref" });

      // Sign out deletes from both Keychain and file.
      auth.save(null);
      expect(auth.load()).toBeNull();
      expect(calls.some((c) => c.op === "remove" && c.query.store === "data-protection")).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("never invokes Security.framework when ad-hoc or in dev mode", () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-kc-adhoc-"));
    const authFile = join(dir, "auth.json");
    try {
      const { driver, calls } = makeMockDriver();
      const auth = new MacKeychainAuthStorage(APP_ID, {
        fallback: new FileAuthStorage(APP_ID, authFile),
        driver,
        signature: SIG_ADHOC,
        env: {},
      });
      auth.save({ token: "dev_tok" });
      expect(auth.load()).toEqual({ token: "dev_tok" });
      auth.save(null);
      expect(calls).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("downgrades silently to 0600 file storage on errSecMissingEntitlement (-34018) and errSecInteractionNotAllowed (-25308)", () => {
    for (const status of [ERR_SEC_MISSING_ENTITLEMENT, ERR_SEC_INTERACTION_NOT_ALLOWED, ERR_SEC_NOT_AVAILABLE]) {
      const dir = mkdtempSync(join(tmpdir(), "doomed-kc-fb-"));
      const authFile = join(dir, "auth.json");
      try {
        const { driver, calls } = makeMockDriver({ readStatus: status, writeStatus: status });
        const auth = new MacKeychainAuthStorage(APP_ID, {
          fallback: new FileAuthStorage(APP_ID, authFile),
          driver,
          signature: SIG_PROVISIONED,
          env: {},
        });

        auth.save({ token: "safe_tok", refreshToken: "safe_ref" });
        expect(auth.diagnostic().activeBackend).toBe("file");
        expect(auth.diagnostic().fallbackStatus).toBe(status);
        expect(auth.diagnostic().fallbackReason).toBe(describeSecurityStatus(status));
        expect(auth.load()).toEqual({ token: "safe_tok", refreshToken: "safe_ref" });
        if (process.platform !== "win32") {
          expect(statSync(authFile).mode & 0o777).toBe(0o600);
        }
        // Subsequent reads/writes stay on file fallback without re-hitting broken Keychain.
        expect(calls.length).toBe(1);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  test("preserves auth.json and downgrades if Keychain write succeeds but read-verify fails (VerifiedCutover invariant)", () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-kc-verify-"));
    const authFile = join(dir, "auth.json");
    try {
      const fileFallback = new FileAuthStorage(APP_ID, authFile);
      fileFallback.save({ token: "must_not_lose", refreshToken: "ref_keep" });

      // Write reports success (0), but read-back fails (e.g. unreadable access group / interaction blocked).
      const { driver } = makeMockDriver({ readStatus: ERR_SEC_ITEM_NOT_FOUND, writeStatus: ERR_SEC_SUCCESS });
      const auth = new MacKeychainAuthStorage(APP_ID, {
        fallback: fileFallback,
        driver,
        signature: SIG_PROVISIONED,
        env: {},
      });

      expect(auth.load()).toEqual({ token: "must_not_lose", refreshToken: "ref_keep" });
      // Plaintext auth.json MUST NOT be deleted because Keychain read-back did not verify!
      expect(existsSync(authFile)).toBe(true);
      expect(auth.diagnostic().migratedFromFile).toBe(false);
      expect(auth.diagnostic().activeBackend).toBe("file");

      // Also verify save() read-verifies before tombstoning a preexisting auth.json.
      const dir2 = mkdtempSync(join(tmpdir(), "doomed-kc-verify-save-"));
      const authFile2 = join(dir2, "auth.json");
      try {
        const fb2 = new FileAuthStorage(APP_ID, authFile2);
        fb2.save({ token: "old_tok" });
        const { driver: brokenReadDriver } = makeMockDriver({ readStatus: ERR_SEC_INTERACTION_NOT_ALLOWED, writeStatus: ERR_SEC_SUCCESS });
        const auth2 = new MacKeychainAuthStorage(APP_ID, {
          fallback: fb2,
          driver: brokenReadDriver,
          signature: SIG_PROVISIONED,
          env: {},
        });
        auth2.save({ token: "new_tok" });
        expect(existsSync(authFile2)).toBe(true);
        expect(fb2.load()).toEqual({ token: "new_tok" });
        expect(auth2.diagnostic().activeBackend).toBe("file");
      } finally {
        rmSync(dir2, { recursive: true, force: true });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Provisioning profile, entitlements, and live-update bundle continuity", () => {
  const samplePlist = (opts: { appId?: string; groups?: string[]; expires?: string; getTaskAllow?: boolean; provisionedDevices?: string[] } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>Name</key>
  <string>Shop Developer ID</string>
  <key>TeamIdentifier</key>
  <array><string>TEAM123456</string></array>
  ${opts.provisionedDevices ? `<key>ProvisionedDevices</key><array>${opts.provisionedDevices.map((d) => `<string>${d}</string>`).join("")}</array>` : ""}
  <key>ExpirationDate</key>
  <date>${opts.expires ?? "2099-01-01T00:00:00Z"}</date>
  <key>Entitlements</key>
  <dict>
    ${opts.getTaskAllow ? "<key>com.apple.security.get-task-allow</key><true/>" : ""}
    <key>com.apple.application-identifier</key>
    <string>${opts.appId ?? "TEAM123456.com.example.*"}</string>
    <key>com.apple.developer.team-identifier</key>
    <string>TEAM123456</string>
    <key>keychain-access-groups</key>
    <array>
      ${(opts.groups ?? ["TEAM123456.*"]).map((g) => `<string>${g}</string>`).join("\n      ")}
    </array>
  </dict>
</dict>
</plist>`;

  test("parses provisioning profile plist, validates appId/expiry/groups, and renders entitlements.plist", () => {
    const parsed = parseProvisioningProfilePlist(samplePlist());
    const resolved = resolveKeychainEntitlements(parsed, APP_ID, ["$(AppIdentifierPrefix)com.example.shared"]);
    expect(resolved).toEqual({
      teamIdentifier: "TEAM123456",
      applicationIdentifier: `TEAM123456.${APP_ID}`,
      keychainAccessGroups: [`TEAM123456.${APP_ID}`, "TEAM123456.com.example.shared"],
    });

    const xml = buildEntitlementsPlist(resolved);
    expect(xml).toContain("<key>com.apple.security.cs.allow-jit</key><true/>");
    expect(xml).toContain(`<key>com.apple.application-identifier</key><string>TEAM123456.${APP_ID}</string>`);
    expect(xml).toContain("<key>com.apple.developer.team-identifier</key><string>TEAM123456</string>");
    expect(xml).toContain("<key>keychain-access-groups</key>");
    expect(xml).toContain("<string>TEAM123456.com.example.shared</string>");

    // Rejects mismatched bundle ID, unauthorized access group, and expired profile.
    expect(() =>
      resolveKeychainEntitlements(parseProvisioningProfilePlist(samplePlist({ appId: "TEAM123456.com.other.app" })), APP_ID),
    ).toThrow(/does not authorize/);
    expect(() =>
      resolveKeychainEntitlements(
        parseProvisioningProfilePlist(samplePlist({ groups: [`TEAM123456.${APP_ID}`] })),
        APP_ID,
        ["com.example.disallowed"],
      ),
    ).toThrow(/not allowed by provisioning profile/);
    expect(() =>
      resolveKeychainEntitlements(parseProvisioningProfilePlist(samplePlist({ expires: "2020-01-01T00:00:00Z" })), APP_ID),
    ).toThrow(/expired/);
    // Rejects Mac Development profiles (get-task-allow / ProvisionedDevices), which fail notarization and expire in 1 year.
    expect(() =>
      resolveKeychainEntitlements(parseProvisioningProfilePlist(samplePlist({ getTaskAllow: true })), APP_ID),
    ).toThrow(/Development|get-task-allow/i);
    expect(() =>
      resolveKeychainEntitlements(parseProvisioningProfilePlist(samplePlist({ provisionedDevices: ["00008112-001"] })), APP_ID),
    ).toThrow(/Development|ProvisionedDevices/i);
  });

  test("formatCodesignError provides actionable non-interactive keychain unlock & partition-list guidance", () => {
    const msg = formatCodesignError("errSecInternalComponent: User interaction is not allowed", "Developer ID Application: Acme");
    expect(msg).toContain("security unlock-keychain");
    expect(msg).toContain("security set-key-partition-list -S apple-tool:,apple:");
    expect(msg).toContain("MAC_SIGN_IDENTITY");
  });

  test.if(process.platform === "darwin")(
    "UpdateStore.program reconstructs a strictly verifiable sealed .app bundle (CodeResources, embedded.provisionprofile, st_nlink === 1)",
    async () => {
      const prevHome = process.env.HOME;
      const tempHome = mkdtempSync(join(tmpdir(), "doomed-upd-profile-"));
      const srcDir = mkdtempSync(join(tmpdir(), "doomed-upd-seal-src-"));
      try {
        process.env.HOME = tempHome;
        // Build and sign a real .app bundle, then extract executable + Info.plist + embedded.provisionprofile + CodeResources.
        const infoXml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>ProfileApp</string>
  <key>CFBundleIdentifier</key><string>dev.doomed.profile.test</string>
  <key>CFBundleName</key><string>ProfileApp</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0.0</string>
  <key>CFBundleVersion</key><string>1.0.0</string>
</dict></plist>`;
        const srcApp = join(srcDir, "ProfileApp.app");
        mkdirSync(join(srcApp, "Contents", "MacOS"), { recursive: true });
        copyFileSync("/bin/echo", join(srcApp, "Contents", "MacOS", "ProfileApp"));
        await Bun.write(join(srcApp, "Contents", "Info.plist"), infoXml);
        const fakeProfile = Buffer.from("FAKE-PROVISION-PROFILE-BYTES");
        await Bun.write(join(srcApp, "Contents", "embedded.provisionprofile"), fakeProfile);
        const signRes =
          await Bun.$`codesign --force --options runtime --identifier dev.doomed.profile.test --timestamp=none --sign - ${srcApp}`
            .nothrow()
            .quiet();
        expect(signRes.exitCode).toBe(0);

        const codeResources = readFileSync(join(srcApp, "Contents", "_CodeSignature", "CodeResources"), "utf8");
        const store = new UpdateStore("dev.doomed.profile.test");
        const execPath = store.executable(42);
        copyFileSync(join(srcApp, "Contents", "MacOS", "ProfileApp"), execPath);

        const program = store.program({
          app: "dev.doomed.profile.test",
          target: `${process.platform}-${process.arch}`,
          version: 42,
          size: 1,
          sha256: "0",
          contract: "c",
          bundle: {
            name: "ProfileApp",
            infoPlist: infoXml,
            codeResources,
            provisioningProfile: fakeProfile.toString("base64"),
          },
        });
        const bundleDir = join(program, "..", "..", "..");
        const embedded = join(program, "..", "..", "embedded.provisionprofile");
        const rebuiltResources = join(program, "..", "..", "_CodeSignature", "CodeResources");
        expect(existsSync(embedded)).toBe(true);
        expect(readFileSync(embedded)).toEqual(fakeProfile);
        expect(existsSync(rebuiltResources)).toBe(true);
        // Must copy rather than hard-link so st_nlink === 1 (amfid rejects multi-inode hard links on sealed bundles).
        expect(statSync(program).nlink).toBe(1);
        // Reconstructed live-update bundle MUST pass strict deep codesign verification!
        const verify = await Bun.$`codesign --verify --strict --deep ${bundleDir}`.nothrow().quiet();
        expect(verify.exitCode).toBe(0);
      } finally {
        process.env.HOME = prevHome;
        rmSync(tempHome, { recursive: true, force: true });
        rmSync(srcDir, { recursive: true, force: true });
      }
    },
  );
});

describe("Native macOS Security.framework & codesign verification", () => {
  test.if(process.platform === "darwin")(
    "inspects self signature, disables legacy Keychain prompts, and probes Data Protection Keychain without any UI prompt",
    () => {
      const sig = inspectMacCodeSignature(APP_ID);
      expect(sig.signed).toBe(true);
      expect(sig.identifier).toBeTruthy();
      expect(sig.matchesAppId).toBe(false);

      // Native Data Protection Keychain probe never triggers any dialog and fails cleanly without entitlements.
      const nativeDriver = createNativeMacKeychainDriver();
      const probeQuery: MacKeychainQuery = {
        store: "data-protection",
        service: "dev.doomed.keychain.unit.probe",
        account: "probe",
      };
      const readRes = nativeDriver.read(probeQuery);
      expect([ERR_SEC_ITEM_NOT_FOUND, ERR_SEC_MISSING_ENTITLEMENT, ERR_SEC_INTERACTION_NOT_ALLOWED]).toContain(readRes.status);
      const writeStatus = nativeDriver.write(probeQuery, JSON.stringify({ token: "never_written" }));
      expect([ERR_SEC_MISSING_ENTITLEMENT, ERR_SEC_INTERACTION_NOT_ALLOWED]).toContain(writeStatus);

      // createDesktopAuthStorage on macOS must NOT mutate global SecKeychainSetUserInteractionAllowed state
      // (deprecated global state can break unrelated TLS/AppKit calls; non-interactive legacy is scoped per-call).
      const before = isLegacyKeychainInteractionAllowed();
      const dir = mkdtempSync(join(tmpdir(), "doomed-kc-desktop-"));
      try {
        const storage = createDesktopAuthStorage(APP_ID, { filePath: join(dir, "auth.json"), isDev: true });
        expect(storage).toBeInstanceOf(MacKeychainAuthStorage);
        expect((storage as MacKeychainAuthStorage).plan.backend).toBe("file");
        expect(isLegacyKeychainInteractionAllowed()).toBe(before);
        storage.save({ token: "t1" });
        expect(storage.load()).toEqual({ token: "t1" });
        storage.save(null);
        expect(storage.load()).toBeNull();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }

      // Explicit disableLegacyKeychainPrompts() helper still works when directly requested.
      expect(disableLegacyKeychainPrompts()).toBe(true);
      expect(isLegacyKeychainInteractionAllowed()).toBe(false);
    },
  );

  test.if(process.platform === "darwin")(
    "signExecutable never attaches restricted Data Protection entitlements to bare Mach-O binaries even when provisioningProfile is configured",
    async () => {
      const dir = mkdtempSync(join(tmpdir(), "doomed-bare-no-dp-"));
      const prevIdentity = process.env.MAC_SIGN_IDENTITY;
      const prevProfile = process.env.MAC_PROVISIONING_PROFILE;
      try {
        delete process.env.MAC_SIGN_IDENTITY;
        delete process.env.MAC_PROVISIONING_PROFILE;
        mkdirSync(join(dir, "dist"), { recursive: true });
        const bin = join(dir, "dist", "BareBin");
        copyFileSync("/bin/echo", bin);

        const project: Project = {
          directory: dir,
          config: {
            id: "dev.doomed.baretest",
            name: "BareBin",
            version: "1.0.0",
            entry: "src/app.tsx",
            window: { width: 400, height: 300 },
            // Even when configured in doomed.config.ts, bare binaries (doomed build / start) must NOT fail or get restricted DP entitlements (which cause amfid SIGKILL).
            macos: { provisioningProfile: "nonexistent-for-bare.provisionprofile" },
          },
        };

        await signExecutable(project, bin);
        const inspected = await inspectBinaryCodeSignature(bin, project.config.id);
        expect(inspected.signed).toBe(true);
        expect(inspected.identifier).toBe("dev.doomed.baretest");
        expect(inspected.applicationIdentifier).toBeNull();
        expect(inspected.keychainAccessGroups).toEqual([]);
        // And the signed bare binary must actually execute without amfid SIGKILL!
        const execRes = await Bun.$`${bin} ok`.nothrow().quiet();
        expect(execRes.exitCode).toBe(0);
        expect(execRes.stdout.toString().trim()).toBe("ok");
      } finally {
        if (prevIdentity !== undefined) process.env.MAC_SIGN_IDENTITY = prevIdentity;
        if (prevProfile !== undefined) process.env.MAC_PROVISIONING_PROFILE = prevProfile;
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  test.if(process.platform === "darwin")(
    "signExecutable stamps --identifier config.id on bare Mach-O binaries and auditMacKeychain reports accurate readiness",
    async () => {
      const dir = mkdtempSync(join(tmpdir(), "doomed-sign-id-"));
      const prevIdentity = process.env.MAC_SIGN_IDENTITY;
      const prevProfile = process.env.MAC_PROVISIONING_PROFILE;
      try {
        delete process.env.MAC_SIGN_IDENTITY;
        delete process.env.MAC_PROVISIONING_PROFILE;
        mkdirSync(join(dir, "dist"), { recursive: true });
        const bin = join(dir, "dist", "Sample");
        copyFileSync("/bin/echo", bin);

        const project: Project = {
          directory: dir,
          config: {
            id: "dev.doomed.signcheck",
            name: "Sample",
            version: "1.0.0",
            entry: "src/app.tsx",
            window: { width: 400, height: 300 },
          },
        };

        await signExecutable(project, bin);
        expect((await Bun.$`codesign --verify --strict ${bin}`.nothrow().quiet()).exitCode).toBe(0);

        const inspected = await inspectBinaryCodeSignature(bin, project.config.id);
        expect(inspected.signed).toBe(true);
        expect(inspected.adHoc).toBe(true);
        expect(inspected.identifier).toBe("dev.doomed.signcheck");
        expect(inspected.matchesAppId).toBe(true);

        const report = await auditMacKeychain(project, {});
        expect(report.appId).toBe("dev.doomed.signcheck");
        expect(report.promptsDisabled).toBe(true);
        expect(report.runtimePlan.backend).toBe("file");
        expect(report.builtArtifact?.identifier).toBe("dev.doomed.signcheck");
      } finally {
        if (prevIdentity !== undefined) process.env.MAC_SIGN_IDENTITY = prevIdentity;
        if (prevProfile !== undefined) process.env.MAC_PROVISIONING_PROFILE = prevProfile;
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});
