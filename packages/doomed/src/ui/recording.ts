// What an app writes down while it runs, so that an agent can replay it with `doomed open`.
import { mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataDirectory } from "../data-directory";
import type { Entry, Snapshot } from "./engine";

export interface Recording {
  /** What the app continued from, if an update started it. */
  from?: Snapshot;
  entries: Entry[];
}

export const recordingPath = (app: string) => join(dataDirectory(app), "recording.jsonl");

export function readRecording(path: string): Recording {
  const [first, ...entries] = readFileSync(path, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
  return { from: first.from, entries };
}

/** Starts a new recording, and returns what adds to it. The one before it stays as `recording.previous.jsonl`. */
export function startRecording(app: string, from: Snapshot | undefined): (entry: Entry) => void {
  const path = recordingPath(app);
  mkdirSync(dirname(path), { recursive: true });
  try {
    renameSync(path, path.replace(/\.jsonl$/, ".previous.jsonl"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const file = openSync(path, "w");
  // At once, so that nothing is missing if the app crashes or an update replaces it.
  const write = (value: unknown) => void writeSync(file, `${JSON.stringify(value)}\n`);
  write({ from });
  return write;
}
