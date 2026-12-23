// The difference between two versions of an executable.
//
// Adding a line to a program moves the machine code after it, which changes addresses all over the
// executable. General compressors treat every piece between two such changes as new. This describes the new
// executable as long stretches of the old one with a few bytes changed, which takes far less to say.
import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";

/** A stretch of the new executable that is mostly the same as a stretch of the old one. */
interface Match {
  from: number;
  to: number;
  length: number;
}

const BLOCK = 32;
const BLOCK_DISTANCE = 16;
const HASH_BITS = 22;
/** Shorter matches take more to describe than they save. */
const SHORTEST_MATCH = 16;
// A match goes on until the bytes that differ outweigh the bytes that are the same.
const DIFFERENCE_WEIGHT = 4;
const LARGEST_IMBALANCE = 64;

function hashBlock(view: DataView, at: number): number {
  let hash =
    Math.imul(view.getUint32(at, true), 0x9e3779b1) ^
    Math.imul(view.getUint32(at + 8, true), 0x85ebca6b) ^
    Math.imul(view.getUint32(at + 16, true), 0xc2b2ae35) ^
    view.getUint32(at + 24, true);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  return (hash ^ (hash >>> 13)) >>> (32 - HASH_BITS);
}

function isSameBlock(old: Uint8Array, from: number, next: Uint8Array, to: number): boolean {
  for (let i = 0; i < BLOCK; i++) if (old[from + i] !== next[to + i]) return false;
  return true;
}

function matchLength(old: Uint8Array, from: number, next: Uint8Array, to: number): number {
  const longest = Math.min(old.length - from, next.length - to);
  let length = 0;
  let imbalance = 0;
  for (let i = 0; i < longest; i++) {
    if (old[from + i] === next[to + i]) {
      if (imbalance > 0) imbalance--;
      length = i + 1;
    } else if ((imbalance += DIFFERENCE_WEIGHT) > LARGEST_IMBALANCE) {
      break;
    }
  }
  return length;
}

/** Finds matches in the order of the new executable. They don't overlap there. */
function findMatches(old: Uint8Array, next: Uint8Array): Match[] {
  const oldView = new DataView(old.buffer, old.byteOffset, old.length);
  const nextView = new DataView(next.buffer, next.byteOffset, next.length);
  const blocks = new Int32Array(1 << HASH_BITS).fill(-1);
  for (let at = 0; at + BLOCK <= old.length; at += BLOCK_DISTANCE) {
    const hash = hashBlock(oldView, at);
    if (blocks[hash] === -1) blocks[hash] = at;
  }

  const matches: Match[] = [];
  let end = 0;
  const add = (from: number, to: number) => {
    const length = matchLength(old, from, next, to);
    if (length < SHORTEST_MATCH) return;
    matches.push({ from, to, length });
    end = to + length;
  };
  add(0, 0);
  for (let to = end; to + BLOCK <= next.length; to = Math.max(to + 1, end)) {
    let from = blocks[hashBlock(nextView, to)]!;
    if (from === -1 || !isSameBlock(old, from, next, to)) continue;
    // Blocks are only known at some places in the old executable, so the match may have begun earlier.
    let start = to;
    while (start > end && from > 0 && old[from - 1] === next[start - 1]) {
      from--;
      start--;
    }
    add(from, start);
  }
  return matches;
}

/** Writes numbers so that small ones take one byte. */
class NumberWriter {
  private readonly bytes: number[] = [];

  write(value: number): void {
    while (value > 127) {
      this.bytes.push((value % 128) | 128);
      value = Math.floor(value / 128);
    }
    this.bytes.push(value);
  }

  finish(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

class NumberReader {
  private at = 0;

  constructor(private readonly bytes: Uint8Array) {}

  read(): number {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      if (scale > 2 ** 49) throw new Error("The update is damaged");
      const byte = this.bytes[this.at++];
      if (byte === undefined) throw new Error("The update is damaged");
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
  }
}

export function createDelta(old: Uint8Array, next: Uint8Array): Uint8Array {
  const matches = new NumberWriter();
  // For each byte that differs within a match, how far it is from the last one, and by how much it differs.
  const distances = new NumberWriter();
  const differences: number[] = [];
  // Everything outside of matches.
  const added: Uint8Array[] = [];

  let oldEnd = 0;
  let nextEnd = 0;
  for (const { from, to, length } of findMatches(old, next)) {
    let changes = 0;
    let last = 0;
    for (let i = 0; i < length; i++) {
      const difference = (next[to + i]! - old[from + i]!) & 0xff;
      if (difference === 0) continue;
      distances.write(i - last);
      differences.push(difference);
      last = i;
      changes++;
    }
    matches.write(to - nextEnd);
    const jump = from - oldEnd;
    matches.write(jump < 0 ? -jump * 2 - 1 : jump * 2);
    matches.write(length);
    matches.write(changes);
    added.push(next.subarray(nextEnd, to));
    oldEnd = from + length;
    nextEnd = to + length;
  }
  added.push(next.subarray(nextEnd));

  // Each part compresses best next to more of its own kind.
  const parts = [matches.finish(), distances.finish(), Uint8Array.from(differences), Buffer.concat(added)];
  const sizes = Uint32Array.from(parts, (part) => part.length);
  return zstdCompressSync(Buffer.concat([new Uint8Array(sizes.buffer), ...parts]), {
    params: { [constants.ZSTD_c_compressionLevel]: 19 },
  });
}

/** Rebuilds the new executable. The result of a damaged delta can be anything, so check it. */
export function applyDelta(old: Uint8Array, delta: Uint8Array, size: number): Uint8Array {
  // A damaged delta must not be able to fill the memory.
  const data = zstdDecompressSync(delta, { maxOutputLength: size * 2 + 1_000_000 });
  const parts = [];
  let start = 4 * Uint32Array.BYTES_PER_ELEMENT;
  if (data.length < start) throw new Error("The update is damaged");
  for (let i = 0; i < 4; i++) {
    const length = data.readUInt32LE(i * Uint32Array.BYTES_PER_ELEMENT);
    if (start + length > data.length) throw new Error("The update is damaged");
    parts.push(data.subarray(start, (start += length)));
  }
  const [matchBytes, distanceBytes, differences, added] = parts as [Buffer, Buffer, Buffer, Buffer];
  const matches = new NumberReader(matchBytes);
  const distances = new NumberReader(distanceBytes);

  const next = new Uint8Array(size);
  let oldEnd = 0;
  let nextEnd = 0;
  let addedEnd = 0;
  let differencesEnd = 0;
  while (true) {
    // Whatever is left over comes after the last match.
    const isLast = nextEnd + added.length - addedEnd >= size;
    const gap = isLast ? size - nextEnd : matches.read();
    if (gap < 0 || addedEnd + gap > added.length || nextEnd + gap > size) throw new Error("The update is damaged");
    next.set(added.subarray(addedEnd, (addedEnd += gap)), nextEnd);
    nextEnd += gap;
    if (isLast) return next;

    const jump = matches.read();
    const from = oldEnd + (jump % 2 === 1 ? -(jump + 1) / 2 : jump / 2);
    const length = matches.read();
    if (from < 0 || length < 0 || from + length > old.length || length > size - nextEnd) {
      throw new Error("The update is damaged");
    }
    next.set(old.subarray(from, from + length), nextEnd);
    let changed = nextEnd;
    for (let left = matches.read(); left > 0; left--) {
      changed += distances.read();
      if (changed >= nextEnd + length || differencesEnd >= differences.length) throw new Error("The update is damaged");
      next[changed]! += differences[differencesEnd++]!;
    }
    oldEnd = from + length;
    nextEnd += length;
  }
}
