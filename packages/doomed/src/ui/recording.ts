// What an app writes down while it runs, so that an agent can replay it with `doomed open`.
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataDirectory } from "../data-directory";
import type { Entry, Snapshot } from "./engine";

export interface Recording {
  /** What the app continued from, if it wasn't its first state. */
  from?: Snapshot;
  entries: Entry[];
}

export const recordingPath = (app: string) => join(dataDirectory(app), "recording.jsonl");

export function readRecording(path: string): Recording {
  const [first, ...entries] = readFileSync(path, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
  return { from: first.from, entries };
}

/** Many hours of a fast timer. */
const MAX_BYTES = 10_000_000;

/**
 * Starts a new recording, and returns what adds to it. Call that before the engine applies the entry. When a recording
 * gets long, another one starts from what the engine then knows. The one before it stays as `recording.previous.jsonl`.
 */
export function startRecording(path: string, from: Snapshot | undefined, snapshot: () => Snapshot, maxBytes = MAX_BYTES): (entry: Entry) => void {
  mkdirSync(dirname(path), { recursive: true });
  let file = start(path, from);
  let bytes = 0;
  return (entry) => {
    if (bytes >= maxBytes) {
      closeSync(file);
      file = start(path, snapshot());
      bytes = 0;
    }
    // At once, so that nothing is missing if the app crashes or an update replaces it.
    bytes += writeSync(file, `${JSON.stringify(entry)}\n`);
  };
}

function start(path: string, from: Snapshot | undefined): number {
  try {
    renameSync(path, path.replace(/\.jsonl$/, ".previous.jsonl"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const file = openSync(path, "w");
  writeSync(file, `${JSON.stringify({ from })}\n`);
  return file;
}
