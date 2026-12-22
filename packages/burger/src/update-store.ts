// What the app remembers about updates between launches.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { SignedRelease } from "./release";

export interface Trials {
  /** The version that was started and hasn't yet run long enough to be trusted. */
  trying?: number;
  /** The newest version that failed. It and older ones are never started again. */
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

  constructor(app: string) {
    this.directory = dataDirectory(app);
  }

  readRelease = () => this.read<SignedRelease>("release.json");
  writeRelease = (release: SignedRelease) => this.write("release.json", release);
  readTrials = () => this.read<Trials>("trials.json") ?? {};
  writeTrials = (trials: Trials) => this.write("trials.json", trials);

  private read<T>(name: string): T | undefined {
    try {
      return JSON.parse(readFileSync(join(this.directory, name), "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error(`Could not read ${name}.`, error);
    }
  }

  /** Synchronous, so that the file is written before the code it is about can crash the app. */
  private write(name: string, value: unknown): void {
    const path = join(this.directory, name);
    try {
      mkdirSync(this.directory, { recursive: true });
      // Renaming is atomic, so a crash never leaves half a file.
      writeFileSync(`${path}.partial`, JSON.stringify(value));
      renameSync(`${path}.partial`, path);
    } catch (error) {
      // Updates still work without the file, but only until the app closes.
      console.error(`Could not write ${name}.`, error);
    }
  }
}
