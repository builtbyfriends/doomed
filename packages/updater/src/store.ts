// The files that the app keeps between launches: the executables that updates made, and which one to run.
import { copyFileSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataDirectory } from "@doomed/protocol/data-directory";
import { TARGET, type Release, type SignedPayload } from "./release";

export interface Saved {
  /** The last release whose app code proved to work. Signatures are checked again at each launch. */
  release?: SignedPayload;
  /** A newer one that only works in its own window, so it waits for the next launch. */
  next?: SignedPayload;
  /** The last release that proved to work as the whole app. The installed app opens it. */
  window?: SignedPayload;
  /** The version that is open as the whole app and hasn't proved itself yet. */
  opening?: number;
  /** The newest version that failed as the whole app. It and older ones are not tried again. */
  badWindow?: number;
  /** The newest version that failed, or that is still being tried. It and older ones are not started again. */
  refused?: number;
}

/** Windows only runs files that end in this. */
const EXTENSION = process.platform === "win32" ? ".exe" : ".program";

export class UpdateStore {
  private readonly directory: string;
  private saved: Saved = {};

  constructor(app: string) {
    this.directory = join(dataDirectory(app), TARGET);
    mkdirSync(this.directory, { recursive: true });
    try {
      this.saved = JSON.parse(readFileSync(join(this.directory, "saved.json"), "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error("Could not read what the app saved.", error);
    }
  }

  get(): Readonly<Saved> {
    return this.saved;
  }

  /** Synchronous, so that it is on disk before the code that it is about can do any harm. */
  save(changes: Saved): void {
    this.saved = { ...this.saved, ...changes };
    this.write("saved.json", JSON.stringify(this.saved));
  }

  executable(version: number): string {
    return join(this.directory, `${version}${EXTENSION}`);
  }

  /** The path to run a version as the whole app. macOS only knows the name and the id of an app that is in a bundle. */
  program({ version, bundle }: Release): string {
    const executable = this.executable(version);
    if (process.platform !== "darwin" || !bundle) return executable;
    const contents = join(this.directory, `${version}`, `${bundle.name}.app`, "Contents");
    const program = join(contents, "MacOS", bundle.name);
    // Made again each time, because only the executable is checked.
    rmSync(join(this.directory, `${version}`), { recursive: true, force: true });
    mkdirSync(dirname(program), { recursive: true });
    writeFileSync(join(contents, "Info.plist"), bundle.infoPlist);
    if (bundle.provisioningProfile) {
      writeFileSync(join(contents, "embedded.provisionprofile"), Buffer.from(bundle.provisioningProfile, "base64"));
    }
    if (bundle.codeResources) {
      mkdirSync(join(contents, "_CodeSignature"), { recursive: true });
      writeFileSync(join(contents, "_CodeSignature", "CodeResources"), bundle.codeResources);
    }
    if (bundle.codeResources || bundle.provisioningProfile) {
      // Sealed bundles must keep st_nlink === 1 (amfid rejects multi-inode hard links on restricted bundles).
      copyFileSync(executable, program);
    } else {
      // Unsealed legacy fallback: try zero-copy hard link, falling back to copy across volumes (EXDEV).
      try {
        linkSync(executable, program);
      } catch {
        copyFileSync(executable, program);
      }
    }
    return program;
  }

  /** Deletes everything of versions that are neither saved here nor in the list. */
  keepOnly(versions: number[]): void {
    const { release, next, window } = this.saved;
    const saved = [release, next, window].flatMap((signed) => (signed ? (JSON.parse(signed.payload) as Release).version : []));
    const kept = new Set([...versions, ...saved]);
    for (const name of readdirSync(this.directory)) {
      // A file that is still being written is for a version that nobody knows yet.
      if (!/^\d+(\.exe|\.program)?$/.test(name) || kept.has(Number.parseInt(name))) continue;
      try {
        rmSync(join(this.directory, name), { recursive: true });
      } catch {
        // Windows can't delete an executable that is still closing. The next launch will.
      }
    }
  }

  /** Renaming is atomic, so a crash never leaves half a file. */
  private write(name: string, data: string): void {
    const path = join(this.directory, name);
    writeFileSync(`${path}.partial`, data);
    renameSync(`${path}.partial`, path);
  }
}
