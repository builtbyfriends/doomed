// The key pair that proves an update comes from the app's developer. Installed
// apps only accept updates signed with the private key that they were built with.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Project } from "./project";

const privateKeyFile = ({ directory }: Project) => join(directory, "keys", "update-private.pem");
const publicKeyFile = ({ directory }: Project) => join(directory, "keys", "update-public.pem");

export const exportPublicKey = (privateKey: KeyObject): string =>
  createPublicKey(privateKey).export({ type: "spki", format: "pem" }).toString();

export const publicKeySha256 = (key: KeyObject): string => {
  const pub = key.type === "private" ? createPublicKey(key) : key;
  return createHash("sha256").update(pub.export({ type: "spki", format: "pem" }).toString()).digest("hex");
};

function sshString(data: Uint8Array | string): Buffer {
  const buf = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(buf.length, 0);
  return Buffer.concat([len, buf]);
}

/** Encodes an Ed25519 key's public material as an RFC 8709 OpenSSH wire blob. */
export function ed25519PublicKeyToSshBlob(key: KeyObject): Buffer {
  const pub = key.type === "private" ? createPublicKey(key) : key;
  const spkiDer = pub.export({ type: "spki", format: "der" }) as Buffer;
  const raw32 = spkiDer.subarray(spkiDer.length - 32);
  return Buffer.concat([sshString("ssh-ed25519"), sshString(raw32)]);
}

/** Exports an Ed25519 key in OpenSSH public key / `allowed_signers` format (`[principal ]ssh-ed25519 AAAA...`). */
export function exportPublicKeySsh(key: KeyObject, principal?: string): string {
  const encoded = `ssh-ed25519 ${ed25519PublicKeyToSshBlob(key).toString("base64")}`;
  return principal ? `${principal} ${encoded}` : encoded;
}

/** Signs a UTF-8 payload with raw Ed25519 using the app's private key (`doomed-ed25519:<base64>`). */
export function signEd25519(payload: string, privateKey: KeyObject): string {
  return `doomed-ed25519:${sign(null, Buffer.from(payload, "utf8"), privateKey).toString("base64")}`;
}

/** Verifies a `doomed-ed25519:<base64>` signature over a UTF-8 payload. */
export function verifyEd25519(payload: string, signature: string, publicKey: KeyObject): boolean {
  const prefix = "doomed-ed25519:";
  if (!signature.startsWith(prefix)) return false;
  try {
    const raw = Buffer.from(signature.slice(prefix.length), "base64");
    return verify(null, Buffer.from(payload, "utf8"), publicKey, raw);
  } catch {
    return false;
  }
}

/**
 * Produces a standard OpenSSH SSHSIG (`ssh-ed25519:-----BEGIN SSH SIGNATURE-----...`) directly from
 * Doomed's Ed25519 private key so `ssh-keygen -Y verify` (and Vein) can verify it natively.
 */
export function signSshSig(payload: string, namespace: string, privateKey: KeyObject): string {
  const pubBlob = ed25519PublicKeyToSshBlob(privateKey);
  const msgHash = createHash("sha512").update(payload, "utf8").digest();
  const toSign = Buffer.concat([
    Buffer.from("SSHSIG", "ascii"),
    sshString(namespace),
    sshString(""),
    sshString("sha512"),
    sshString(msgHash),
  ]);
  const rawSig = sign(null, toSign, privateKey);
  const sigInner = Buffer.concat([sshString("ssh-ed25519"), sshString(rawSig)]);
  const ver = Buffer.alloc(4);
  ver.writeUInt32BE(1, 0);
  const blob = Buffer.concat([
    Buffer.from("SSHSIG", "ascii"),
    ver,
    sshString(pubBlob),
    sshString(namespace),
    sshString(""),
    sshString("sha512"),
    sshString(sigInner),
  ]);
  const b64 = blob.toString("base64").replace(/.{1,70}/g, "$&\n").trimEnd();
  return `ssh-ed25519:-----BEGIN SSH SIGNATURE-----\n${b64}\n-----END SSH SIGNATURE-----\n`;
}

async function readKeyFile(file: string): Promise<string> {
  if (!existsSync(file)) throw new Error(`${file} is missing. Copy it from your backup, or build the app to make a new key.`);
  return Bun.file(file).text();
}

export const readPrivateKey = async (project: Project) => createPrivateKey(await readKeyFile(privateKeyFile(project)));
export const readPublicKey = async (project: Project) => createPublicKey(await readKeyFile(publicKeyFile(project)));

/** Reads the private key, or makes the pair if the project has none yet. */
export async function readOrCreatePrivateKey(project: Project): Promise<KeyObject> {
  const file = privateKeyFile(project);
  // If only the public key is there, the private one was lost. This then throws instead of
  // making a new pair, because installed apps would reject everything that it signs.
  if (existsSync(file) || existsSync(publicKeyFile(project))) return readPrivateKey(project);

  const { privateKey } = generateKeyPairSync("ed25519");
  await mkdir(join(project.directory, "keys"), { recursive: true });
  await Bun.write(file, privateKey.export({ type: "pkcs8", format: "pem" }));
  await chmod(file, 0o600);
  await Bun.write(publicKeyFile(project), exportPublicKey(privateKey));
  console.warn(`Made a new update key: ${file}\nKeep it out of git and back it up. Apps built with it can't be updated without it.`);
  return privateKey;
}
