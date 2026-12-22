import { join } from "node:path";
import config from "../burger.config";
import type { BuildInfo } from "../src/updater";
import { exportPublicKey, readOrCreatePrivateKey } from "./keys";

const ROOT = join(import.meta.dir, "..");

/** Compiles the app to one executable and returns its path. */
export async function build(): Promise<string> {
  const info: BuildInfo = {
    app: config.id,
    // Later updates have a higher version, and earlier ones are already part of this build.
    version: Date.now(),
    updateServer: config.updateServer,
    publicKey: exportPublicKey(await readOrCreatePrivateKey()),
  };
  const outfile = join(ROOT, "dist", "square");
  // Compiled programs refuse to load other code, such as updates, without --aot-allow-code-from-disk.
  await Bun.$`${process.execPath} compile --aot-allow-code-from-disk --define BUILD=${JSON.stringify(info)} src/main.ts --outfile ${outfile}`.cwd(ROOT);
  return process.platform === "win32" ? `${outfile}.exe` : outfile;
}

if (import.meta.main) await build();
