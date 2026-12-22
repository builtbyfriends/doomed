// The key pair that proves an update comes from the app's developer. Installed
// apps only accept updates signed with the private key that they were built with.
import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Project } from "./project";

const privateKeyFile = ({ directory }: Project) => join(directory, "keys", "update-private.pem");
const publicKeyFile = ({ directory }: Project) => join(directory, "keys", "update-public.pem");

export const exportPublicKey = (privateKey: KeyObject): string =>
  createPublicKey(privateKey).export({ type: "spki", format: "pem" }).toString();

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
