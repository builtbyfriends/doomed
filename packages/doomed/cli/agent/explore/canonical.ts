// Canonical state hashing (with timestamp stripping & ULID symmetry reduction) and coarse IJON state buckets
// for visited-state BFS and Good-Turing coverage estimation in `doomed explore`.
import type { Snapshot } from "../../../src/ui/engine";
import type { Element } from "../../../src/ui/feature";
import type { Simulation } from "../../../src/ui/inspect/simulation";
import { controls } from "../../../src/ui/screen";

const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{22}$/;
const IGNORED_KEYS = new Set([
  "lastSyncedAt",
  "updatedAt",
  "at",
  "timestamp",
  "clientId",
  "clientGroupId",
  "nextMutationId",
  "attempts",
  "cookie",
]);

/** Fast 128-bit deterministic hash using `Math.imul` (zero Node crypto overhead on tight BFS loops). */
export function fastHash128(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  let h3 = 0x85ebca77;
  let h4 = 0xc2b2ae3d;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (c * 31), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ ((c << 7) | (c >>> 1)), 0x27d4eb2f) >>> 0;
  }
  return (
    h1.toString(16).padStart(8, "0") +
    h2.toString(16).padStart(8, "0") +
    h3.toString(16).padStart(8, "0") +
    h4.toString(16).padStart(8, "0")
  );
}

/**
 * Canonicalizes a JSON-compatible value for BFS deduplication:
 * - Strips non-semantic wall-clock / transport metadata (`lastSyncedAt`, `timestamp`, `cookie`, etc.).
 * - Normalizes generated 22-char ULIDs (`deterministicUid`) to first-appearance ordinals (`$u0`, `$u1`, ...).
 * - Sorts object keys and record arrays by `id` deterministically.
 */
export function canonicalizeValue(value: unknown, uidMap = new Map<string, string>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (ULID_RE.test(value)) {
      let alias = uidMap.get(value);
      if (!alias) {
        alias = `$u${uidMap.size}`;
        uidMap.set(value, alias);
      }
      return alias;
    }
    return value;
  }
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const mapped = value.map((item) => canonicalizeValue(item, uidMap));
    return mapped;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (IGNORED_KEYS.has(k)) continue;
    out[k] = canonicalizeValue(obj[k], uidMap);
  }
  return out;
}

function canonicalRecords(data: Record<string, Record<string, any>[]> | undefined, uidMap: Map<string, string>): Record<string, unknown[]> {
  if (!data) return {};
  const out: Record<string, unknown[]> = {};
  for (const col of Object.keys(data).sort()) {
    const rows = data[col] ?? [];
    const mapped = rows.map((r) => canonicalizeValue(r, uidMap));
    mapped.sort((a: any, b: any) => String(a?.id ?? "").localeCompare(String(b?.id ?? "")));
    out[col] = mapped;
  }
  return out;
}

/** Canonical 128-bit state hash across engine state, scoped instances, widgets, sync overlay/outbox, and server data. */
export function canonicalStateHash(simulation: Simulation): string {
  const uidMap = new Map<string, string>();
  const snap: Snapshot = simulation.engine.snapshot();
  const outbox = (snap.sync?.outbox ?? []).map((m) => ({
    name: m.name,
    status: m.status,
    errorCode: m.errorCode,
    input: canonicalizeValue(m.input, uidMap),
  }));
  const canonical = {
    state: canonicalizeValue(snap.state, uidMap),
    scoped: snap.scoped ? canonicalizeValue(snap.scoped, uidMap) : undefined,
    widgets: snap.widgets ? canonicalizeValue(snap.widgets, uidMap) : undefined,
    pendingReverts: snap.pendingReverts
      ? snap.pendingReverts.map((r) => ({ target: r.target, patch: canonicalizeValue(r.patch, uidMap) }))
      : undefined,
    online: simulation.online,
    nextRejections: [...simulation.nextRejections.keys()].sort(),
    confirmed: canonicalRecords(snap.sync?.confirmed, uidMap),
    outbox,
    rejections: (snap.sync?.rejections ?? []).map((r) => ({ name: r.name, code: r.code })),
    server: simulation.server ? canonicalRecords(simulation.server.data, uidMap) : undefined,
  };
  return fastHash128(JSON.stringify(canonical));
}

/** Semantic UI screen signature (enabled/disabled controls + roles) used for Thimbleby UI-graph auditing. */
export function screenSignature(screen: Element[]): string {
  const ctrls = controls(screen);
  if (ctrls.length === 0) return "(no-controls)";
  const parts: string[] = [];
  for (const el of ctrls) {
    const label = String(el.props.label ?? "");
    const dis = el.props.disabled ? ":disabled" : "";
    const sel = el.props.selected ? ":selected" : "";
    parts.push(`${el.type}:${label}${dis}${sel}`);
  }
  return parts.join("|");
}

/** Coarse IJON-style state-abstraction bucket for novelty tracking and Good-Turing coverage estimation. */
export function coarseStateBucket(simulation: Simulation, screen: Element[]): string {
  const ctrls = controls(screen)
    .filter((c) => !c.props.disabled)
    .map((c) => `${c.type}:${String(c.props.label ?? "")}`)
    .sort()
    .join(",");
  const flags: string[] = [simulation.online ? "on" : "off"];
  if (simulation.engine.syncStore) {
    const pending = simulation.engine.pendingCount;
    flags.push(pending === 0 ? "p0" : pending === 1 ? "p1" : "pN");
    flags.push(`r${Math.min(2, simulation.engine.syncStore.rejections.length)}`);
  }
  for (const [fname, state] of Object.entries(simulation.engine.state)) {
    if (!state || typeof state !== "object") continue;
    for (const [k, v] of Object.entries(state)) {
      if (typeof v === "boolean") flags.push(`${fname}.${k}=${v ? 1 : 0}`);
      else if (typeof v === "string") flags.push(`${fname}.${k}=${v.length === 0 ? "E" : v.length <= 12 ? v : "L"}`);
      else if (Array.isArray(v)) flags.push(`${fname}.${k}=${v.length === 0 ? "0" : v.length === 1 ? "1" : "N"}`);
      else if (v === null) flags.push(`${fname}.${k}=null`);
    }
  }
  return fastHash128(`${ctrls}#${flags.join(";")}`);
}
