// What an app writes down while it runs, so that an agent can replay it with `doomed open`.
import { closeSync, chmodSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataDirectory } from "@doomed/protocol/data-directory";
import type { Entry, Snapshot } from "../engine";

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

export interface RecordingWriter {
  (entry: Entry): void;
  /** Writes any buffered timer entries to disk now. */
  flush(): void;
  /** Flushes and closes the recording file. */
  close(): void;
  /** Closes and deletes the current and previous recording files from disk (e.g. on sign-out). */
  wipe(): void;
}

/**
 * Starts a new recording, and returns what adds to it. Call that before the engine applies the entry. When a recording
 * gets long, another one starts from what the engine then knows. The one before it stays as `recording.previous.jsonl`.
 * When `flushMs > 0`, rapid `"timer"` entries are batched and flushed periodically; all other entries flush at once.
 */
export function startRecording(
  path: string,
  from: Snapshot | undefined,
  snapshot: () => Snapshot,
  maxBytes = MAX_BYTES,
  flushMs = 0,
): RecordingWriter {
  mkdirSync(dirname(path), { recursive: true });
  let file = start(path, from);
  let bytes = 0;
  let pending: string[] = [];
  let pendingBytes = 0;
  let timer: Timer | undefined;
  let closed = false;

  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (closed || pending.length === 0) return;
    bytes += writeSync(file, pending.join(""));
    pending = [];
    pendingBytes = 0;
  };

  const close = () => {
    if (closed) return;
    flush();
    closed = true;
    if (flushMs > 0) process.off("exit", flush);
    try {
      closeSync(file);
    } catch {}
  };

  const wipe = () => {
    close();
    try {
      rmSync(path, { force: true });
    } catch {}
    try {
      rmSync(path.replace(/\.jsonl$/, ".previous.jsonl"), { force: true });
    } catch {}
  };

  if (flushMs > 0) process.on("exit", flush);

  const write = ((entry: Entry) => {
    if (closed) return;
    if (bytes + pendingBytes >= maxBytes) {
      flush();
      closeSync(file);
      file = start(path, snapshot());
      bytes = 0;
    }
    const line = `${JSON.stringify(entry)}\n`;
    if (flushMs > 0 && entry.type === "timer") {
      pending.push(line);
      pendingBytes += Buffer.byteLength(line);
      if (!timer) {
        timer = setTimeout(flush, flushMs);
        timer.unref?.();
      }
      return;
    }
    if (pending.length > 0) {
      pending.push(line);
      flush();
    } else {
      // At once, so that nothing is missing if the app crashes or an update replaces it.
      bytes += writeSync(file, line);
    }
  }) as RecordingWriter;

  write.flush = flush;
  write.close = close;
  write.wipe = wipe;
  return write;
}

function start(path: string, from: Snapshot | undefined): number {
  try {
    renameSync(path, path.replace(/\.jsonl$/, ".previous.jsonl"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const file = openSync(path, "w", 0o600);
  if (process.platform !== "win32") {
    try {
      chmodSync(path, 0o600);
    } catch {}
  }
  writeSync(file, `${JSON.stringify({ from })}\n`);
  return file;
}
