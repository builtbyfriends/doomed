// Explicit, prompt-free macOS Keychain integration via native `Security.framework`, `CoreFoundation`,
// and `LocalAuthentication` (`bun:ffi`, zero subprocesses).
//
// Why this exists:
// On macOS, writing credentials to the legacy file-based `login.keychain-db` from ad-hoc signed
// (`codesign --sign -`), unsigned, dev (`bun`), or identifier-mismatched binaries attaches a per-CDHash
// ACL that invalidates on every rebuild or live update — triggering the blocking macOS Keychain
// password prompt ("<App> wants to use your confidential information...") over and over.
//
// How Doomed prevents Keychain password prompts completely:
// 1. Inspects the running binary's own code signature (`SecCodeCopySelf` + `SecCodeCopySigningInformation`).
// 2. Uses Apple's modern entitlement-based Data Protection Keychain (`kSecUseDataProtectionKeychain: true`,
//    `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`) whenever signed with a real Team ID, matching
//    code-signing identifier (`config.id`), and Data Protection entitlements (`keychain-access-groups` /
//    `com.apple.application-identifier`). Data Protection Keychain never uses legacy ACLs and survives
//    rebuilds and live updates with zero password prompts.
// 3. Explicitly bypasses legacy `login.keychain-db` in `"auto"` mode (default) for `doomed dev` (`bun`),
//    ad-hoc builds (`--sign -`), unsigned builds, hidden tests (`DOOMED_HIDDEN=1`), and un-provisioned
//    binaries — storing credentials in a `0600` file inside Application Support instead.
// 4. Enforces non-interactive security flags on EVERY Keychain call (`LAContext.interactionNotAllowed = true`
//    via `kSecUseAuthenticationContext`, `kSecUseAuthenticationUIFail`, and `SecKeychainSetUserInteractionAllowed(false)`)
//    so even locked keychains, missing entitlements (`-34018`), or opt-in legacy ACL mismatches (`-25308`)
//    fail cleanly to `0600` file fallback without EVER popping up a password dialog.
import { CString, dlopen, ptr, read, toArrayBuffer, type Pointer } from "bun:ffi";
import { getClass, message, selector, type ObjectPointer } from "../window/objc";
import type { AuthCredentials } from "./protocol";
import type { AuthStorage } from "./storage";

// ---- macOS Security.framework OSStatus codes ----

export const ERR_SEC_SUCCESS = 0;
export const ERR_SEC_PARAM = -50;
export const ERR_SEC_USER_CANCELED = -128;
export const ERR_SEC_NOT_AVAILABLE = -25291;
export const ERR_SEC_AUTH_FAILED = -25293;
export const ERR_SEC_DUPLICATE_ITEM = -25299;
export const ERR_SEC_ITEM_NOT_FOUND = -25300;
export const ERR_SEC_INTERACTION_NOT_ALLOWED = -25308;
export const ERR_SEC_MISSING_ENTITLEMENT = -34018;

const K_SEC_CODE_SIGNATURE_ADHOC = 0x0002n;
const K_SEC_CS_SIGNING_INFORMATION = 1 << 1;
const K_CF_STRING_ENCODING_UTF8 = 0x08000100;
const K_CF_NUMBER_SINT64_TYPE = 4;
const RTLD_LAZY_LOCAL = 1 | 4;

/** Maps macOS Security.framework `OSStatus` codes into concise diagnostics. */
export function describeSecurityStatus(status: number): string {
  switch (status) {
    case ERR_SEC_SUCCESS:
      return "ok";
    case ERR_SEC_PARAM:
      return "errSecParam (-50): invalid keychain query parameter";
    case ERR_SEC_USER_CANCELED:
      return "errSecUserCanceled (-128): user canceled authentication";
    case ERR_SEC_NOT_AVAILABLE:
      return "errSecNotAvailable (-25291): keychain unavailable";
    case ERR_SEC_AUTH_FAILED:
      return "errSecAuthFailed (-25293): keychain locked or authorization rejected";
    case ERR_SEC_DUPLICATE_ITEM:
      return "errSecDuplicateItem (-25299): item already exists";
    case ERR_SEC_ITEM_NOT_FOUND:
      return "errSecItemNotFound (-25300): item not found";
    case ERR_SEC_INTERACTION_NOT_ALLOWED:
      return "errSecInteractionNotAllowed (-25308): blocked interactive keychain password prompt";
    case ERR_SEC_MISSING_ENTITLEMENT:
      return "errSecMissingEntitlement (-34018): missing Data Protection Keychain entitlement or embedded.provisionprofile";
    default:
      return `OSStatus ${status}`;
  }
}

// ---- Public types ----

export type MacKeychainMode = "auto" | "data-protection" | "legacy" | "file";

export interface MacKeychainConfig {
  /**
   * Controls how Doomed persists credentials on macOS (always prompt-free):
   * - `"auto"` (default): Uses Data Protection Keychain when properly provisioned; otherwise uses
   *   `0600` file storage and never touches legacy `login.keychain-db`.
   * - `"data-protection"`: Strictly prefers Data Protection Keychain only, falling back to `0600` file storage.
   * - `"legacy"`: Opt-in non-interactive legacy `login.keychain-db` for Developer ID apps matching `appId`
   *   without a provisioning profile (still refuses dev/ad-hoc/mismatched binaries and blocks UI prompts).
   * - `"file"`: Always uses `0600` file storage and never touches macOS Keychain.
   */
  mode?: MacKeychainMode;
  /** Optional explicit `kSecAttrAccessGroup` (defaults to the binary's first matching `keychain-access-groups` entitlement). */
  accessGroup?: string;
  /** Optional Keychain `kSecAttrService` name (defaults to `appId`). */
  service?: string;
  /** Optional Keychain `kSecAttrAccount` name (defaults to `"sync-auth"`). */
  account?: string;
}

export interface MacCodeSignatureInfo {
  signed: boolean;
  adHoc: boolean;
  identifier: string | null;
  teamIdentifier: string | null;
  applicationIdentifier: string | null;
  keychainAccessGroups: string[];
  /** True when the binary carries a Team ID plus `keychain-access-groups` or `com.apple.application-identifier`. */
  hasDataProtectionEntitlement: boolean;
  /** True when `identifier` matches the expected app bundle ID (or is non-empty when no expected ID was supplied). */
  matchesAppId: boolean;
  /** True when signed with a real Apple certificate (non-ad-hoc, has Team ID) whose identifier matches `appId`. */
  hasStableIdentity: boolean;
}

export type MacKeychainBackend = "data-protection" | "legacy" | "file";

export interface MacKeychainPlan {
  requestedMode: MacKeychainMode;
  backend: MacKeychainBackend;
  service: string;
  account: string;
  accessGroup?: string;
  promptsDisabled: true;
  reason: string;
  signature: MacCodeSignatureInfo;
}

export interface MacKeychainDiagnostic {
  plan: MacKeychainPlan;
  activeBackend: MacKeychainBackend;
  fallbackStatus: number | null;
  fallbackReason: string | null;
  migratedFromFile: boolean;
}

export interface MacKeychainQuery {
  store: "data-protection" | "legacy";
  service: string;
  account: string;
  accessGroup?: string;
  label?: string;
}

export interface MacKeychainReadResult {
  status: number;
  value: string | null;
}

/** Low-level macOS Keychain driver interface (implemented natively via `Security.framework`, mockable in tests). */
export interface MacKeychainDriver {
  read(query: MacKeychainQuery): MacKeychainReadResult;
  write(query: MacKeychainQuery, value: string): number;
  remove(query: MacKeychainQuery): number;
  disableLegacyPrompts(): boolean;
}

export interface ResolveMacKeychainPlanOptions {
  appId: string;
  config?: MacKeychainMode | MacKeychainConfig;
  signature?: MacCodeSignatureInfo;
  isDev?: boolean;
  env?: Record<string, string | undefined>;
}

const VALID_MODES = new Set<MacKeychainMode>(["auto", "data-protection", "legacy", "file"]);

/** Normalizes string or object Keychain config + optional `DOOMED_KEYCHAIN_MODE` env override. */
export function normalizeMacKeychainConfig(
  input?: MacKeychainMode | MacKeychainConfig,
  env: Record<string, string | undefined> = process.env,
): Required<Pick<MacKeychainConfig, "mode">> & Omit<MacKeychainConfig, "mode"> {
  const base: MacKeychainConfig = typeof input === "string" ? { mode: input } : { ...(input ?? {}) };
  const envMode = env.DOOMED_KEYCHAIN_MODE?.trim().toLowerCase() as MacKeychainMode | undefined;
  const mode: MacKeychainMode = envMode && VALID_MODES.has(envMode) ? envMode : base.mode && VALID_MODES.has(base.mode) ? base.mode : "auto";
  return { ...base, mode };
}

/** Picks the best concrete `keychain-access-groups` entry for `appId`, if present. */
export function selectAccessGroup(sig: MacCodeSignatureInfo, appId: string, configured?: string): string | undefined {
  if (configured) return configured;
  if (sig.teamIdentifier) {
    const exact = `${sig.teamIdentifier}.${appId}`;
    if (sig.keychainAccessGroups.includes(exact)) return exact;
    if (sig.applicationIdentifier === exact) return exact;
  }
  return sig.keychainAccessGroups[0] ?? sig.applicationIdentifier ?? undefined;
}

/**
 * Pure, deterministic planner that decides which macOS credential backend to use WITHOUT ever
 * permitting a macOS Keychain password prompt.
 */
export function resolveMacKeychainPlan(options: ResolveMacKeychainPlanOptions): MacKeychainPlan {
  const env = options.env ?? process.env;
  const cfg = normalizeMacKeychainConfig(options.config, env);
  const service = cfg.service ?? options.appId;
  const account = cfg.account ?? "sync-auth";
  const sig = options.signature ?? inspectMacCodeSignature(options.appId);
  const accessGroup = selectAccessGroup(sig, options.appId, cfg.accessGroup);

  const filePlan = (reason: string): MacKeychainPlan => ({
    requestedMode: cfg.mode,
    backend: "file",
    service,
    account,
    promptsDisabled: true,
    reason,
    signature: sig,
  });

  if (cfg.mode === "file") {
    return filePlan("explicitly configured to use 0600 file storage");
  }
  if (env.DOOMED_HIDDEN === "1") {
    return filePlan("headless test run (DOOMED_HIDDEN=1) — skipped macOS Keychain");
  }
  if (options.isDev) {
    return filePlan("development mode (doomed dev) — skipped macOS Keychain to avoid dev/prod prompts");
  }
  if (!sig.signed) {
    return filePlan("unsigned binary — skipped macOS Keychain to avoid password prompts");
  }
  if (sig.adHoc || !sig.teamIdentifier) {
    return filePlan("ad-hoc code signature (--sign -) — skipped macOS Keychain because CDHash changes on every build/update");
  }
  if (!sig.matchesAppId) {
    return filePlan(
      `code-signing identifier "${sig.identifier ?? "unknown"}" does not match app id "${options.appId}" — skipped macOS Keychain to prevent ACL collision`,
    );
  }

  if (sig.hasDataProtectionEntitlement) {
    return {
      requestedMode: cfg.mode,
      backend: "data-protection",
      service,
      account,
      accessGroup,
      promptsDisabled: true,
      reason: "signed with Team ID, matching bundle identifier, and Data Protection Keychain entitlements (prompt-free)",
      signature: sig,
    };
  }

  if (cfg.mode === "legacy") {
    return {
      requestedMode: cfg.mode,
      backend: "legacy",
      service,
      account,
      promptsDisabled: true,
      reason: "explicit opt-in legacy login Keychain with non-interactive guard (signed with stable Developer ID matching app id)",
      signature: sig,
    };
  }

  return filePlan(
    "missing Data Protection Keychain entitlement (no embedded.provisionprofile) — using 0600 file storage instead of legacy login Keychain to guarantee zero password prompts",
  );
}

// ---- Native Security.framework + CoreFoundation + LocalAuthentication FFI bridge ----

type CfRef = Pointer | bigint;

interface NativeHandles {
  cf: {
    CFRelease: (ref: CfRef) => void;
    CFGetTypeID: (ref: CfRef) => bigint;
    CFStringGetTypeID: () => bigint;
    CFArrayGetTypeID: () => bigint;
    CFDictionaryGetTypeID: () => bigint;
    CFNumberGetTypeID: () => bigint;
    CFStringCreateWithCString: (alloc: null, cstr: Buffer, encoding: number) => CfRef | null;
    CFStringGetLength: (str: CfRef) => bigint;
    CFStringGetMaximumSizeForEncoding: (len: bigint, encoding: number) => bigint;
    CFStringGetCString: (str: CfRef, buf: Buffer, bufSize: bigint, encoding: number) => boolean;
    CFNumberGetValue: (num: CfRef, type: number, out: Pointer) => boolean;
    CFArrayGetCount: (arr: CfRef) => bigint;
    CFArrayGetValueAtIndex: (arr: CfRef, idx: bigint) => CfRef | null;
    CFDictionaryCreateMutable: (alloc: null, capacity: number, keyCb: CfRef, valCb: CfRef) => CfRef | null;
    CFDictionarySetValue: (dict: CfRef, key: CfRef, val: CfRef) => void;
    CFDictionaryGetValue: (dict: CfRef, key: CfRef) => CfRef | null;
    CFDataCreate: (alloc: null, bytes: Pointer | null, length: number) => CfRef | null;
    CFDataGetLength: (data: CfRef) => bigint;
    CFDataGetBytePtr: (data: CfRef) => Pointer | null;
  };
  sec: {
    SecCodeCopySelf: (flags: number, out: Pointer) => number;
    SecCodeCopySigningInformation: (code: CfRef, flags: number, out: Pointer) => number;
    SecItemCopyMatching: (query: CfRef, result: Pointer) => number;
    SecItemAdd: (attrs: CfRef, result: Pointer | null) => number;
    SecItemUpdate: (query: CfRef, attrsToUpdate: CfRef) => number;
    SecItemDelete: (query: CfRef) => number;
    SecKeychainGetUserInteractionAllowed: (out: Pointer) => number;
    SecKeychainSetUserInteractionAllowed: (allowed: boolean) => number;
  };
  syms: {
    kCFTypeDictionaryKeyCallBacks: CfRef;
    kCFTypeDictionaryValueCallBacks: CfRef;
    kCFBooleanTrue: bigint;
    kSecClass: bigint;
    kSecClassGenericPassword: bigint;
    kSecAttrService: bigint;
    kSecAttrAccount: bigint;
    kSecAttrLabel: bigint;
    kSecAttrAccessible: bigint;
    kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly: bigint;
    kSecAttrAccessGroup: bigint;
    kSecValueData: bigint;
    kSecReturnData: bigint;
    kSecMatchLimit: bigint;
    kSecMatchLimitOne: bigint;
    kSecUseDataProtectionKeychain: bigint;
    kSecUseAuthenticationUI: bigint;
    kSecUseAuthenticationUIFail: bigint;
    kSecUseAuthenticationContext: bigint;
    kSecCodeInfoIdentifier: bigint;
    kSecCodeInfoTeamIdentifier: bigint;
    kSecCodeInfoFlags: bigint;
    kSecCodeInfoEntitlementsDict: bigint;
  };
  createNonInteractiveLAContext: () => ObjectPointer | null;
  releaseObjc: (obj: ObjectPointer) => void;
}

let cachedHandles: NativeHandles | null | undefined;

function loadNativeHandles(): NativeHandles | null {
  if (process.platform !== "darwin") return null;
  if (cachedHandles !== undefined) return cachedHandles;
  try {
    const sys = dlopen("/usr/lib/libSystem.B.dylib", {
      dlopen: { args: ["ptr", "i32"], returns: "ptr" },
      dlsym: { args: ["ptr", "ptr"], returns: "ptr" },
    });
    const cfHandle = sys.symbols.dlopen(
      Buffer.from("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation\0"),
      RTLD_LAZY_LOCAL,
    );
    const secHandle = sys.symbols.dlopen(
      Buffer.from("/System/Library/Frameworks/Security.framework/Security\0"),
      RTLD_LAZY_LOCAL,
    );
    sys.symbols.dlopen(
      Buffer.from("/System/Library/Frameworks/LocalAuthentication.framework/LocalAuthentication\0"),
      RTLD_LAZY_LOCAL,
    );
    if (!cfHandle || !secHandle) {
      cachedHandles = null;
      return null;
    }

    const symAddr = (handle: CfRef, name: string): CfRef => {
      const addr = sys.symbols.dlsym(handle, Buffer.from(`${name}\0`));
      if (!addr) throw new Error(`Missing macOS symbol: ${name}`);
      return addr;
    };
    const symPtr = (handle: CfRef, name: string): bigint => read.u64(symAddr(handle, name) as Pointer, 0);

    const cfLib = dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", {
      CFRelease: { args: ["ptr"], returns: "void" },
      CFGetTypeID: { args: ["ptr"], returns: "u64" },
      CFStringGetTypeID: { args: [], returns: "u64" },
      CFArrayGetTypeID: { args: [], returns: "u64" },
      CFDictionaryGetTypeID: { args: [], returns: "u64" },
      CFNumberGetTypeID: { args: [], returns: "u64" },
      CFStringCreateWithCString: { args: ["ptr", "ptr", "u32"], returns: "ptr" },
      CFStringGetLength: { args: ["ptr"], returns: "i64" },
      CFStringGetMaximumSizeForEncoding: { args: ["i64", "u32"], returns: "i64" },
      CFStringGetCString: { args: ["ptr", "ptr", "i64", "u32"], returns: "bool" },
      CFNumberGetValue: { args: ["ptr", "i32", "ptr"], returns: "bool" },
      CFArrayGetCount: { args: ["ptr"], returns: "i64" },
      CFArrayGetValueAtIndex: { args: ["ptr", "i64"], returns: "ptr" },
      CFDictionaryCreateMutable: { args: ["ptr", "i64", "ptr", "ptr"], returns: "ptr" },
      CFDictionarySetValue: { args: ["ptr", "ptr", "ptr"], returns: "void" },
      CFDictionaryGetValue: { args: ["ptr", "ptr"], returns: "ptr" },
      CFDataCreate: { args: ["ptr", "ptr", "i64"], returns: "ptr" },
      CFDataGetLength: { args: ["ptr"], returns: "i64" },
      CFDataGetBytePtr: { args: ["ptr"], returns: "ptr" },
    });

    const secLib = dlopen("/System/Library/Frameworks/Security.framework/Security", {
      SecCodeCopySelf: { args: ["u32", "ptr"], returns: "i32" },
      SecCodeCopySigningInformation: { args: ["ptr", "u32", "ptr"], returns: "i32" },
      SecItemCopyMatching: { args: ["ptr", "ptr"], returns: "i32" },
      SecItemAdd: { args: ["ptr", "ptr"], returns: "i32" },
      SecItemUpdate: { args: ["ptr", "ptr"], returns: "i32" },
      SecItemDelete: { args: ["ptr"], returns: "i32" },
      SecKeychainGetUserInteractionAllowed: { args: ["ptr"], returns: "i32" },
      SecKeychainSetUserInteractionAllowed: { args: ["bool"], returns: "i32" },
    });

    const objcGet = message({ args: ["ptr", "ptr"], returns: "ptr" });
    const objcSetBool = message({ args: ["ptr", "ptr", "bool"], returns: "void" });
    const objcVoid = message({ args: ["ptr", "ptr"], returns: "void" });
    const selAlloc = selector("alloc");
    const selInit = selector("init");
    const selSetInteractionNotAllowed = selector("setInteractionNotAllowed:");
    const selRelease = selector("release");

    cachedHandles = {
      cf: cfLib.symbols as unknown as NativeHandles["cf"],
      sec: secLib.symbols as unknown as NativeHandles["sec"],
      syms: {
        kCFTypeDictionaryKeyCallBacks: symAddr(cfHandle, "kCFTypeDictionaryKeyCallBacks"),
        kCFTypeDictionaryValueCallBacks: symAddr(cfHandle, "kCFTypeDictionaryValueCallBacks"),
        kCFBooleanTrue: symPtr(cfHandle, "kCFBooleanTrue"),
        kSecClass: symPtr(secHandle, "kSecClass"),
        kSecClassGenericPassword: symPtr(secHandle, "kSecClassGenericPassword"),
        kSecAttrService: symPtr(secHandle, "kSecAttrService"),
        kSecAttrAccount: symPtr(secHandle, "kSecAttrAccount"),
        kSecAttrLabel: symPtr(secHandle, "kSecAttrLabel"),
        kSecAttrAccessible: symPtr(secHandle, "kSecAttrAccessible"),
        kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly: symPtr(secHandle, "kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly"),
        kSecAttrAccessGroup: symPtr(secHandle, "kSecAttrAccessGroup"),
        kSecValueData: symPtr(secHandle, "kSecValueData"),
        kSecReturnData: symPtr(secHandle, "kSecReturnData"),
        kSecMatchLimit: symPtr(secHandle, "kSecMatchLimit"),
        kSecMatchLimitOne: symPtr(secHandle, "kSecMatchLimitOne"),
        kSecUseDataProtectionKeychain: symPtr(secHandle, "kSecUseDataProtectionKeychain"),
        kSecUseAuthenticationUI: symPtr(secHandle, "kSecUseAuthenticationUI"),
        kSecUseAuthenticationUIFail: symPtr(secHandle, "kSecUseAuthenticationUIFail"),
        kSecUseAuthenticationContext: symPtr(secHandle, "kSecUseAuthenticationContext"),
        kSecCodeInfoIdentifier: symPtr(secHandle, "kSecCodeInfoIdentifier"),
        kSecCodeInfoTeamIdentifier: symPtr(secHandle, "kSecCodeInfoTeamIdentifier"),
        kSecCodeInfoFlags: symPtr(secHandle, "kSecCodeInfoFlags"),
        kSecCodeInfoEntitlementsDict: symPtr(secHandle, "kSecCodeInfoEntitlementsDict"),
      },
      createNonInteractiveLAContext() {
        try {
          const laClass = getClass("LAContext");
          const allocated = objcGet(laClass, selAlloc);
          if (!allocated) return null;
          const instance = objcGet(allocated, selInit);
          if (!instance) return null;
          objcSetBool(instance, selSetInteractionNotAllowed, true);
          return instance;
        } catch {
          return null;
        }
      },
      releaseObjc(obj: ObjectPointer) {
        objcVoid(obj, selRelease);
      },
    };
    return cachedHandles;
  } catch {
    cachedHandles = null;
    return null;
  }
}

function readCfString(h: NativeHandles, ref: CfRef | null): string | null {
  if (!ref) return null;
  if (h.cf.CFGetTypeID(ref) !== h.cf.CFStringGetTypeID()) return null;
  const len = h.cf.CFStringGetLength(ref);
  const maxBytes = Number(h.cf.CFStringGetMaximumSizeForEncoding(len, K_CF_STRING_ENCODING_UTF8)) + 1;
  const buf = Buffer.alloc(Math.max(16, maxBytes));
  const ok = h.cf.CFStringGetCString(ref, buf, BigInt(buf.length), K_CF_STRING_ENCODING_UTF8);
  return ok ? new CString(ptr(buf)).toString() : null;
}

function readCfStringArray(h: NativeHandles, ref: CfRef | null): string[] {
  if (!ref) return [];
  if (h.cf.CFGetTypeID(ref) !== h.cf.CFArrayGetTypeID()) return [];
  const count = Number(h.cf.CFArrayGetCount(ref));
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const val = readCfString(h, h.cf.CFArrayGetValueAtIndex(ref, BigInt(i)));
    if (val) out.push(val);
  }
  return out;
}

function readCfNumberInt64(h: NativeHandles, ref: CfRef | null): bigint | null {
  if (!ref) return null;
  if (h.cf.CFGetTypeID(ref) !== h.cf.CFNumberGetTypeID()) return null;
  const out = new BigInt64Array(1);
  const ok = h.cf.CFNumberGetValue(ref, K_CF_NUMBER_SINT64_TYPE, ptr(out));
  return ok ? out[0]! : null;
}

function cfString(h: NativeHandles, value: string): CfRef {
  const ref = h.cf.CFStringCreateWithCString(null, Buffer.from(`${value}\0`), K_CF_STRING_ENCODING_UTF8);
  if (!ref) throw new Error("CFStringCreateWithCString failed");
  return ref;
}

/**
 * Inspects the running macOS process's own code signature (`SecCodeCopySelf` + `SecCodeCopySigningInformation`)
 * without spawning any subprocess or touching any Keychain.
 */
export function inspectMacCodeSignature(expectedAppId?: string): MacCodeSignatureInfo {
  const empty: MacCodeSignatureInfo = {
    signed: false,
    adHoc: true,
    identifier: null,
    teamIdentifier: null,
    applicationIdentifier: null,
    keychainAccessGroups: [],
    hasDataProtectionEntitlement: false,
    matchesAppId: false,
    hasStableIdentity: false,
  };
  const h = loadNativeHandles();
  if (!h) return empty;

  const codeOut = new BigUint64Array(1);
  if (h.sec.SecCodeCopySelf(0, ptr(codeOut)) !== ERR_SEC_SUCCESS || !codeOut[0]) return empty;
  const codeRef = codeOut[0]!;

  const infoOut = new BigUint64Array(1);
  let infoRef: bigint = 0n;
  try {
    if (h.sec.SecCodeCopySigningInformation(codeRef, K_SEC_CS_SIGNING_INFORMATION, ptr(infoOut)) !== ERR_SEC_SUCCESS || !infoOut[0]) {
      return empty;
    }
    infoRef = infoOut[0]!;

    const identifier = readCfString(h, h.cf.CFDictionaryGetValue(infoRef, h.syms.kSecCodeInfoIdentifier));
    const teamIdentifier = readCfString(h, h.cf.CFDictionaryGetValue(infoRef, h.syms.kSecCodeInfoTeamIdentifier));
    const flags = readCfNumberInt64(h, h.cf.CFDictionaryGetValue(infoRef, h.syms.kSecCodeInfoFlags));

    let applicationIdentifier: string | null = null;
    let keychainAccessGroups: string[] = [];
    const entDict = h.cf.CFDictionaryGetValue(infoRef, h.syms.kSecCodeInfoEntitlementsDict);
    if (entDict && h.cf.CFGetTypeID(entDict) === h.cf.CFDictionaryGetTypeID()) {
      const kAppId = cfString(h, "com.apple.application-identifier");
      const kGroups = cfString(h, "keychain-access-groups");
      try {
        applicationIdentifier = readCfString(h, h.cf.CFDictionaryGetValue(entDict, kAppId));
        keychainAccessGroups = readCfStringArray(h, h.cf.CFDictionaryGetValue(entDict, kGroups));
      } finally {
        h.cf.CFRelease(kAppId);
        h.cf.CFRelease(kGroups);
      }
    }

    const signed = identifier !== null;
    const adHoc = !signed || teamIdentifier === null || (flags !== null && (flags & K_SEC_CODE_SIGNATURE_ADHOC) !== 0n);
    const matchesAppId = expectedAppId ? identifier === expectedAppId : signed;
    const hasStableIdentity = signed && !adHoc && Boolean(teamIdentifier) && matchesAppId;
    const hasDataProtectionEntitlement = Boolean(teamIdentifier && (keychainAccessGroups.length > 0 || applicationIdentifier));

    return {
      signed,
      adHoc,
      identifier,
      teamIdentifier,
      applicationIdentifier,
      keychainAccessGroups,
      hasDataProtectionEntitlement,
      matchesAppId,
      hasStableIdentity,
    };
  } finally {
    if (infoRef) h.cf.CFRelease(infoRef);
    h.cf.CFRelease(codeRef);
  }
}

/**
 * Disables interactive macOS legacy Keychain password prompts for the current process via
 * `SecKeychainSetUserInteractionAllowed(false)`. No-op on non-macOS platforms.
 */
export function disableLegacyKeychainPrompts(): boolean {
  const h = loadNativeHandles();
  if (!h) return false;
  return h.sec.SecKeychainSetUserInteractionAllowed(false) === ERR_SEC_SUCCESS;
}

/** Returns whether legacy macOS Keychain user interaction is currently allowed for this process. */
export function isLegacyKeychainInteractionAllowed(): boolean | null {
  const h = loadNativeHandles();
  if (!h) return null;
  const out = new Uint8Array(1);
  if (h.sec.SecKeychainGetUserInteractionAllowed(ptr(out)) !== ERR_SEC_SUCCESS) return null;
  return out[0] !== 0;
}

function withNoLegacyPrompt<T>(h: NativeHandles, fn: () => T): T {
  const prev = new Uint8Array(1);
  const hadPrev = h.sec.SecKeychainGetUserInteractionAllowed(ptr(prev)) === ERR_SEC_SUCCESS;
  h.sec.SecKeychainSetUserInteractionAllowed(false);
  try {
    return fn();
  } finally {
    // Only restore if previously explicitly disabled/enabled; if caller already disabled globally, preserve false.
    if (hadPrev && prev[0] !== 0) {
      h.sec.SecKeychainSetUserInteractionAllowed(true);
    }
  }
}

function withQueryDict<T>(
  h: NativeHandles,
  query: MacKeychainQuery,
  extra: (dict: CfRef, owned: CfRef[]) => T,
): T {
  const dict = h.cf.CFDictionaryCreateMutable(
    null,
    0,
    h.syms.kCFTypeDictionaryKeyCallBacks,
    h.syms.kCFTypeDictionaryValueCallBacks,
  );
  if (!dict) throw new Error("CFDictionaryCreateMutable failed");
  const owned: CfRef[] = [dict];
  let laCtx: ObjectPointer | null = null;
  try {
    const svc = cfString(h, query.service);
    const acct = cfString(h, query.account);
    owned.push(svc, acct);

    h.cf.CFDictionarySetValue(dict, h.syms.kSecClass, h.syms.kSecClassGenericPassword);
    h.cf.CFDictionarySetValue(dict, h.syms.kSecAttrService, svc);
    h.cf.CFDictionarySetValue(dict, h.syms.kSecAttrAccount, acct);

    if (query.store === "data-protection") {
      h.cf.CFDictionarySetValue(dict, h.syms.kSecUseDataProtectionKeychain, h.syms.kCFBooleanTrue);
      if (query.accessGroup) {
        const grp = cfString(h, query.accessGroup);
        owned.push(grp);
        h.cf.CFDictionarySetValue(dict, h.syms.kSecAttrAccessGroup, grp);
      }
    }

    // Belt-and-suspenders prompt suppression on EVERY SecItem query.
    h.cf.CFDictionarySetValue(dict, h.syms.kSecUseAuthenticationUI, h.syms.kSecUseAuthenticationUIFail);
    laCtx = h.createNonInteractiveLAContext();
    if (laCtx) {
      h.cf.CFDictionarySetValue(dict, h.syms.kSecUseAuthenticationContext, laCtx);
    }

    return extra(dict, owned);
  } finally {
    for (let i = owned.length - 1; i >= 0; i--) h.cf.CFRelease(owned[i]!);
    if (laCtx) h.releaseObjc(laCtx);
  }
}

/** Creates the native macOS `Security.framework` prompt-free Keychain driver. */
export function createNativeMacKeychainDriver(): MacKeychainDriver {
  return {
    disableLegacyPrompts: disableLegacyKeychainPrompts,

    read(query: MacKeychainQuery): MacKeychainReadResult {
      const h = loadNativeHandles();
      if (!h) return { status: ERR_SEC_NOT_AVAILABLE, value: null };
      const run = () =>
        withQueryDict(h, query, (dict) => {
          h.cf.CFDictionarySetValue(dict, h.syms.kSecReturnData, h.syms.kCFBooleanTrue);
          h.cf.CFDictionarySetValue(dict, h.syms.kSecMatchLimit, h.syms.kSecMatchLimitOne);
          const out = new BigUint64Array(1);
          const status = h.sec.SecItemCopyMatching(dict, ptr(out));
          if (status !== ERR_SEC_SUCCESS || !out[0]) return { status, value: null };
          const dataRef = out[0]!;
          try {
            const len = Number(h.cf.CFDataGetLength(dataRef));
            if (len <= 0) return { status: ERR_SEC_SUCCESS, value: "" };
            const bytePtr = h.cf.CFDataGetBytePtr(dataRef);
            if (!bytePtr) return { status: ERR_SEC_SUCCESS, value: "" };
            const copy = new Uint8Array(toArrayBuffer(bytePtr, 0, len)).slice();
            return { status: ERR_SEC_SUCCESS, value: new TextDecoder().decode(copy) };
          } finally {
            h.cf.CFRelease(dataRef);
          }
        });
      return query.store === "legacy" ? withNoLegacyPrompt(h, run) : run();
    },

    write(query: MacKeychainQuery, value: string): number {
      const h = loadNativeHandles();
      if (!h) return ERR_SEC_NOT_AVAILABLE;
      const bytes = Buffer.from(value, "utf8");
      const run = () => {
        // Try add first; if item already exists, atomically update it without prompting.
        const addStatus = withQueryDict(h, query, (dict, owned) => {
          const dataRef = h.cf.CFDataCreate(null, bytes.length > 0 ? ptr(bytes) : null, bytes.length);
          if (!dataRef) return ERR_SEC_PARAM;
          owned.push(dataRef);
          h.cf.CFDictionarySetValue(dict, h.syms.kSecValueData, dataRef);
          if (query.label) {
            const lbl = cfString(h, query.label);
            owned.push(lbl);
            h.cf.CFDictionarySetValue(dict, h.syms.kSecAttrLabel, lbl);
          }
          if (query.store === "data-protection") {
            h.cf.CFDictionarySetValue(dict, h.syms.kSecAttrAccessible, h.syms.kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly);
          }
          return h.sec.SecItemAdd(dict, null);
        });
        if (addStatus !== ERR_SEC_DUPLICATE_ITEM) return addStatus;

        return withQueryDict(h, query, (queryDict) => {
          const updateDict = h.cf.CFDictionaryCreateMutable(
            null,
            0,
            h.syms.kCFTypeDictionaryKeyCallBacks,
            h.syms.kCFTypeDictionaryValueCallBacks,
          );
          if (!updateDict) return ERR_SEC_PARAM;
          const dataRef = h.cf.CFDataCreate(null, bytes.length > 0 ? ptr(bytes) : null, bytes.length);
          if (!dataRef) {
            h.cf.CFRelease(updateDict);
            return ERR_SEC_PARAM;
          }
          try {
            h.cf.CFDictionarySetValue(updateDict, h.syms.kSecValueData, dataRef);
            if (query.store === "data-protection") {
              h.cf.CFDictionarySetValue(updateDict, h.syms.kSecAttrAccessible, h.syms.kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly);
            }
            return h.sec.SecItemUpdate(queryDict, updateDict);
          } finally {
            h.cf.CFRelease(dataRef);
            h.cf.CFRelease(updateDict);
          }
        });
      };
      return query.store === "legacy" ? withNoLegacyPrompt(h, run) : run();
    },

    remove(query: MacKeychainQuery): number {
      const h = loadNativeHandles();
      if (!h) return ERR_SEC_NOT_AVAILABLE;
      const run = () => withQueryDict(h, query, (dict) => h.sec.SecItemDelete(dict));
      return query.store === "legacy" ? withNoLegacyPrompt(h, run) : run();
    },
  };
}

// ---- Prompt-free MacKeychainAuthStorage ----

export interface MacKeychainAuthStorageOptions {
  config?: MacKeychainMode | MacKeychainConfig;
  fallback: AuthStorage;
  driver?: MacKeychainDriver;
  signature?: MacCodeSignatureInfo;
  isDev?: boolean;
  env?: Record<string, string | undefined>;
}

const FALLBACK_STATUSES = new Set([
  ERR_SEC_MISSING_ENTITLEMENT,
  ERR_SEC_INTERACTION_NOT_ALLOWED,
  ERR_SEC_NOT_AVAILABLE,
  ERR_SEC_AUTH_FAILED,
  ERR_SEC_USER_CANCELED,
]);

function parseCredentials(raw: string | null): AuthCredentials | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.token === "string") return parsed as AuthCredentials;
  } catch {}
  return null;
}

function credentialsEqual(a: AuthCredentials | null, b: AuthCredentials): boolean {
  return a !== null && a.token === b.token && (a.refreshToken ?? undefined) === (b.refreshToken ?? undefined);
}

/**
 * Explicit, prompt-free macOS `AuthStorage`:
 * - Uses Data Protection Keychain when the app is properly signed & provisioned (migrating any prior
 *   `auth.json` via DualReadWrite -> VerifiedCutover -> Tombstone so plaintext is never deleted unless
 *   Keychain read-back succeeds).
 * - Uses `0600` file storage for dev, ad-hoc, unsigned, hidden, or un-provisioned builds so macOS
 *   never pops up the legacy login Keychain password prompt.
 * - Gracefully downgrades to `0600` file storage if Keychain ever returns `-34018`, `-25308`, or `-25291`.
 */
export class MacKeychainAuthStorage implements AuthStorage {
  readonly plan: MacKeychainPlan;
  private readonly fallback: AuthStorage;
  private readonly driver: MacKeychainDriver;
  private activeBackend: MacKeychainBackend;
  private fallbackStatus: number | null = null;
  private fallbackReason: string | null = null;
  private migratedFromFile = false;
  private cutoverVerified = false;

  constructor(
    private readonly appId: string,
    options: MacKeychainAuthStorageOptions,
  ) {
    this.fallback = options.fallback;
    this.driver = options.driver ?? createNativeMacKeychainDriver();
    this.plan = resolveMacKeychainPlan({
      appId,
      config: options.config,
      signature: options.signature,
      isDev: options.isDev,
      env: options.env,
    });
    this.activeBackend = this.plan.backend;
  }

  /** Structured diagnostic state for `doomed keychain`, tests, and troubleshooting. */
  diagnostic(): MacKeychainDiagnostic {
    return {
      plan: this.plan,
      activeBackend: this.activeBackend,
      fallbackStatus: this.fallbackStatus,
      fallbackReason: this.fallbackReason,
      migratedFromFile: this.migratedFromFile,
    };
  }

  private query(): MacKeychainQuery {
    return {
      store: this.activeBackend === "legacy" ? "legacy" : "data-protection",
      service: this.plan.service,
      account: this.plan.account,
      ...(this.plan.accessGroup && { accessGroup: this.plan.accessGroup }),
      label: `${this.appId} (${this.plan.account})`,
    };
  }

  private downgradeToFile(status: number, reason?: string): void {
    this.activeBackend = "file";
    this.fallbackStatus = status;
    this.fallbackReason = reason ?? describeSecurityStatus(status);
  }

  /** Verifies that a written Keychain item actually reads back identically before tombstoning `auth.json`. */
  private verifyCutover(expected: AuthCredentials): { ok: true } | { ok: false; status: number; reason?: string } {
    const readBack = this.driver.read(this.query());
    if (readBack.status !== ERR_SEC_SUCCESS) {
      return { ok: false, status: readBack.status };
    }
    if (!credentialsEqual(parseCredentials(readBack.value), expected)) {
      return { ok: false, status: ERR_SEC_AUTH_FAILED, reason: "Keychain read-back verification mismatch" };
    }
    this.cutoverVerified = true;
    return { ok: true };
  }

  load(): AuthCredentials | null {
    if (this.activeBackend === "file") {
      return this.fallback.load();
    }

    const res = this.driver.read(this.query());
    if (res.status === ERR_SEC_SUCCESS) {
      const creds = parseCredentials(res.value);
      if (creds) {
        this.cutoverVerified = true;
        return creds;
      }
    }

    if (res.status === ERR_SEC_ITEM_NOT_FOUND) {
      const fileCreds = this.fallback.load();
      if (!fileCreds) return null;
      // Seamlessly migrate prior plaintext credentials via DualReadWrite -> VerifiedCutover -> Tombstone.
      const writeStatus = this.driver.write(this.query(), JSON.stringify(fileCreds));
      if (writeStatus === ERR_SEC_SUCCESS) {
        const verified = this.verifyCutover(fileCreds);
        if (verified.ok) {
          this.migratedFromFile = true;
          this.fallback.save(null);
        } else {
          this.downgradeToFile(verified.status, verified.reason);
        }
      } else if (FALLBACK_STATUSES.has(writeStatus)) {
        this.downgradeToFile(writeStatus);
      }
      return fileCreds;
    }

    if (FALLBACK_STATUSES.has(res.status)) {
      this.downgradeToFile(res.status);
      return this.fallback.load();
    }

    return this.fallback.load();
  }

  save(credentials: AuthCredentials | null): void {
    if (!credentials) {
      this.fallback.save(null);
      if (this.activeBackend !== "file") {
        const status = this.driver.remove(this.query());
        if (status !== ERR_SEC_SUCCESS && status !== ERR_SEC_ITEM_NOT_FOUND && FALLBACK_STATUSES.has(status)) {
          this.downgradeToFile(status);
        }
      }
      return;
    }

    if (this.activeBackend === "file") {
      this.fallback.save(credentials);
      return;
    }

    const status = this.driver.write(this.query(), JSON.stringify(credentials));
    if (status === ERR_SEC_SUCCESS) {
      const hasLegacyFile = this.fallback.load() !== null;
      if (!this.cutoverVerified || hasLegacyFile) {
        const verified = this.verifyCutover(credentials);
        if (!verified.ok) {
          this.downgradeToFile(verified.status, verified.reason);
          this.fallback.save(credentials);
          return;
        }
      }
      // Remove any leftover plaintext auth file only after Keychain read-back is verified.
      if (hasLegacyFile) this.fallback.save(null);
      return;
    }

    if (FALLBACK_STATUSES.has(status)) {
      this.downgradeToFile(status);
    }
    this.fallback.save(credentials);
  }
}
