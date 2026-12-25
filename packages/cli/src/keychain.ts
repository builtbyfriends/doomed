// `doomed keychain [--json]`: inspects macOS signing, provisioning profile, built artifacts,
// and the exact prompt-free credential storage backend that will be used at runtime.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { dataDirectory } from "@doomed/protocol/data-directory";
import {
  normalizeMacKeychainConfig,
  resolveMacKeychainPlan,
  type MacCodeSignatureInfo,
  type MacKeychainPlan,
} from "@doomed/sync/keychain-macos";
import { fileNameOf, outputPath, type Project } from "./project";
import {
  inspectBinaryCodeSignature,
  provisioningProfilePath,
  readProvisioningProfile,
  resolveKeychainEntitlements,
  signingIdentity,
  type InspectedBinarySignature,
  type ResolvedKeychainEntitlements,
} from "./sign";

export interface KeychainAuditReport {
  platform: NodeJS.Platform;
  appId: string;
  configuredMode: string;
  envModeOverride: string | null;
  promptsDisabled: true;
  devBackend: "file";
  signingIdentityConfigured: boolean;
  provisioningProfile: {
    path: string | null;
    valid: boolean;
    error: string | null;
    resolvedEntitlements: ResolvedKeychainEntitlements | null;
  };
  builtArtifact: InspectedBinarySignature | null;
  runtimePlan: MacKeychainPlan;
  authFilePath: string;
  recommendations: string[];
}

function toMacSignature(sig: InspectedBinarySignature): MacCodeSignatureInfo {
  return {
    signed: sig.signed,
    adHoc: sig.adHoc,
    identifier: sig.identifier,
    teamIdentifier: sig.teamIdentifier,
    applicationIdentifier: sig.applicationIdentifier,
    keychainAccessGroups: sig.keychainAccessGroups,
    hasDataProtectionEntitlement: sig.hasDataProtectionEntitlement,
    matchesAppId: sig.matchesAppId,
    hasStableIdentity: sig.signed && !sig.adHoc && Boolean(sig.teamIdentifier) && sig.matchesAppId,
  };
}

/** Builds a complete macOS Keychain & code-signing readiness report for a Doomed project. */
export async function auditMacKeychain(project: Project, env: Record<string, string | undefined> = process.env): Promise<KeychainAuditReport> {
  const { config } = project;
  const normalized = normalizeMacKeychainConfig(config.macos?.keychain, env);
  const identity = signingIdentity();
  const profilePath = provisioningProfilePath(project) ?? null;

  let profileValid = false;
  let profileError: string | null = null;
  let resolvedEntitlements: ResolvedKeychainEntitlements | null = null;

  if (profilePath) {
    if (process.platform !== "darwin") {
      profileError = "Provisioning profiles can only be decoded on macOS";
    } else {
      try {
        const { entitlements } = await readProvisioningProfile(profilePath);
        resolvedEntitlements = resolveKeychainEntitlements(entitlements, config.id, config.macos?.keychainAccessGroups);
        profileValid = true;
      } catch (error) {
        profileError = error instanceof Error ? error.message : String(error);
      }
    }
  }

  // Inspect built executable or `.app` if present in dist/.
  const candidates = [
    outputPath(project, `${fileNameOf(config)}.app`),
    outputPath(project, fileNameOf(config)),
    outputPath(project, "compiled"),
  ];
  const existing = candidates.find((p) => existsSync(p));
  const builtArtifact = existing && process.platform === "darwin" ? await inspectBinaryCodeSignature(existing, config.id) : null;

  // Compute expected runtime plan from the inspected binary (or projected build settings if not built yet).
  const projectedSignature: MacCodeSignatureInfo = builtArtifact
    ? toMacSignature(builtArtifact)
    : {
        signed: true,
        adHoc: !identity,
        identifier: config.id,
        teamIdentifier: resolvedEntitlements?.teamIdentifier ?? (identity ? "DEVELOPER_ID" : null),
        applicationIdentifier: resolvedEntitlements?.applicationIdentifier ?? null,
        keychainAccessGroups: resolvedEntitlements?.keychainAccessGroups ?? [],
        hasDataProtectionEntitlement: Boolean(identity && resolvedEntitlements),
        matchesAppId: true,
        hasStableIdentity: Boolean(identity),
      };

  const runtimePlan = resolveMacKeychainPlan({
    appId: config.id,
    config: config.macos?.keychain,
    signature: projectedSignature,
    env,
  });

  const recommendations: string[] = [];
  if (profileError) {
    recommendations.push(`Fix provisioning profile: ${profileError}`);
  }
  if (profilePath && !identity) {
    recommendations.push("Set MAC_SIGN_IDENTITY when using a provisioning profile (macOS rejects restricted entitlements on ad-hoc builds).");
  }
  if (builtArtifact && !builtArtifact.matchesAppId) {
    recommendations.push(
      `Rebuild ${builtArtifact.path}: its code-signing identifier "${builtArtifact.identifier ?? "none"}" does not match config.id "${config.id}".`,
    );
  }
  if (runtimePlan.backend === "file" && normalized.mode !== "file") {
    if (!identity) {
      recommendations.push(
        "Current builds are ad-hoc signed (--sign -): Doomed safely uses 0600 file storage instead of legacy login Keychain so rebuilds and live updates never pop up password prompts.",
      );
      recommendations.push(
        "For OS-encrypted Data Protection Keychain (still zero password prompts), sign with MAC_SIGN_IDENTITY and provide MAC_PROVISIONING_PROFILE (or macos.provisioningProfile).",
      );
    } else if (!profilePath) {
      recommendations.push(
        "Signed with Developer ID without a provisioning profile: Doomed defaults to 0600 file storage to guarantee zero legacy login Keychain prompts. Add MAC_PROVISIONING_PROFILE (or macos.provisioningProfile) to enable prompt-free Data Protection Keychain.",
      );
    }
  }

  return {
    platform: process.platform,
    appId: config.id,
    configuredMode: normalized.mode,
    envModeOverride: env.DOOMED_KEYCHAIN_MODE?.trim() || null,
    promptsDisabled: true,
    devBackend: "file",
    signingIdentityConfigured: Boolean(identity),
    provisioningProfile: {
      path: profilePath,
      valid: profileValid,
      error: profileError,
      resolvedEntitlements,
    },
    builtArtifact,
    runtimePlan,
    authFilePath: join(dataDirectory(config.id), "auth.json"),
    recommendations,
  };
}

/** CLI handler for `doomed keychain [--json]`. */
export async function keychainCommand(project: Project, options: { json?: boolean } = {}): Promise<void> {
  const report = await auditMacKeychain(project);
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log(`macOS Keychain status for ${report.appId}`);
  console.log(`  Mode:             ${report.configuredMode}${report.envModeOverride ? ` (via DOOMED_KEYCHAIN_MODE=${report.envModeOverride})` : ""}`);
  console.log(`  Runtime backend:  ${report.runtimePlan.backend} (password prompts disabled)`);
  console.log(`  Reason:           ${report.runtimePlan.reason}`);
  console.log(`  Dev mode backend: ${report.devBackend} (doomed dev never touches macOS Keychain)`);
  console.log(`  Signing identity: ${report.signingIdentityConfigured ? "configured (MAC_SIGN_IDENTITY)" : "ad-hoc (--sign -)"}`);
  console.log(
    `  Provisioning:     ${
      report.provisioningProfile.path
        ? report.provisioningProfile.valid
          ? `valid (${report.provisioningProfile.resolvedEntitlements!.applicationIdentifier})`
          : `invalid (${report.provisioningProfile.error})`
        : "none"
    }`,
  );
  if (report.builtArtifact) {
    const b = report.builtArtifact;
    console.log(
      `  Built artifact:   ${b.path} (${b.adHoc ? "ad-hoc" : `signed team=${b.teamIdentifier}`}, id=${b.identifier ?? "none"}, dp=${b.hasDataProtectionEntitlement ? "yes" : "no"})`,
    );
  }
  console.log(`  0600 auth file:   ${report.authFilePath}`);
  if (report.recommendations.length > 0) {
    console.log("");
    for (const tip of report.recommendations) console.log(`  - ${tip}`);
  }
}
