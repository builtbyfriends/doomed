// The format of an update, shared by the app, the server and the scripts.
import { sign, verify, type KeyObject } from "node:crypto";

export interface Release {
  /** The id of the app that this is for. */
  app: string;
  /** When it was made, in milliseconds. A higher version is a newer one. */
  version: number;
  /** The JavaScript module to run. */
  code: string;
}

export interface SignedRelease {
  /** The release as JSON. The signature covers this exact text. */
  payload: string;
  signature: string;
}

export function signRelease(release: Release, privateKey: KeyObject): SignedRelease {
  const payload = JSON.stringify(release);
  return { payload, signature: sign(null, Buffer.from(payload), privateKey).toString("base64") };
}

/** Returns the release, or throws if it wasn't signed for this app with the matching private key. */
export function verifyRelease({ payload, signature }: SignedRelease, app: string, publicKey: KeyObject): Release {
  if (!verify(null, Buffer.from(payload), publicKey, Buffer.from(signature, "base64"))) {
    throw new Error("The update's signature is wrong");
  }
  const release: Release = JSON.parse(payload);
  if (release.app !== app) throw new Error(`The update is for ${release.app}, not ${app}`);
  return release;
}
