// The format of an update, shared by the app, the server and the commands.
import { createHash, sign, verify, type KeyObject } from "node:crypto";
import { zstdDecompressSync } from "node:zlib";
import { applyDelta } from "./delta";

/** A step from one version of an app's executable to a later one. */
export interface Release {
  /** The id of the app that this is for. */
  app: string;
  /** Which builds of the app this is for. See `TARGET`. */
  target: string;
  /** The only version that this can be applied to. Without it, this has the whole executable and replaces any version. */
  from?: number;
  /** When it was made, in milliseconds. A higher version is a newer one. */
  version: number;
  /** Describes the executable after the update, so that nothing else is ever run. */
  size: number;
  sha256: string;
  /** What the version needs its window to be. See `RuntimeOptions.contract`. */
  contract: string;
  /** The code that it was made from, if that has a check receipt. The server compares it with the receipt. */
  treeSha?: string;
  /** What macOS shows as the app, once this version opens the window. */
  bundle?: Bundle;
}

export interface Bundle {
  name: string;
  infoPlist: string;
  /** Sealed `Contents/_CodeSignature/CodeResources` XML so live-updated `.app` bundles pass `codesign --verify --strict` and `amfid`. */
  codeResources?: string;
  /** Optional base64-encoded macOS `embedded.provisionprofile` so live updates retain Data Protection Keychain access. */
  provisioningProfile?: string;
}

export interface SignedPayload {
  /** The release as JSON. The signature covers this exact text. */
  payload: string;
  signature: string;
}

export interface SignedRelease extends SignedPayload {
  /**
   * What changed, or the whole executable compressed, in base64. It needs no signature, because the
   * executable that it leads to is checked.
   */
  content: string;
}

/** Machine code only runs on the same kind of computer. */
export const TARGET = `${process.platform}-${process.arch}`;

export const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

/** `content` is the delta from `release.from` to this executable, or the compressed executable. */
export function createRelease(
  release: Omit<Release, "size" | "sha256">,
  to: Uint8Array,
  content: Uint8Array,
  privateKey: KeyObject,
): SignedRelease {
  const payload = JSON.stringify({ ...release, size: to.length, sha256: sha256(to) } satisfies Release);
  return {
    payload,
    signature: sign(null, Buffer.from(payload), privateKey).toString("base64"),
    content: Buffer.from(content).toString("base64"),
  };
}

/** Returns the release, or throws if it wasn't signed for this app with the matching private key. */
export function verifyRelease(signed: SignedPayload, app: string, publicKey: KeyObject): Release {
  if (!verify(null, Buffer.from(signed.payload), publicKey, Buffer.from(signed.signature, "base64"))) {
    throw new Error("The update's signature is wrong");
  }
  const release: Release = JSON.parse(signed.payload);
  if (release.app !== app) throw new Error(`The update is for ${release.app}, not ${app}`);
  return release;
}

/** Makes the new executable, from the old one if there is one. Throws unless the result is exactly what was signed. */
export function applyRelease(release: Release, encoded: string, from: Uint8Array | undefined): Uint8Array {
  const content = Buffer.from(encoded, "base64");
  const executable = from ? applyDelta(from, content, release.size) : zstdDecompressSync(content, { maxOutputLength: release.size });
  if (sha256(executable) !== release.sha256) throw new Error("The updated executable isn't the one that was signed");
  return executable;
}
