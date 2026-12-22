// The files that the app keeps between launches: the executables that updates made, and which one to run.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { TARGET, type SignedRelease } from "./release";

export interface Saved {
  /** The last release that proved to work. Its signature is checked again at each launch. */
  release?: Pick<SignedRelease, "payload" | "signature">;
  /** The newest version that failed, or that is still being tried. It and older ones are not started again. */
  refused?: number;
}

/** Windows only runs files that end in this. */
const EXTENSION = process.platform === "win32" ? ".exe" : ".program";

function dataDirectory(app: string): string {
  switch (process.platform) {
    case "darwin":
      return join(homedir(), "Library", "Application Support", app);
    case "win32":
      return join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), app);
    default:
      return join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), app);
  }
}

export class UpdateStore {
  private readonly directory: string;
  private saved: Saved = {};

  constructor(app: string) {
    // A build with another Bun can't continue from these, so each has its own folder.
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

  /** Deletes the executables of all other versions. */
  keepExecutables(versions: number[]): void {
    const kept = new Set(versions.map((version) => `${version}${EXTENSION}`));
    for (const name of readdirSync(this.directory)) {
      if (!name.endsWith(EXTENSION) || kept.has(name)) continue;
      try {
        rmSync(join(this.directory, name));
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
