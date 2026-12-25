// Zero-allocation O(1) bitset lookup & dev evaluation counter table for feature flags.
// Stores enabled bits, resolution source codes, touched-flag bits, and dev hit counters
// in dense flat typed arrays indexed by numeric slot ID (0..N-1).
import { FLAG_INDEX, FLAG_KEYS, type FlagKey } from "./registry";
import type { FlagSource, FlagState } from "./resolve";

const SOURCE_TO_CODE: Record<FlagSource, number> = {
  default: 0,
  config: 1,
  env: 2,
};

const CODE_TO_SOURCE: readonly FlagSource[] = ["default", "config", "env"];

export interface FlagUsageEntry {
  readonly key: FlagKey;
  readonly slot: number;
  readonly enabled: boolean;
  readonly source: FlagSource;
  readonly hits: number;
  readonly trueHits: number;
  readonly falseHits: number;
  readonly lastSeq: number;
}

export interface PersistedFlagUsage {
  readonly version: 1;
  readonly updatedAt: string;
  readonly counts: Partial<Record<FlagKey, { hits: number; trueHits: number; falseHits: number }>>;
}

/**
 * Compact, cache-friendly bitset + typed-array table for hot-path flag checks and dev usage tracking.
 *
 * - Checking a flag is one bitmask read (`(enabledMask[slot >>> 5] & (1 << (slot & 31))) !== 0`).
 * - In dev builds (`countDevUses === true`), every check increments dense `Uint32Array` counters
 *   and marks the slot's bit in `touchedMask` with zero heap allocations.
 * - Reading touched usage uses `word & -word` / `Math.clz32` bit-scanning so untouched flags cost zero work.
 */
export class FlagFastTable {
  readonly size: number;
  readonly words: number;
  /** 1 bit per flag: current enabled state. */
  readonly enabledMask: Uint32Array;
  /** 1 bit per flag: whether this flag has been evaluated at least once in dev since last reset. */
  readonly touchedMask: Uint32Array;
  /** Encoded FlagSource per slot (`0=default`, `1=config`, `2=env`). */
  readonly sourceCodes: Uint8Array;
  /** Total dev evaluations per slot. */
  readonly devHits: Uint32Array;
  /** Dev evaluations that returned `true` per slot. */
  readonly devTrueHits: Uint32Array;
  /** Dev evaluations that returned `false` per slot. */
  readonly devFalseHits: Uint32Array;
  /** Monotonic sequence counter recorded on the latest dev evaluation per slot. */
  readonly lastSeq: Uint32Array;

  private seq = 0;
  private countDevUses: boolean;
  private readonly keyToSlot: ReadonlyMap<string, number>;

  constructor(initial?: Record<FlagKey, FlagState>, countDevUses = false) {
    this.size = FLAG_KEYS.length;
    this.words = Math.max(1, (this.size + 31) >>> 5);
    this.enabledMask = new Uint32Array(this.words);
    this.touchedMask = new Uint32Array(this.words);
    this.sourceCodes = new Uint8Array(this.size);
    this.devHits = new Uint32Array(this.size);
    this.devTrueHits = new Uint32Array(this.size);
    this.devFalseHits = new Uint32Array(this.size);
    this.lastSeq = new Uint32Array(this.size);
    this.countDevUses = countDevUses;

    const map = new Map<string, number>();
    for (let i = 0; i < FLAG_KEYS.length; i++) {
      map.set(FLAG_KEYS[i]!, i);
    }
    this.keyToSlot = map;
    if (initial) this.apply(initial, { countDevUses });
  }

  /** Whether dev usage counting is currently active. */
  isCounting(): boolean {
    return this.countDevUses;
  }

  /** Enables or disables dev usage counting without clearing accumulated counts. */
  setCounting(active: boolean): void {
    this.countDevUses = active;
  }

  /** Resolves a flag key to its dense integer slot index (`-1` if unknown). */
  slotOf(key: FlagKey): number {
    return FLAG_INDEX[key] ?? this.keyToSlot.get(key) ?? -1;
  }

  /**
   * Applies a newly resolved flag map in place and returns the keys whose enabled bit flipped
   * (computed via bitwise XOR across `enabledMask` words).
   */
  apply(resolved: Record<FlagKey, FlagState>, options?: { readonly countDevUses?: boolean }): FlagKey[] {
    if (options?.countDevUses !== undefined) this.countDevUses = options.countDevUses;
    const prev = new Uint32Array(this.enabledMask);
    this.enabledMask.fill(0);

    for (let slot = 0; slot < this.size; slot++) {
      const key = FLAG_KEYS[slot]!;
      const st = resolved[key];
      if (st.enabled) {
        this.enabledMask[slot >>> 5]! |= 1 << (slot & 31);
      }
      this.sourceCodes[slot] = SOURCE_TO_CODE[st.source];
    }

    const changed: FlagKey[] = [];
    for (let w = 0; w < this.words; w++) {
      let diff = (prev[w]! ^ this.enabledMask[w]!) >>> 0;
      while (diff !== 0) {
        const lsb = (diff & -diff) >>> 0;
        const bit = 31 - Math.clz32(lsb);
        const slot = (w << 5) + bit;
        if (slot < this.size) changed.push(FLAG_KEYS[slot]!);
        diff ^= lsb;
      }
    }
    return changed;
  }

  /** O(1) bitmask read by integer slot, incrementing dev counters when counting is active. */
  checkSlot(slot: number): boolean {
    if (slot < 0 || slot >= this.size) return false;
    const wordIndex = slot >>> 5;
    const bit = 1 << (slot & 31);
    const enabled = (this.enabledMask[wordIndex]! & bit) !== 0;
    if (this.countDevUses) {
      this.touchedMask[wordIndex]! |= bit;
      this.devHits[slot] = (this.devHits[slot]! + 1) >>> 0;
      if (enabled) {
        this.devTrueHits[slot] = (this.devTrueHits[slot]! + 1) >>> 0;
      } else {
        this.devFalseHits[slot] = (this.devFalseHits[slot]! + 1) >>> 0;
      }
      this.lastSeq[slot] = ++this.seq >>> 0;
    }
    return enabled;
  }

  /** O(1) bitmask read by flag key, incrementing dev counters when counting is active. */
  check(key: FlagKey): boolean {
    return this.checkSlot(FLAG_INDEX[key]);
  }

  /** Non-counting peek of a flag's resolved state (used for inspection and diagnostics). */
  peek(key: FlagKey): FlagState {
    const slot = FLAG_INDEX[key];
    const enabled = (this.enabledMask[slot >>> 5]! & (1 << (slot & 31))) !== 0;
    const source = CODE_TO_SOURCE[this.sourceCodes[slot] ?? 0] ?? "default";
    return { enabled, source };
  }

  /** Returns the full resolved state record without incrementing usage counters. */
  snapshotStates(): Record<FlagKey, FlagState> {
    const out = {} as Record<FlagKey, FlagState>;
    for (let slot = 0; slot < this.size; slot++) {
      const key = FLAG_KEYS[slot]!;
      const enabled = (this.enabledMask[slot >>> 5]! & (1 << (slot & 31))) !== 0;
      const source = CODE_TO_SOURCE[this.sourceCodes[slot] ?? 0] ?? "default";
      out[key] = { enabled, source };
    }
    return out;
  }

  /** Returns usage metrics for every registered flag. */
  snapshotUsage(): FlagUsageEntry[] {
    const out: FlagUsageEntry[] = [];
    for (let slot = 0; slot < this.size; slot++) {
      out.push(this.entryAt(slot));
    }
    return out;
  }

  /** Uses bit-scanning over `touchedMask` to return only flags evaluated at least once in dev. */
  touchedUsage(): FlagUsageEntry[] {
    const out: FlagUsageEntry[] = [];
    for (let w = 0; w < this.words; w++) {
      let word = this.touchedMask[w]! >>> 0;
      while (word !== 0) {
        const lsb = (word & -word) >>> 0;
        const bit = 31 - Math.clz32(lsb);
        const slot = (w << 5) + bit;
        if (slot < this.size) out.push(this.entryAt(slot));
        word ^= lsb;
      }
    }
    return out;
  }

  /** Clears all accumulated dev usage counters and resets the touched bitset. */
  resetUsage(): void {
    this.touchedMask.fill(0);
    this.devHits.fill(0);
    this.devTrueHits.fill(0);
    this.devFalseHits.fill(0);
    this.lastSeq.fill(0);
    this.seq = 0;
  }

  /** Exports touched dev usage counters into a compact JSON-serializable payload. */
  exportUsage(now = new Date().toISOString()): PersistedFlagUsage {
    const counts: Partial<Record<FlagKey, { hits: number; trueHits: number; falseHits: number }>> = {};
    for (const entry of this.touchedUsage()) {
      counts[entry.key] = {
        hits: entry.hits,
        trueHits: entry.trueHits,
        falseHits: entry.falseHits,
      };
    }
    return { version: 1, updatedAt: now, counts };
  }

  /** Merges previously persisted dev usage counts into this table's typed arrays. */
  mergeUsage(persisted: PersistedFlagUsage): void {
    for (const [key, data] of Object.entries(persisted.counts) as [
      FlagKey,
      { hits: number; trueHits: number; falseHits: number } | undefined,
    ][]) {
      if (!data) continue;
      const slot = this.keyToSlot.get(key);
      if (slot === undefined) continue;
      if (data.hits <= 0) continue;
      this.touchedMask[slot >>> 5]! |= 1 << (slot & 31);
      this.devHits[slot] = (this.devHits[slot]! + data.hits) >>> 0;
      this.devTrueHits[slot] = (this.devTrueHits[slot]! + data.trueHits) >>> 0;
      this.devFalseHits[slot] = (this.devFalseHits[slot]! + data.falseHits) >>> 0;
    }
  }

  private entryAt(slot: number): FlagUsageEntry {
    const key = FLAG_KEYS[slot]!;
    const enabled = (this.enabledMask[slot >>> 5]! & (1 << (slot & 31))) !== 0;
    const source = CODE_TO_SOURCE[this.sourceCodes[slot] ?? 0] ?? "default";
    return {
      key,
      slot,
      enabled,
      source,
      hits: this.devHits[slot]!,
      trueHits: this.devTrueHits[slot]!,
      falseHits: this.devFalseHits[slot]!,
      lastSeq: this.lastSeq[slot]!,
    };
  }
}
