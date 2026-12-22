// The files that the app keeps between launches: its compiled programs, and which one to run.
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
    // A build with another Bun can't run these programs, so each has its own folder.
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

  programFile(version: number): string {
    return join(this.directory, `${version}.program`);
  }

  readProgram(version: number): Uint8Array | undefined {
    try {
      return readFileSync(this.programFile(version));
    } catch {
      return undefined;
    }
  }

  writeProgram(version: number, program: Uint8Array): void {
    this.write(`${version}.program`, program);
  }

  /** Deletes the programs of all other versions. */
  keepPrograms(versions: number[]): void {
    const kept = new Set(versions.map((version) => `${version}.program`));
    for (const name of readdirSync(this.directory)) {
      if (!name.endsWith(".program") || kept.has(name)) continue;
      try {
        rmSync(join(this.directory, name));
      } catch {
        // Windows can't delete a program that is still closing. The next launch will.
      }
    }
  }

  /** Renaming is atomic, so a crash never leaves half a file. It also leaves a running program alone. */
  private write(name: string, data: string | Uint8Array): void {
    const path = join(this.directory, name);
    writeFileSync(`${path}.partial`, data);
    renameSync(`${path}.partial`, path);
  }
}
