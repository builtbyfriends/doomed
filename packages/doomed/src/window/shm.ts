// Zero-copy shared memory between the window process and the app process, backed by a sparse
// file in tmpdir() and mapped with MAP_SHARED. Because mmap returns page-aligned memory, Metal
// wraps it directly with newBufferWithBytesNoCopy (zero IPC copy, zero GPU memcpy, zero GC).
import { randomBytes } from "node:crypto";
import { closeSync, ftruncateSync, openSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dlopen, toArrayBuffer, type Pointer } from "bun:ffi";

export interface ShmInfo {
  path: string;
  slotBytes: number;
  slots: number;
}

export interface ShmAllocation {
  buffer: ArrayBuffer;
  byteOffset: number;
  byteLength: number;
  slot: number;
  gen: number;
}

/** 4 slots × 4 MB = 16 MB virtual address space (200k rects/frame); untouched pages use 0 RAM. */
const SLOTS = 4;
const SLOT_BYTES = 4 * 1024 * 1024;
/** Metal requires 256-byte buffer offset alignment on all macOS GPUs. */
const ALIGN = 256;
const align = (n: number) => (n + ALIGN - 1) & ~(ALIGN - 1);

// macOS / POSIX constants.
const PROT_RW = 3; // PROT_READ | PROT_WRITE
const MAP_SHARED = 1;
const MADV_FREE = 5;

const sys =
  process.platform === "darwin"
    ? dlopen("/usr/lib/libSystem.B.dylib", {
        mmap: { args: ["ptr", "u64", "i32", "i32", "i32", "i64"], returns: "ptr" },
        munmap: { args: ["ptr", "u64"], returns: "i32" },
        madvise: { args: ["ptr", "u64", "i32"], returns: "i32" },
      }).symbols
    : undefined;

const MAP_FAILED_SIGNED = -1n;
const MAP_FAILED_UNSIGNED = 0xffff_ffff_ffff_ffffn;

function mapFile(fd: number, totalBytes: number): { base: Pointer; buffer: ArrayBuffer } | undefined {
  if (!sys) return undefined;
  const ptr = sys.mmap(null, totalBytes, PROT_RW, MAP_SHARED, fd, 0);
  if (!ptr) return undefined;
  const addr = BigInt(ptr);
  if (addr === MAP_FAILED_SIGNED || addr === MAP_FAILED_UNSIGNED) return undefined;
  return { base: ptr as Pointer, buffer: toArrayBuffer(ptr as Pointer, 0, totalBytes) };
}

/** Window-side owner of the shared memory region. */
export class ShmHost {
  readonly info: ShmInfo;
  readonly base: Pointer;
  readonly totalBytes: number;
  readonly buffer: ArrayBuffer;
  private closed = false;

  private constructor(path: string, base: Pointer, buffer: ArrayBuffer, slotBytes: number, slots: number) {
    this.info = { path, slotBytes, slots };
    this.base = base;
    this.buffer = buffer;
    this.totalBytes = slotBytes * slots;
    process.on("exit", () => this.close());
  }

  static create(): ShmHost | undefined {
    if (!sys) return undefined;
    const totalBytes = SLOTS * SLOT_BYTES;
    const path = join(tmpdir(), `doomed-shm-${process.pid}-${randomBytes(8).toString("hex")}`);
    let fd = -1;
    try {
      fd = openSync(path, "wx+", 0o600);
      ftruncateSync(fd, totalBytes);
      const mapped = mapFile(fd, totalBytes);
      closeSync(fd);
      fd = -1;
      if (!mapped) {
        try { unlinkSync(path); } catch {}
        return undefined;
      }
      return new ShmHost(path, mapped.base, mapped.buffer, SLOT_BYTES, SLOTS);
    } catch {
      if (fd !== -1) try { closeSync(fd); } catch {}
      try { unlinkSync(path); } catch {}
      return undefined;
    }
  }

  slice(offset: number, length: number): Uint8Array {
    return new Uint8Array(this.buffer, offset, length);
  }

  /** Advises the OS that unused physical RAM pages may be reclaimed on idle without truncating the live mmap file. */
  adviseFree(): void {
    if (this.closed) return;
    if (sys) sys.madvise(this.base, this.totalBytes, MADV_FREE);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (sys) sys.munmap(this.base, this.totalBytes);
    try { unlinkSync(this.info.path); } catch {}
  }
}

/** App-side frame allocator writing directly into the shared memory ring. */
export class ShmWriter {
  private readonly base: Pointer;
  private readonly buffer: ArrayBuffer;
  private readonly slotBytes: number;
  private readonly slots: number;
  private nextSlot = 0;
  private activeSlot = -1;
  private cursor = 0;
  private gen = 0;
  private closed = false;

  private constructor(base: Pointer, buffer: ArrayBuffer, slotBytes: number, slots: number) {
    this.base = base;
    this.buffer = buffer;
    this.slotBytes = slotBytes;
    this.slots = slots;
  }

  static open(info: ShmInfo): ShmWriter | undefined {
    if (!sys) return undefined;
    let fd = -1;
    try {
      fd = openSync(info.path, "r+");
      const mapped = mapFile(fd, info.slotBytes * info.slots);
      closeSync(fd);
      fd = -1;
      if (!mapped) return undefined;
      return new ShmWriter(mapped.base, mapped.buffer, info.slotBytes, info.slots);
    } catch {
      if (fd !== -1) try { closeSync(fd); } catch {}
      return undefined;
    }
  }

  /** Selects a free slot not pinned by the currently shown frame or previous frame. */
  beginFrame(pinned: ReadonlySet<number>): void {
    this.activeSlot = -1;
    this.cursor = 0;
    for (let tried = 0; tried < this.slots; tried++) {
      const candidate = (this.nextSlot + tried) % this.slots;
      if (!pinned.has(candidate)) {
        this.activeSlot = candidate;
        this.nextSlot = (candidate + 1) % this.slots;
        return;
      }
    }
  }

  endFrame(): void {
    this.activeSlot = -1;
  }

  /** Reserves 256-byte aligned space inside the active frame slot, or undefined if full/inactive. */
  alloc(bytes: number): ShmAllocation | undefined {
    if (this.activeSlot < 0 || bytes <= 0) return undefined;
    const aligned = align(this.cursor);
    if (aligned + bytes > this.slotBytes) return undefined;
    const byteOffset = this.activeSlot * this.slotBytes + aligned;
    this.cursor = aligned + bytes;
    return { buffer: this.buffer, byteOffset, byteLength: bytes, slot: this.activeSlot, gen: ++this.gen };
  }

  /** Reads back a byte slice from the shared memory ring (e.g. for headless/IPC `drive shot` snapshots). */
  slice(offset: number, length: number): Uint8Array {
    return new Uint8Array(this.buffer, offset, length);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (sys) sys.munmap(this.base, this.slotBytes * this.slots);
  }
}

/** Active app-process shared memory writer, set by `program.ts` when running under a macOS window. */
let activeWriter: ShmWriter | undefined;
export const setShmWriter = (writer: ShmWriter | undefined): void => void (activeWriter = writer);
export const getShmWriter = (): ShmWriter | undefined => activeWriter;
