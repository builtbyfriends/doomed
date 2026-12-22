// The key pair that proves an update comes from you. Installed apps only accept
// updates signed with the private key that they were built with.
import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir } from "node:fs/promises";
import { join } from "node:path";

const DIRECTORY = process.env.BURGER_KEYS ?? join(import.meta.dir, "..", "keys");
const PRIVATE_KEY_FILE = join(DIRECTORY, "update-private.pem");
export const PUBLIC_KEY_FILE = join(DIRECTORY, "update-public.pem");

export const exportPublicKey = (key: KeyObject) => createPublicKey(key).export({ type: "spki", format: "pem" }).toString();

export async function readPrivateKey(): Promise<KeyObject> {
  if (!existsSync(PRIVATE_KEY_FILE)) {
    throw new Error(`${PRIVATE_KEY_FILE} is missing. Copy it from where you keep it, or run "bun run build" to make a new one.`);
  }
  return createPrivateKey(await Bun.file(PRIVATE_KEY_FILE).text());
}

/** Reads the private key, or makes the pair if there is none yet. */
export async function readOrCreatePrivateKey(): Promise<KeyObject> {
  if (existsSync(PRIVATE_KEY_FILE)) return readPrivateKey();
  const { privateKey } = generateKeyPairSync("ed25519");
  await mkdir(DIRECTORY, { recursive: true, mode: 0o700 });
  await Bun.write(PRIVATE_KEY_FILE, privateKey.export({ type: "pkcs8", format: "pem" }));
  await chmod(PRIVATE_KEY_FILE, 0o600);
  await Bun.write(PUBLIC_KEY_FILE, exportPublicKey(privateKey));
  console.warn(`Made a new update key: ${PRIVATE_KEY_FILE}\nBack it up. Apps built with it can't be updated without it.`);
  return privateKey;
}
