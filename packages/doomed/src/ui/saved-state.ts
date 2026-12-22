// Keeps an app's state on this computer, so that the next launch continues where this one ended.
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { open, rename } from "node:fs/promises";
import { join } from "node:path";
import { dataDirectory } from "../data-directory";
import type { Snapshot } from "./engine";

/** The most that a crash can lose. */
const SAVE_AFTER_MS = 250;
const EXTENSION = ".json";

export class SavedState {
  private readonly directory: string;
  private readonly file: string;
  private last = "";
  private timer: Timer | undefined;
  private saving = false;
  private closed = false;

  /**
   * Each version has its own file. If an update turns out to be broken, the version before it
   * then still has what it saved itself.
   */
  constructor(
    app: string,
    version: number,
    private readonly current: () => Snapshot,
  ) {
    this.directory = join(dataDirectory(app), "state");
    this.file = join(this.directory, `${version}${EXTENSION}`);
    mkdirSync(this.directory, { recursive: true });
  }

  /** What this version saved, or else what the version that ran last did. */
  static read(app: string, version: number): Snapshot | undefined {
    const directory = join(dataDirectory(app), "state");
    for (const file of files(directory, `${version}${EXTENSION}`)) {
      try {
        return JSON.parse(readFileSync(file, "utf8"));
      } catch (error) {
        console.error(`Could not read ${file}.`, error);
      }
    }
  }

  /**
   * For state that the app can't open with. Someone may still want what is in it. What another version saved
   * stays as it is, because that version may run again.
   */
  static setAside(app: string, version: number): void {
    const file = join(dataDirectory(app), "state", `${version}${EXTENSION}`);
    if (existsSync(file)) renameSync(file, `${file}.broken`);
  }

  /** Saves soon, without holding anything up. */
  changed(): void {
    if (this.closed) return;
    this.timer ??= setTimeout(() => void this.save(), SAVE_AFTER_MS);
  }

  private async save(): Promise<void> {
    this.timer = undefined;
    // `changed` runs again below if this is still busy.
    if (this.saving) return this.changed();
    const text = JSON.stringify(this.current());
    if (text === this.last) return;
    this.saving = true;
    try {
      const partial = `${this.file}.partial`;
      const file = await open(partial, "w");
      try {
        await file.writeFile(text);
        // Without this, a power failure can leave an empty file.
        await file.sync();
      } finally {
        await file.close();
      }
      if (this.closed) return;
      await rename(partial, this.file);
      this.last = text;
      this.deleteOthers();
    } catch (error) {
      console.error("Could not save the app's state.", error);
    } finally {
      this.saving = false;
    }
  }

  /** Saves at once, because the process is about to end. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    const text = JSON.stringify(this.current());
    if (text === this.last && !this.saving) return;
    try {
      // Not the name that `save` uses, because it may still be writing.
      const partial = `${this.file}.last`;
      const file = openSync(partial, "w");
      writeFileSync(file, text);
      fsyncSync(file);
      closeSync(file);
      renameSync(partial, this.file);
    } catch (error) {
      // The next version still gets the state from this one.
      console.error("Could not save the app's state.", error);
    }
  }

  /** Keeps the file of one other version, for when this one is an update that has to be undone. */
  private deleteOthers(): void {
    for (const file of files(this.directory).filter((file) => file !== this.file).slice(1)) rmSync(file, { force: true });
  }
}

/** The files with state: first the one with this name, and then from new to old. */
function files(directory: string, first?: string): string[] {
  let names: string[];
  try {
    names = readdirSync(directory).filter((name) => name.endsWith(EXTENSION));
  } catch {
    return [];
  }
  const time = new Map(names.map((name) => [name, name === first ? Infinity : statSync(join(directory, name)).mtimeMs]));
  return names.sort((a, b) => time.get(b)! - time.get(a)!).map((name) => join(directory, name));
}
