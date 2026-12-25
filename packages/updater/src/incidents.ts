// Crash incident records and deterministic replay capture when a live update fails or rolls back.
import { existsSync } from "node:fs";
import { readRecording, recordingPath, type Recording } from "@doomed/ui/inspect/recording";

export type IncidentStage = "trial" | "opening" | "load";
export type IncidentStatus = "open" | "resolved";

export interface CrashIncidentInput {
  app: string;
  target: string;
  version: number;
  fallbackVersion?: number;
  channel: string;
  reason: string;
  stage: IncidentStage;
  timestamp: number;
  recording?: Recording;
  exploreToken?: string | null;
}

export interface CrashIncident extends CrashIncidentInput {
  id: string;
  status: IncidentStatus;
  /** When someone with the publish token said that the version is broken. Until then, the report changes no channel. */
  confirmedAt?: number;
  resolvedAt?: number;
  resolutionNote?: string;
}

/** Reads the end of the app's redacted recording, from a state that at least this many steps continue from, for `doomed open`. */
export function readCrashRecordingTail(appId: string, minEntries = 200): Recording | undefined {
  const primary = recordingPath(appId);
  const previous = primary.replace(/\.jsonl$/, ".previous.jsonl");
  const candidate = existsSync(primary) ? primary : existsSync(previous) ? previous : undefined;
  if (!candidate) return undefined;
  try {
    return readRecording(candidate, minEntries);
  } catch {
    return undefined;
  }
}

/** Formats a `Recording` back into the exact `.jsonl` file format read by `doomed open <path>`. */
export function formatRecordingJsonl(recording: Recording): string {
  const header = JSON.stringify({ from: recording.from });
  const lines = recording.entries.map((entry) => JSON.stringify(entry));
  return `${[header, ...lines].join("\n")}\n`;
}

/**
 * Best-effort non-blocking upload of a rollback/crash incident to the update server.
 * Never throws or delays local rollback recovery.
 */
export async function reportCrashIncident(serverUrl: string, incident: CrashIncidentInput, timeoutMs = 2_000): Promise<void> {
  const base = serverUrl.replace(/\/+$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    await fetch(`${base}/incidents`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(incident),
      signal: controller.signal,
    });
  } catch {
    // Offline or unreachable update server must never interfere with local fallback.
  } finally {
    clearTimeout(timer);
  }
}
