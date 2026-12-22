// The format of an update, shared by the app, the server and the commands.
import { createHash, sign, verify, type KeyObject } from "node:crypto";
import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";

/** A step from one version of an app's compiled program to a later one. */
export interface Release {
  /** The id of the app that this is for. */
  app: string;
  /** Which builds of the app this is for. See `TARGET`. */
  target: string;
  /** The only version that this can be applied to. */
  from: number;
  /** When it was made, in milliseconds. A higher version is a newer one. */
  version: number;
  /** Describes the program after the update, so that nothing else is ever run. */
  size: number;
  sha256: string;
}

export interface SignedRelease {
  /** The release as JSON. The signature covers this exact text. */
  payload: string;
  signature: string;
  /** What changed, in base64. It needs no signature, because the program that it leads to is checked. */
  delta: string;
}

/** Machine code only runs on the same kind of computer, and in the same build of Bun. */
export const TARGET = `${process.platform}-${process.arch}-bun-${Bun.version}-${Bun.revision.slice(0, 9)}`;

export const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

export function createRelease(
  release: Omit<Release, "size" | "sha256">,
  from: Uint8Array,
  to: Uint8Array,
  privateKey: KeyObject,
): SignedRelease {
  const payload = JSON.stringify({ ...release, size: to.length, sha256: sha256(to) } satisfies Release);
  const delta = zstdCompressSync(to, {
    // The old program is the dictionary, so whatever is still the same becomes a reference to it.
    dictionary: from,
    params: {
      [constants.ZSTD_c_compressionLevel]: 19,
      // Has to reach from the end of the new program back to the start of the old one.
      [constants.ZSTD_c_windowLog]: Math.ceil(Math.log2(from.length + to.length)),
      [constants.ZSTD_c_enableLongDistanceMatching]: 1,
    },
  });
  return {
    payload,
    signature: sign(null, Buffer.from(payload), privateKey).toString("base64"),
    delta: delta.toString("base64"),
  };
}

/** Returns the release, or throws if it wasn't signed for this app with the matching private key. */
export function verifyRelease(signed: Pick<SignedRelease, "payload" | "signature">, app: string, publicKey: KeyObject): Release {
  if (!verify(null, Buffer.from(signed.payload), publicKey, Buffer.from(signed.signature, "base64"))) {
    throw new Error("The update's signature is wrong");
  }
  const release: Release = JSON.parse(signed.payload);
  if (release.app !== app) throw new Error(`The update is for ${release.app}, not ${app}`);
  return release;
}

/** Rebuilds the new program from the old one. Throws unless the result is exactly what was signed. */
export function applyDelta(release: Release, delta: string, from: Uint8Array): Uint8Array {
  const program = zstdDecompressSync(Buffer.from(delta, "base64"), { dictionary: from, maxOutputLength: release.size });
  if (sha256(program) !== release.sha256) throw new Error("The updated program isn't the one that was signed");
  return program;
}
