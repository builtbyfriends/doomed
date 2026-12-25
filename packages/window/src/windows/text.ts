// Measures text with DirectWrite, and makes the fonts that the window draws with.
import { CFunction, dlopen, JSCallback, ptr, read, toArrayBuffer, type Pointer } from "bun:ffi";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FontFiles, Fonts } from "@doomed/protocol/tokens";
import { fontFile, type Bold } from "../text";

const IID_IDWriteFactory = new Uint8Array([0x5a, 0xee, 0x59, 0xb8, 0x38, 0xd8, 0x5b, 0x4b, 0xa2, 0xe8, 0x1a, 0xdc, 0x7d, 0x93, 0xdb, 0x48]);
const OK = 0;
const NO_WRAP = 1; // DWRITE_WORD_WRAPPING_NO_WRAP
const NORMAL_STRETCH = 5; // DWRITE_FONT_STRETCH_NORMAL
const [NORMAL_STYLE, ITALIC_STYLE] = [0, 2]; // DWRITE_FONT_STYLE
const [REGULAR, MEDIUM, SEMIBOLD, BOLD] = [400, 500, 600, 700];
const NO_LIMIT = 1e6;
const SYSTEM_FONTS = { sans: "Segoe UI", mono: "Consolas", serif: "Georgia" };

export const wideString = (text: string) => Buffer.from(`${text}\0`, "utf16le");

type ArgType = "ptr" | "u32" | "i32" | "u64" | "f32";
/** By address and types, because Windows can use one address for two methods that do the same. */
const functions = new Map<string, (...params: any[]) => any>();

/** The method at index `slot` of a COM object. Its first argument is the object. */
export function comMethod<Ret extends "void" | "u32" | "i32">(
  object: Pointer,
  slot: number,
  args: readonly ArgType[],
  returns: Ret,
): { call: (...params: any[]) => Ret extends "void" ? void : number } {
  const address = read.ptr(read.ptr(object, 0) as Pointer, slot * 8);
  const key = `${address} ${args} ${returns}`;
  let call = functions.get(key);
  if (!call) functions.set(key, (call = CFunction({ ptr: address as Pointer, args: ["ptr", ...args] as any, returns }) as unknown as (...params: any[]) => any));
  return { call };
}

export const release = (object: Pointer): void => void comMethod(object, 2, [], "u32").call(object);

/** Calls a method whose last argument is where the new object goes. */
export function make(object: Pointer, slot: number, args: readonly ArgType[], ...params: any[]): Pointer {
  const out = new BigUint64Array(1);
  const result = comMethod(object, slot, [...args, "ptr"], "u32").call(object, ...params, ptr(out));
  if (result !== OK || !out[0]) throw new Error(`Windows failed (0x${(result >>> 0).toString(16)})`);
  return Number(out[0]) as Pointer;
}

let factory: Pointer | undefined;

function directWrite(): Pointer {
  if (factory) return factory;
  const { symbols } = dlopen("dwrite.dll", { DWriteCreateFactory: { args: ["u32", "ptr", "ptr"], returns: "u32" } });
  const out = new BigUint64Array(1);
  if (symbols.DWriteCreateFactory(0, ptr(IID_IDWriteFactory), ptr(out)) !== OK || !out[0]) throw new Error("DirectWrite doesn't start");
  return (factory = Number(out[0]) as Pointer);
}

// DirectWrite asks an object of the app for the font files, one after the other.

/** Windows keeps the addresses of these, so they stay for as long as the process. */
const kept: unknown[] = [];

/** A COM object whose methods are in TypeScript. It's never freed, so it doesn't count who uses it. */
function comObject(methods: { args: ArgType[]; run: (...params: any[]) => number }[]): Pointer {
  const callbacks = [
    { args: ["ptr", "ptr"] as ArgType[], run: (self: number, _id: number, out: Pointer) => writePointer(out, self) },
    { args: [], run: () => 1 },
    { args: [], run: () => 1 },
    ...methods,
  ].map(({ args, run }) => new JSCallback(run as any, { args: ["ptr", ...args] as any, returns: "u32" }));
  const table = new BigUint64Array(callbacks.map(({ ptr }) => BigInt(ptr!)));
  const object = new BigUint64Array([BigInt(ptr(table))]);
  kept.push(callbacks, table, object);
  return ptr(object);
}

function writePointer(to: Pointer, value: number): number {
  new BigUint64Array(toArrayBuffer(to, 0, 8))[0] = BigInt(value);
  return OK;
}

const fontPaths: string[] = [];
let loader: Pointer | undefined;

/** Finds the font file whose number in `fontPaths` is the key. */
function fontLoader(): Pointer {
  if (loader) return loader;
  let path = "";
  let position = -1;
  const files = comObject([
    { args: ["ptr"], run: (_self: number, hasCurrent: Pointer) => ((new Int32Array(toArrayBuffer(hasCurrent, 0, 4))[0] = ++position === 0 ? 1 : 0), OK) },
    { args: ["ptr"], run: (_self: number, out: Pointer) => writePointer(out, make(directWrite(), 7, ["ptr", "ptr"], ptr(wideString(path)), null)) },
  ]);
  loader = comObject([
    {
      args: ["ptr", "ptr", "u32", "ptr"],
      run: (_self: number, _factory: number, key: Pointer, _size: number, out: Pointer) => {
        [path, position] = [fontPaths[read.u32(key, 0)]!, -1];
        return writePointer(out, files);
      },
    },
  ]);
  if (comMethod(directWrite(), 5, ["ptr"], "u32").call(directWrite(), loader) !== OK) throw new Error("DirectWrite doesn't take the app's fonts");
  return loader;
}

let folder: string | undefined;

function savedFont(url: string): string {
  if (!folder) {
    const own = (folder = mkdtempSync(join(tmpdir(), "doomed-fonts-")));
    process.on("exit", () => {
      try {
        rmSync(own, { recursive: true, force: true });
      } catch {
        // Windows still reads a font. It cleans this folder up itself.
      }
    });
  }
  const path = join(folder, `${fontPaths.length}.${url.startsWith("data:font/otf") ? "otf" : "ttf"}`);
  writeFileSync(path, Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
  return path;
}

interface Family {
  name: string;
  /** Where Windows finds it, or null for the fonts of the computer. */
  collection: Pointer | null;
  path?: string;
}

const families = new Map<string, Family>();

/** Each file is a family of its own, so that Windows can't take another face than the one that is asked for. */
function familyOf(url: string): Family {
  let family = families.get(url);
  if (family) return family;
  const path = savedFont(url);
  fontPaths.push(path);
  const key = new Uint32Array([fontPaths.length - 1]);
  const collection = make(directWrite(), 4, ["ptr", "ptr", "u32"], fontLoader(), ptr(key), 4);
  if (comMethod(collection, 3, [], "u32").call(collection) === 0) throw new Error("Windows can't read a font of design.fonts");
  const first = make(collection, 4, ["u32"], 0);
  const names = make(first, 6, []);
  const length = new Uint32Array(1);
  comMethod(names, 7, ["u32", "ptr"], "u32").call(names, 0, ptr(length));
  const name = Buffer.alloc((length[0]! + 1) * 2);
  comMethod(names, 8, ["u32", "ptr", "u32"], "u32").call(names, 0, ptr(name), length[0]! + 1);
  release(names);
  release(first);
  families.set(url, (family = { name: name.toString("utf16le", 0, length[0]! * 2), collection, path }));
  return family;
}

let appFonts: Fonts = {};
let appFontsKey = "{}";

/** The app's own fonts, as `data:` URLs. Returns whether they are others than before. */
export function useFonts(fonts: Fonts = {}): boolean {
  const key = JSON.stringify(fonts);
  if (key === appFontsKey) return false;
  [appFonts, appFontsKey] = [fonts, key];
  for (const format of formats.values()) release(format);
  formats.clear();
  lines.clear();
  drawn.clear();
  return true;
}

export interface Face extends Family {
  weight: number;
  /** The weight for GDI, which finds the files of one family by it. */
  gdiWeight: number;
  /** Windows leans the letters of a font that has no italic. */
  italic: boolean;
}

/** What Windows needs to find the font of a text. */
export function faceOf(bold: Bold, mono = false, serif = false, italic = false): Face {
  const kind = serif ? "serif" : mono ? "mono" : "sans";
  const files: FontFiles | undefined = appFonts[kind];
  if (!files) return { name: SYSTEM_FONTS[kind], collection: null, weight: bold ? SEMIBOLD : REGULAR, gdiWeight: bold ? SEMIBOLD : REGULAR, italic };
  const { file, leans } = fontFile(files, bold, italic);
  return { ...familyOf(file), weight: REGULAR, gdiWeight: file === files.medium ? MEDIUM : bold && files.bold ? BOLD : REGULAR, italic: leans };
}

const formats = new Map<string, Pointer>();

/** An `IDWriteTextFormat`. A line of text stays one line. */
export function textFormat(size: number, bold: Bold, mono = false, serif = false, italic = false): Pointer {
  const key = `${size} ${bold} ${mono} ${serif} ${italic}`;
  let format = formats.get(key);
  if (!format) {
    const face = faceOf(bold, mono, serif, italic);
    format = make(
      directWrite(),
      15,
      ["ptr", "ptr", "u32", "u32", "u32", "f32", "ptr"],
      ptr(wideString(face.name)),
      face.collection,
      face.weight,
      face.italic ? ITALIC_STYLE : NORMAL_STYLE,
      NORMAL_STRETCH,
      size,
      ptr(wideString("en-us")),
    );
    comMethod(format, 5, ["u32"], "u32").call(format, NO_WRAP);
    formats.set(key, format);
  }
  return format;
}

type Style = [size: number, bold: Bold, mono?: boolean, serif?: boolean, italic?: boolean];

function withLayout<T>(text: string, style: Style, use: (layout: Pointer) => T): T {
  const layout = make(directWrite(), 18, ["ptr", "u32", "ptr", "f32", "f32"], ptr(wideString(text)), text.length, textFormat(...style), NO_LIMIT, NO_LIMIT);
  try {
    return use(layout);
  } finally {
    release(layout);
  }
}

const metrics = new Float32Array(9);

/** The width of the widest line. */
export const textWidth = (text: string, ...style: Style): number =>
  withLayout(text, style, (layout) => {
    comMethod(layout, 60, ["ptr"], "u32").call(layout, ptr(metrics));
    return metrics[3]!;
  });

/** How far each UTF-16 unit of a text moves the next one. Units that make one letter together share its width. */
const measureAdvances = (text: string, ...style: Style): Float32Array =>
  withLayout(text, style, (layout) => {
    // DWRITE_CLUSTER_METRICS: the width (f32), the number of units (u16) and flags (u16).
    const clusters = Buffer.alloc(8 * text.length);
    if (text) comMethod(layout, 62, ["ptr", "u32", "ptr"], "u32").call(layout, ptr(clusters), text.length, ptr(count));
    const advances = new Float32Array(text.length);
    for (let i = 0, start = 0; i < count[0]! && start < text.length; i++) {
      const units = clusters.readUInt16LE(8 * i + 4);
      advances.fill(clusters.readFloatLE(8 * i) / units, start, start + units);
      start += units;
    }
    return advances;
  });

/** How far a position in a text is from its start. Letters move closer to some others, so this isn't the width of the part before it. */
export const widthBefore = (text: string, index: number, ...style: Style): number =>
  measureAdvances(text, ...style).subarray(0, Math.max(0, index)).reduce((sum, advance) => sum + advance, 0);

/** More than one window shows. */
const MAX_LINES = 2_000;
const drawn = new Map<string, Int32Array>();

/** The same in whole pixels, as the window draws it. What rounding leaves goes to the next letter, so the line keeps its width. */
export function advancesOf(text: string, ...style: Style): Int32Array {
  const key = `${style.join(" ")} ${text}`;
  let known = drawn.get(key);
  if (!known) {
    if (drawn.size >= MAX_LINES) drawn.clear();
    let [exact, rounded] = [0, 0];
    known = Int32Array.from(measureAdvances(text, ...style), (advance) => {
      exact += advance;
      const by = Math.round(exact) - rounded;
      rounded += by;
      return by;
    });
    drawn.set(key, known);
  }
  return known;
}

const lines = new Map<string, { height: number; ascent: number }>();
const line = new Float32Array(6);
const count = new Uint32Array(1);

function lineOf(...style: Style): { height: number; ascent: number } {
  const key = style.join(" ");
  let known = lines.get(key);
  if (!known) {
    withLayout("x", style, (layout) => comMethod(layout, 59, ["ptr", "u32", "ptr"], "u32").call(layout, ptr(line), 1, ptr(count)));
    lines.set(key, (known = { height: line[3]!, ascent: Math.round(line[4]!) }));
  }
  return known;
}

export const textHeight = (...style: Style): number => lineOf(...style).height;
/** From the top of a text to the line that its letters stand on, in whole pixels. */
export const textAscent = (...style: Style): number => lineOf(...style).ascent;
