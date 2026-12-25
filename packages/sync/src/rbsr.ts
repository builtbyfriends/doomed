// Deterministic Range-Based Set Reconciliation (RBSR / Negentropy-style) for zero-clear cold recovery.
// Zero `bun:*` or `node:*` imports so it runs identically in desktop Bun, browsers, and Cloudflare Workers.
import type {
  PatchOp,
  RbsrClientMessage,
  RbsrClientRange,
  RbsrItemHash,
  RbsrRangeRequest,
  RbsrServerMessage,
} from "@doomed/protocol/sync";

export const RBSR_ZERO_FP = "00000000000000000000000000000000";
export const RBSR_DEFAULT_LEAF_LIMIT = 16;
export const RBSR_DEFAULT_BRANCH_FACTOR = 8;
export const RBSR_MAX_ROUNDS = 10;

const H0 = 0x811c9dc5;
const H1 = 0x9e3779b1;
const H2 = 0x85ebca77;
const H3 = 0xc2b2ae3d;

function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

const hex8 = (n: number): string => (n >>> 0).toString(16).padStart(8, "0");

/** Computes a deterministic 128-bit hex fingerprint for one `(collection, id, row)` record using fast 32-bit `Math.imul`. */
export function fingerprintRecord(collection: string, id: string, row: Record<string, any>): string {
  const payload = `${collection}\0${id}\0${canonicalJson(row)}`;
  let a = H0;
  let b = H1;
  let c = H2;
  let d = H3;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    a = Math.imul(a ^ ch, 0x01000193);
    b = Math.imul(b ^ (ch + i), 0x85ebca6b);
    c = Math.imul(c ^ (ch ^ (i << 3)), 0xc2b2ae35);
    d = Math.imul(d ^ (ch + 0x9e37), 0x27d4eb2f);
  }
  return `${hex8(fmix32(a))}${hex8(fmix32(b ^ a))}${hex8(fmix32(c ^ b))}${hex8(fmix32(d ^ c))}`;
}

/** Order-independent XOR combination of two 128-bit hex fingerprints. */
export function xorFingerprint(a: string, b: string): string {
  if (a === RBSR_ZERO_FP) return b;
  if (b === RBSR_ZERO_FP) return a;
  let out = "";
  for (let i = 0; i < 32; i += 8) {
    out += hex8(parseInt(a.slice(i, i + 8), 16) ^ parseInt(b.slice(i, i + 8), 16));
  }
  return out;
}

/** Lexicographically ordered canonical record key (`"${collection}\0${id}"`). */
export function rbsrKey(collection: string, id: string): string {
  return `${collection}\0${id}`;
}

/** Splits a canonical RBSR key back into `{ collection, id }`. */
export function splitRbsrKey(key: string): { collection: string; id: string } | null {
  const sep = key.indexOf("\0");
  if (sep <= 0) return null;
  return { collection: key.slice(0, sep), id: key.slice(sep + 1) };
}

/** Deterministic UTF-16 code-unit comparison (identical across JS engines, Postgres, and SQLite). */
export function compareRbsrKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Deterministic sorted-key JSON serialization so Postgres `jsonb` and JS objects hash identically. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    let out = "[";
    for (let i = 0; i < value.length; i++) {
      if (i > 0) out += ",";
      const v = value[i];
      out += v === undefined ? "null" : canonicalJson(v);
    }
    return `${out}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort(compareRbsrKeys);
  let out = "{";
  let first = true;
  for (const k of keys) {
    const v = obj[k];
    if (v === undefined) continue;
    if (!first) out += ",";
    first = false;
    out += `${JSON.stringify(k)}:${canonicalJson(v)}`;
  }
  return `${out}}`;
}

export interface RbsrEntry {
  key: string;
  collection: string;
  id: string;
  fp: string;
}

export interface RbsrServerEntry extends RbsrEntry {
  row: Record<string, any>;
}

/** Binary search: first index `i` where `entries[i].key >= target`. */
function lowerBound(entries: readonly { key: string }[], target: string): number {
  let lo = 0;
  let hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (entries[mid]!.key < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function sliceBounds(entries: readonly { key: string }[], lo: string, hi: string | null): [number, number] {
  const start = lo === "" ? 0 : lowerBound(entries, lo);
  const end = hi === null ? entries.length : lowerBound(entries, hi);
  return [start, Math.max(start, end)];
}

function rangeFingerprint(entries: readonly { fp: string }[], start: number, end: number): string {
  let w0 = 0;
  let w1 = 0;
  let w2 = 0;
  let w3 = 0;
  for (let i = start; i < end; i++) {
    const fp = entries[i]!.fp;
    w0 ^= parseInt(fp.slice(0, 8), 16);
    w1 ^= parseInt(fp.slice(8, 16), 16);
    w2 ^= parseInt(fp.slice(16, 24), 16);
    w3 ^= parseInt(fp.slice(24, 32), 16);
  }
  return `${hex8(w0)}${hex8(w1)}${hex8(w2)}${hex8(w3)}`;
}

/** Builds a client RBSR message answering either root `[""..null)` or server-requested sub-ranges. */
export function buildRbsrClientMessage(
  sortedEntries: readonly RbsrEntry[],
  requests?: readonly RbsrRangeRequest[],
  round = 0,
  baseVersion?: number,
): RbsrClientMessage {
  const activeRequests: readonly RbsrRangeRequest[] =
    requests && requests.length > 0 ? requests : [{ lo: "", hi: null, mode: "fingerprint" }];
  const ranges: RbsrClientRange[] = [];

  for (const req of activeRequests) {
    const [start, end] = sliceBounds(sortedEntries, req.lo, req.hi);
    const count = end - start;
    const fp = rangeFingerprint(sortedEntries, start, end);
    if (req.mode === "items") {
      const items: RbsrItemHash[] = [];
      for (let i = start; i < end; i++) {
        const e = sortedEntries[i]!;
        items.push({ key: e.key, fp: e.fp });
      }
      ranges.push({ lo: req.lo, hi: req.hi, count, fp, items });
    } else {
      ranges.push({ lo: req.lo, hi: req.hi, count, fp });
    }
  }

  return {
    round,
    ...(baseVersion !== undefined && { baseVersion }),
    ranges,
  };
}

export interface RbsrServerStepOptions {
  leafLimit?: number;
  branchFactor?: number;
  maxRounds?: number;
}

export interface RbsrServerStepResult {
  /** True when the client set matches the server set (after applying `patch`). */
  done: boolean;
  /** True if reconciliation exceeded `maxRounds` and caller should fall back to full `{ op: "clear" }`. */
  fallbackToClear: boolean;
  patch: PatchOp[];
  reconcile: RbsrServerMessage;
}

/**
 * Evaluates one server-side RBSR round against sorted visible server records.
 * Emits minimal `{ op: "put" }` and `{ op: "del" }` patches for matched/leaf ranges and bisects only
 * mismatching large ranges into `branchFactor` sub-ranges.
 */
export function reconcileRbsrServerStep(
  sortedServer: readonly RbsrServerEntry[],
  clientMsg: RbsrClientMessage,
  currentVersion: number,
  options: RbsrServerStepOptions = {},
): RbsrServerStepResult {
  const leafLimit = Math.max(2, options.leafLimit ?? RBSR_DEFAULT_LEAF_LIMIT);
  const branchFactor = Math.max(2, options.branchFactor ?? RBSR_DEFAULT_BRANCH_FACTOR);
  const maxRounds = Math.max(2, options.maxRounds ?? RBSR_MAX_ROUNDS);
  const round = clientMsg.round ?? 0;
  const baseVersion = clientMsg.baseVersion ?? currentVersion;

  if (round >= maxRounds) {
    return {
      done: false,
      fallbackToClear: true,
      patch: [],
      reconcile: { done: false, round: round + 1, baseVersion: currentVersion, skippedItems: 0, totalItems: sortedServer.length },
    };
  }

  const patch: PatchOp[] = [];
  const nextRanges: RbsrRangeRequest[] = [];
  let skippedItems = 0;

  for (const cr of clientMsg.ranges) {
    const [start, end] = sliceBounds(sortedServer, cr.lo, cr.hi);
    const serverCount = end - start;
    const serverFp = rangeFingerprint(sortedServer, start, end);

    // 1. Exact range match -> 0 rows transmitted!
    if (serverCount === cr.count && serverFp === cr.fp) {
      skippedItems += serverCount;
      continue;
    }

    // 2. Client has zero items in this range -> stream all server rows directly.
    if (cr.count === 0) {
      for (let i = start; i < end; i++) {
        const entry = sortedServer[i]!;
        patch.push({ op: "put", collection: entry.collection, value: entry.row });
      }
      continue;
    }

    // 3. Client already sent explicit `(key, fp)` leaf items -> compute exact minimal diff!
    if (cr.items) {
      const clientMap = new Map<string, string>();
      for (const item of cr.items) clientMap.set(item.key, item.fp);
      for (let i = start; i < end; i++) {
        const entry = sortedServer[i]!;
        const clientFp = clientMap.get(entry.key);
        if (clientFp === entry.fp) {
          skippedItems++;
        } else {
          patch.push({ op: "put", collection: entry.collection, value: entry.row });
        }
        clientMap.delete(entry.key);
      }
      for (const extraKey of clientMap.keys()) {
        const parsed = splitRbsrKey(extraKey);
        if (parsed) patch.push({ op: "del", collection: parsed.collection, id: parsed.id });
      }
      continue;
    }

    // 4. Small server range (or empty server range with stale client rows) -> ask client for exact leaf items.
    if (serverCount <= leafLimit) {
      nextRanges.push({ lo: cr.lo, hi: cr.hi, mode: "items" });
      continue;
    }

    // 5. Large mismatching range -> split into up to `branchFactor` sub-ranges using server keys as pivots.
    const parts = Math.min(branchFactor, serverCount);
    const step = serverCount / parts;
    for (let p = 0; p < parts; p++) {
      const subStart = start + Math.floor(p * step);
      const subEnd = p === parts - 1 ? end : start + Math.floor((p + 1) * step);
      const subLo = p === 0 ? cr.lo : sortedServer[subStart]!.key;
      const subHi = p === parts - 1 ? cr.hi : sortedServer[subEnd]!.key;
      if (subHi !== null && subLo >= subHi) continue;
      const subCount = subEnd - subStart;
      nextRanges.push({
        lo: subLo,
        hi: subHi,
        mode: subCount <= leafLimit ? "items" : "fingerprint",
      });
    }
  }

  // If all ranges resolved cleanly, check whether concurrent server mutations occurred mid-RBSR.
  // When `currentVersion !== baseVersion`, schedule one lightweight root verification round to catch
  // any write or ACL flip that touched an earlier range.
  if (nextRanges.length === 0 && currentVersion !== baseVersion) {
    return {
      done: false,
      fallbackToClear: false,
      patch,
      reconcile: {
        done: false,
        round: round + 1,
        baseVersion: currentVersion,
        ranges: [{ lo: "", hi: null, mode: "fingerprint" }],
        skippedItems,
        totalItems: sortedServer.length,
      },
    };
  }

  const done = nextRanges.length === 0;
  return {
    done,
    fallbackToClear: false,
    patch,
    reconcile: {
      done,
      round: round + 1,
      baseVersion,
      ...(nextRanges.length > 0 && { ranges: nextRanges }),
      skippedItems,
      totalItems: sortedServer.length,
    },
  };
}
