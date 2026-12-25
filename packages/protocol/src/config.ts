import type { ExperimentalConfig } from "./flags";
import type { Design } from "./tokens";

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

export interface SyncConfig {
  /** Base URL of the sync server endpoints (`/push`, `/pull`, `/live`, `/stream`, `/presence`). Defaults to `${server}/sync`. */
  url?: string;
  auth?: {
    /** Relative or absolute POST path that accepts `{ refreshToken }` and returns `{ token, refreshToken? }`. */
    refreshPath?: string;
  };
}

export interface MacOsConfig {
  /**
   * Explicit macOS Keychain storage policy (guaranteed prompt-free by default):
   * - `"auto"` (default): Uses macOS Data Protection Keychain when signed with a provisioning profile +
   *   `keychain-access-groups` entitlement; otherwise uses restricted `0600` file storage so dev, ad-hoc,
   *   and un-provisioned builds never trigger legacy login Keychain password prompts.
   * - `"data-protection"`: Strictly prefers Data Protection Keychain only, falling back to `0600` file storage.
   * - `"legacy"`: Opt-in non-interactive legacy `login.keychain-db` for Developer ID builds matching `id`
   *   without a provisioning profile (still blocks UI prompts and skips dev/ad-hoc/mismatched binaries).
   * - `"file"`: Always uses restricted `0600` file storage (`auth.json`) and never touches macOS Keychain.
   */
  keychain?: MacKeychainMode | MacKeychainConfig;
  /** Optional path to a macOS `.provisionprofile` (relative to project root or absolute) for Data Protection Keychain. */
  provisioningProfile?: string;
  /** Additional `keychain-access-groups` entitlements to include when signing with a provisioning profile. */
  keychainAccessGroups?: string[];
}

export interface DoomedConfig {
  /** Identifies the app to the operating system, such as "com.example.notes". Never change it after a release. */
  id: string;
  /** The app's name, also used for its files and as the title of its window. */
  name: string;
  /** The version that the operating system shows. Updates have their own. */
  version: string;
  /** The module that updates replace. Its default export is an `app`. */
  entry: string;
  /** Base API/sync server URL, such as "https://api.example.com". */
  server?: string;
  /** Optional sync transport overrides (custom sync path, token refresh endpoint). */
  sync?: SyncConfig;
  /** Explicit macOS signing, provisioning profile, and prompt-free Keychain configuration. */
  macos?: MacOsConfig;
  window: {
    width: number;
    height: number;
    /** 0xRRGGBB. Only for an entry module that draws its own shapes. The background of an `app` is a color of its design. */
    background?: number;
  };
  /** The app's own values for colors, spacing and sizes. */
  design?: Design;
  /**
   * Exposes WebMCP browser agent tools (`doomed_snapshot`, `doomed_query`, `doomed_act`) in web bundles
   * (`doomed web` and `doomed dev --web`). Enabled by default (`true`); set `false` to opt out and omit
   * the browser agent bridge from production web bundles.
   */
  webMcp?: boolean;
  /**
   * Experimental feature flags (`experimental.<key>` or `allFlags: true`).
   * Flags default to ON in `local`/`dev` builds and OFF in releases unless opted in.
   */
  experimental?: ExperimentalConfig;
  /** Leave this out for an app that never updates itself. */
  updates?: {
    /** Where installed apps listen for updates. It becomes part of the app when it is built. */
    server: string;
    /** Optional release channel to subscribe to (e.g. "canary", "lkgr", or "stable"). Defaults to "stable". */
    channel?: string;
    /**
     * Shows each step of an update in the title bar, and slows it down enough to read.
     * Without this, updates apply as soon as they arrive and nothing announces them.
     */
    showSteps?: boolean;
  };
}

/** Lets the editor check and complete `doomed.config.ts`. */
export const defineConfig = (config: DoomedConfig): DoomedConfig => config;
