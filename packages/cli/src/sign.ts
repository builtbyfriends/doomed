import { existsSync, statSync } from "node:fs";
import { cp, mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { infoPlist } from "./info-plist";
import { fileNameOf, outputPath, type Project } from "./project";

/** The Developer ID certificate to sign with. Without one, apps only open freely on the Mac that built them. */
export const signingIdentity = (): string | undefined => process.env.MAC_SIGN_IDENTITY?.trim() || undefined;

/** Optional path to a macOS `.provisionprofile` (env `MAC_PROVISIONING_PROFILE` or `macos.provisioningProfile`). */
export function provisioningProfilePath(project: Project): string | undefined {
  const raw = process.env.MAC_PROVISIONING_PROFILE?.trim() || project.config.macos?.provisioningProfile?.trim();
  if (!raw) return undefined;
  return resolve(project.directory, raw);
}

export interface ProvisioningProfileEntitlements {
  name: string | null;
  teamIdentifiers: string[];
  applicationIdentifier: string | null;
  teamIdentifier: string | null;
  keychainAccessGroups: string[];
  expirationDate: string | null;
  /** True when the profile enables `com.apple.security.get-task-allow` / `get-task-allow` (Mac Development profile). */
  getTaskAllow: boolean;
  /** Non-empty for Mac Development / Ad-Hoc profiles (Developer ID distribution profiles omit ProvisionedDevices). */
  provisionedDevices: string[];
}

export interface ResolvedKeychainEntitlements {
  teamIdentifier: string;
  applicationIdentifier: string;
  keychainAccessGroups: string[];
}

export interface InspectedBinarySignature {
  path: string;
  signed: boolean;
  adHoc: boolean;
  identifier: string | null;
  teamIdentifier: string | null;
  applicationIdentifier: string | null;
  keychainAccessGroups: string[];
  hasEmbeddedProvisioningProfile: boolean;
  matchesAppId: boolean;
  hasDataProtectionEntitlement: boolean;
}

const xmlEscape = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

const xmlUnescape = (value: string) =>
  value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");

/** Extracts the raw inner XML of a matching balanced `<tag>...</tag>` block starting at `startIndex`. */
function extractTagBlock(xml: string, tag: string, startIndex: number): string | null {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  const first = xml.indexOf(open, startIndex);
  if (first === -1) return null;
  let depth = 1;
  let pos = first + open.length;
  while (pos < xml.length && depth > 0) {
    const nextOpen = xml.indexOf(open, pos);
    const nextClose = xml.indexOf(close, pos);
    if (nextClose === -1) return null;
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth++;
      pos = nextOpen + open.length;
    } else {
      depth--;
      if (depth === 0) return xml.slice(first + open.length, nextClose);
      pos = nextClose + close.length;
    }
  }
  return null;
}

function plistStringForKey(dictXml: string, key: string): string | null {
  const needle = `<key>${key}</key>`;
  const idx = dictXml.indexOf(needle);
  if (idx === -1) return null;
  const rest = dictXml.slice(idx + needle.length);
  const match = /^\s*<(?:string|date)>([\s\S]*?)<\/(?:string|date)>/.exec(rest);
  return match ? xmlUnescape(match[1]!.trim()) : null;
}

function plistStringArrayForKey(dictXml: string, key: string): string[] {
  const needle = `<key>${key}</key>`;
  const idx = dictXml.indexOf(needle);
  if (idx === -1) return [];
  const rest = dictXml.slice(idx + needle.length);
  const startMatch = /^\s*<array>/.exec(rest);
  if (!startMatch) return [];
  const body = extractTagBlock(rest, "array", 0);
  if (!body) return [];
  const values: string[] = [];
  for (const m of body.matchAll(/<string>([\s\S]*?)<\/string>/g)) {
    values.push(xmlUnescape(m[1]!.trim()));
  }
  return values;
}

function plistBoolForKey(dictXml: string, key: string): boolean {
  const needle = `<key>${key}</key>`;
  const idx = dictXml.indexOf(needle);
  if (idx === -1) return false;
  const rest = dictXml.slice(idx + needle.length);
  return /^\s*<true\s*\/>/.test(rest);
}

/** Parses the XML plist decoded from a macOS `.provisionprofile`. */
export function parseProvisioningProfilePlist(xml: string): ProvisioningProfileEntitlements {
  const entKeyIdx = xml.indexOf("<key>Entitlements</key>");
  const entDict = entKeyIdx === -1 ? "" : (extractTagBlock(xml, "dict", entKeyIdx) ?? "");
  const teamIdentifiers = plistStringArrayForKey(xml, "TeamIdentifier");
  const applicationIdentifier = plistStringForKey(entDict, "com.apple.application-identifier");
  const teamIdentifier =
    plistStringForKey(entDict, "com.apple.developer.team-identifier") ??
    teamIdentifiers[0] ??
    (applicationIdentifier?.includes(".") ? applicationIdentifier.slice(0, applicationIdentifier.indexOf(".")) : null);

  return {
    name: plistStringForKey(xml, "Name"),
    teamIdentifiers,
    applicationIdentifier,
    teamIdentifier,
    keychainAccessGroups: plistStringArrayForKey(entDict, "keychain-access-groups"),
    expirationDate: plistStringForKey(xml, "ExpirationDate"),
    getTaskAllow: plistBoolForKey(entDict, "com.apple.security.get-task-allow") || plistBoolForKey(entDict, "get-task-allow"),
    provisionedDevices: plistStringArrayForKey(xml, "ProvisionedDevices"),
  };
}

function matchesApplePattern(pattern: string, value: string): boolean {
  if (pattern === value) return true;
  if (pattern.endsWith("*")) return value.startsWith(pattern.slice(0, -1));
  return false;
}

/**
 * Validates that a provisioning profile authorizes `appId` (and any extra `keychainAccessGroups`)
 * and resolves the concrete entitlements to seal into `entitlements.plist`.
 */
export function resolveKeychainEntitlements(
  profile: ProvisioningProfileEntitlements,
  appId: string,
  extraGroups: string[] = [],
  now = Date.now(),
): ResolvedKeychainEntitlements {
  if (profile.expirationDate) {
    const expires = Date.parse(profile.expirationDate);
    if (Number.isFinite(expires) && expires < now) {
      throw new Error(`Provisioning profile "${profile.name ?? "unknown"}" expired on ${profile.expirationDate}`);
    }
  }
  if (profile.getTaskAllow) {
    throw new Error(
      `Provisioning profile "${profile.name ?? "unknown"}" is a Mac Development profile (enables get-task-allow, expires in 1 year, and fails Apple notarization). Use a Developer ID Application provisioning profile instead.`,
    );
  }
  if (profile.provisionedDevices.length > 0) {
    throw new Error(
      `Provisioning profile "${profile.name ?? "unknown"}" is a device-restricted Development profile (contains ProvisionedDevices). Use a Developer ID Application provisioning profile for distribution.`,
    );
  }
  const teamId = profile.teamIdentifier;
  if (!teamId) {
    throw new Error("Provisioning profile does not contain a TeamIdentifier or com.apple.developer.team-identifier");
  }
  const expectedAppId = `${teamId}.${appId}`;
  if (!profile.applicationIdentifier || !matchesApplePattern(profile.applicationIdentifier, expectedAppId)) {
    throw new Error(
      `Provisioning profile application-identifier "${profile.applicationIdentifier ?? "missing"}" does not authorize "${expectedAppId}"`,
    );
  }

  const allowedPatterns = profile.keychainAccessGroups.length > 0 ? profile.keychainAccessGroups : [`${teamId}.*`];
  const groups: string[] = [expectedAppId];
  for (const raw of extraGroups) {
    const expanded = raw.replaceAll("$(AppIdentifierPrefix)", `${teamId}.`);
    const normalized = expanded.startsWith(`${teamId}.`) ? expanded : `${teamId}.${expanded}`;
    if (!allowedPatterns.some((pattern) => matchesApplePattern(pattern, normalized))) {
      throw new Error(
        `Requested keychain access group "${normalized}" is not allowed by provisioning profile (${allowedPatterns.join(", ")})`,
      );
    }
    if (!groups.includes(normalized)) groups.push(normalized);
  }

  return {
    teamIdentifier: teamId,
    applicationIdentifier: expectedAppId,
    keychainAccessGroups: groups,
  };
}

/** Builds the hardened-runtime entitlements plist (with optional Data Protection Keychain entitlements). */
export function buildEntitlementsPlist(keychain?: ResolvedKeychainEntitlements): string {
  const extra = keychain
    ? `
  <!-- Data Protection Keychain entitlements (prompt-free across rebuilds and live updates). -->
  <key>com.apple.application-identifier</key><string>${xmlEscape(keychain.applicationIdentifier)}</string>
  <key>com.apple.developer.team-identifier</key><string>${xmlEscape(keychain.teamIdentifier)}</string>
  <key>keychain-access-groups</key>
  <array>
${keychain.keychainAccessGroups.map((g) => `    <string>${xmlEscape(g)}</string>`).join("\n")}
  </array>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <!-- Bun's documentation recommends this for compiled programs. Doomed's own code also runs without it. -->
  <key>com.apple.security.cs.allow-jit</key><true/>${extra}
</dict>
</plist>
`;
}

/** Decodes a macOS `.provisionprofile` offline via `security cms -D` (never prompts for a keychain password). */
export async function readProvisioningProfile(
  profilePath: string,
): Promise<{ bytes: Uint8Array; entitlements: ProvisioningProfileEntitlements }> {
  if (!existsSync(profilePath)) {
    throw new Error(`Provisioning profile not found: ${profilePath}`);
  }
  const bytes = await Bun.file(profilePath).bytes();
  const proc = await Bun.$`security cms -D -i ${profilePath}`.nothrow().quiet();
  if (proc.exitCode !== 0) {
    throw new Error(`Could not decode provisioning profile "${profilePath}": ${proc.stderr.toString().trim()}`);
  }
  return { bytes, entitlements: parseProvisioningProfilePlist(proc.stdout.toString()) };
}

/** Formats actionable guidance when `codesign` hits a locked or un-authorized macOS signing keychain. */
export function formatCodesignError(stderr: string, identity: string | undefined): string {
  const clean = stderr.trim() || "codesign failed";
  if (identity && /errSecInternalComponent|User interaction is not allowed|passphrase|keychain|CDSA/i.test(clean)) {
    return [
      `macOS code signing with "${identity}" could not access the signing key in your keychain without prompting:`,
      clean,
      "",
      "To fix this cleanly (no repeated macOS signing prompts):",
      "  1. Unlock your login keychain: security unlock-keychain ~/Library/Keychains/login.keychain-db",
      '  2. Allow codesign non-interactive access: security set-key-partition-list -S apple-tool:,apple: -s -k "<keychain-password>" ~/Library/Keychains/login.keychain-db',
      "  3. Or unset MAC_SIGN_IDENTITY for ad-hoc local builds.",
    ].join("\n");
  }
  return clean;
}

function isMacAppBundle(path: string): boolean {
  try {
    return statSync(path).isDirectory() && existsSync(join(path, "Contents", "Info.plist"));
  } catch {
    return false;
  }
}

/**
 * Signs a macOS `.app` bundle or bare executable with a consistent `--identifier`.
 * Restricted Data Protection Keychain entitlements (`com.apple.application-identifier`, `keychain-access-groups`)
 * are ONLY attached to sealed `.app` bundles containing `Contents/embedded.provisionprofile` — never to bare
 * Mach-O executables (where `amfid` immediately kills binaries carrying restricted entitlements with `SIGKILL`).
 */
export async function signExecutable(project: Project, path: string): Promise<void> {
  if (process.platform !== "darwin") return;
  const identity = signingIdentity();
  const isBundle = isMacAppBundle(path);
  const embeddedProfile = isBundle ? join(path, "Contents", "embedded.provisionprofile") : undefined;
  const profilePath = isBundle
    ? (embeddedProfile && existsSync(embeddedProfile) ? embeddedProfile : provisioningProfilePath(project))
    : undefined;

  let resolvedKeychain: ResolvedKeychainEntitlements | undefined;
  if (profilePath) {
    if (!identity) {
      throw new Error(
        `Provisioning profile "${profilePath}" requires MAC_SIGN_IDENTITY: macOS rejects Data Protection Keychain entitlements on ad-hoc (--sign -) builds`,
      );
    }
    const { entitlements } = await readProvisioningProfile(profilePath);
    resolvedKeychain = resolveKeychainEntitlements(entitlements, project.config.id, project.config.macos?.keychainAccessGroups);
  }

  const entitlementsPath = outputPath(project, "entitlements.plist");
  await Bun.write(entitlementsPath, buildEntitlementsPlist(resolvedKeychain));
  // The hardened runtime is what Apple requires, "-" signs ad-hoc without a certificate, and
  // `--identifier` keeps bare binaries aligned with the `.app` bundle's CFBundleIdentifier.
  const timestamp = identity ? "--timestamp" : "--timestamp=none";
  const result =
    await Bun.$`codesign --force --options runtime --entitlements ${entitlementsPath} --identifier ${project.config.id} ${timestamp} --sign ${identity ?? "-"} ${path}`
      .nothrow()
      .quiet();
  if (result.exitCode !== 0) {
    throw new Error(formatCodesignError(result.stderr.toString(), identity));
  }
}

export interface SignedAppBundle {
  app: string;
  contents: string;
  executable: string;
  infoPlist: string;
  codeResources: string;
  provisioningProfile?: string;
}

/**
 * Assembles and signs a complete, strictly verified macOS `.app` bundle (used by both `doomed dmg` and
 * `doomed publish` so live updates carry sealed `_CodeSignature/CodeResources` and optional `embedded.provisionprofile`).
 */
export async function assembleSignedAppBundle(
  project: Project,
  compiledExecutable: string,
  stagingDir: string,
): Promise<SignedAppBundle> {
  const { config } = project;
  const app = join(stagingDir, `${fileNameOf(config)}.app`);
  const contents = join(app, "Contents");
  const executable = join(contents, "MacOS", fileNameOf(config));
  const plist = infoPlist(config);
  const profilePath = provisioningProfilePath(project);

  if (profilePath && !signingIdentity()) {
    throw new Error(
      "A macOS provisioning profile requires MAC_SIGN_IDENTITY (restricted Data Protection Keychain entitlements cannot be ad-hoc signed)",
    );
  }

  await rm(stagingDir, { recursive: true, force: true });
  await mkdir(join(contents, "MacOS"), { recursive: true });
  await cp(compiledExecutable, executable);
  await Bun.write(join(contents, "Info.plist"), plist);

  let provisioningProfile: string | undefined;
  if (profilePath) {
    const { bytes } = await readProvisioningProfile(profilePath);
    await Bun.write(join(contents, "embedded.provisionprofile"), bytes);
    provisioningProfile = Buffer.from(bytes).toString("base64");
  }

  await signExecutable(project, app);
  const verify = await Bun.$`codesign --verify --strict --deep ${app}`.nothrow().quiet();
  if (verify.exitCode !== 0) {
    throw new Error(`Signed bundle failed codesign --verify --strict --deep:\n${verify.stderr.toString().trim()}`);
  }

  const codeResources = await Bun.file(join(contents, "_CodeSignature", "CodeResources")).text();
  return { app, contents, executable, infoPlist: plist, codeResources, provisioningProfile };
}

/** Inspects a built macOS `.app` bundle or Mach-O binary offline via `codesign` (never touches Keychain). */
export async function inspectBinaryCodeSignature(path: string, expectedAppId?: string): Promise<InspectedBinarySignature> {
  const empty: InspectedBinarySignature = {
    path,
    signed: false,
    adHoc: true,
    identifier: null,
    teamIdentifier: null,
    applicationIdentifier: null,
    keychainAccessGroups: [],
    hasEmbeddedProvisioningProfile: existsSync(resolve(path, "Contents", "embedded.provisionprofile")),
    matchesAppId: false,
    hasDataProtectionEntitlement: false,
  };
  if (process.platform !== "darwin" || !existsSync(path)) return empty;

  const dv = await Bun.$`codesign -dv --verbose=4 ${path}`.nothrow().quiet();
  const text = `${dv.stdout.toString()}\n${dv.stderr.toString()}`;
  const identMatch = /^Identifier=(.+)$/m.exec(text);
  const teamMatch = /^TeamIdentifier=(.+)$/m.exec(text);
  const sigMatch = /^Signature=(.+)$/m.exec(text);
  const flagsMatch = /^CodeDirectory .*flags=0x([0-9a-f]+)/m.exec(text);

  const identifier = identMatch ? identMatch[1]!.trim() : null;
  const rawTeam = teamMatch ? teamMatch[1]!.trim() : null;
  const teamIdentifier = rawTeam && rawTeam !== "not set" ? rawTeam : null;
  const flags = flagsMatch ? Number.parseInt(flagsMatch[1]!, 16) : 0;
  const signed = dv.exitCode === 0 && identifier !== null;
  const adHoc = !signed || sigMatch?.[1]?.trim() === "adhoc" || (flags & 0x2) !== 0 || teamIdentifier === null;

  const ent = await Bun.$`codesign -d --entitlements - --xml ${path}`.nothrow().quiet();
  const entXml = ent.stdout.toString();
  const applicationIdentifier = plistStringForKey(entXml, "com.apple.application-identifier");
  const keychainAccessGroups = plistStringArrayForKey(entXml, "keychain-access-groups");

  return {
    path,
    signed,
    adHoc,
    identifier,
    teamIdentifier,
    applicationIdentifier,
    keychainAccessGroups,
    hasEmbeddedProvisioningProfile: empty.hasEmbeddedProvisioningProfile,
    matchesAppId: expectedAppId ? identifier === expectedAppId : signed,
    hasDataProtectionEntitlement: Boolean(teamIdentifier && (keychainAccessGroups.length > 0 || applicationIdentifier)),
  };
}
