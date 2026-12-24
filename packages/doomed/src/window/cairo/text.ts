// Measures text with Cairo and sets its fonts, in the app's process, in the Linux window and for pictures.
import { dlopen, type Pointer } from "bun:ffi";
import type { Fonts } from "../../ui/tokens";
import { loadCairo, type Cairo } from "../cairo";
import type { TextLine } from "..";

type Font = Pick<TextLine, "size" | "bold" | "mono" | "serif" | "italic">;

interface Face {
  handle: Pointer;
  has(letter: string): boolean;
}

const ARGB32 = 0;
const OFF = 1;
/** How far letters lean that have no italic font of their own. */
const SLANT = 0.21;
/** Arrows, key names and other signs. Cairo doesn't look for them in another font by itself. */
const SIGN = /[\u2190-\u2bff]/;

const cstring = (text: string) => Buffer.from(`${text}\0`);
const [SANS, MONO, SERIF, SYMBOL] = ["sans-serif", "monospace", "serif", "DejaVu Sans"].map(cstring) as [Buffer, Buffer, Buffer, Buffer];

let appFonts: Fonts = {};
let appFontsKey = "{}";

/** The app's own fonts, as `data:` URLs. Returns whether they are others than before. */
export function useFonts(fonts: Fonts = {}): boolean {
  const key = JSON.stringify(fonts);
  if (key === appFontsKey) return false;
  [appFonts, appFontsKey] = [fonts, key];
  lines.clear();
  return true;
}

function openFreeType() {
  const { symbols: freeType } = dlopen("libfreetype.so.6", {
    FT_Init_FreeType: { args: ["ptr"], returns: "i32" },
    FT_New_Memory_Face: { args: ["ptr", "ptr", "i64", "i64", "ptr"], returns: "i32" },
    FT_Get_Char_Index: { args: ["ptr", "u64"], returns: "u32" },
  });
  const { symbols: cairo } = dlopen("libcairo.so.2", { cairo_ft_font_face_create_for_ft_face: { args: ["ptr", "i32"], returns: "ptr" } });
  const library = new BigUint64Array(1);
  if (freeType.FT_Init_FreeType(library) !== 0) throw new Error("FreeType doesn't start");
  return { ...freeType, ...cairo, library: Number(library[0]) as Pointer };
}
let freeType: ReturnType<typeof openFreeType> | undefined;

const faces = new Map<string, Face>();
/** FreeType reads the letters from these when it needs them. */
const fontBytes: Buffer[] = [];

function faceOf(url: string): Face {
  let face = faces.get(url);
  if (face) return face;
  const ft = (freeType ??= openFreeType());
  const bytes = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  const out = new BigUint64Array(1);
  if (ft.FT_New_Memory_Face(ft.library, bytes, bytes.byteLength, 0, out) !== 0) throw new Error("FreeType can't read a font of design.fonts");
  fontBytes.push(bytes);
  const own = Number(out[0]) as Pointer;
  const known = new Map<string, boolean>();
  face = {
    handle: ft.cairo_ft_font_face_create_for_ft_face(own, 0) as Pointer,
    has(letter) {
      let has = known.get(letter);
      if (has === undefined) known.set(letter, (has = ft.FT_Get_Char_Index(own, BigInt(letter.codePointAt(0)!)) !== 0));
      return has;
    },
  };
  faces.set(url, face);
  return face;
}

/** The app's own font for a text, and whether its letters have to lean because there is no italic file. */
function appFace({ bold, mono, serif, italic }: Font): { face: Face; leans: boolean } | undefined {
  const files = appFonts[serif ? "serif" : mono ? "mono" : "sans"];
  if (!files) return undefined;
  const own = italic ? (bold ? files.boldItalic : files.italic) : undefined;
  return { face: faceOf(own ?? (bold && files.bold ? files.bold : files.regular)), leans: Boolean(italic) && !own };
}

type Source = "own" | "system" | "symbol";

/** Letters next to each other that come from the same font. */
function runsOf(text: string, face: Face | undefined): { from: Source; text: string }[] {
  if (!face && !SIGN.test(text)) return [{ from: "system", text }];
  const runs: { from: Source; text: string }[] = [];
  for (const letter of text) {
    const from = face?.has(letter) ? "own" : SIGN.test(letter) ? "symbol" : "system";
    const last = runs.at(-1);
    if (last?.from === from) last.text += letter;
    else runs.push({ from, text: letter });
  }
  return runs;
}

/** The parts of a text that need another font, with the font set for each of them. */
export function eachRun(cairo: Cairo, cr: Pointer, text: string, font: Font, use: (run: Buffer) => void): void {
  const { size, bold, mono, serif, italic } = font;
  const own = appFace(font);
  for (const run of runsOf(text, own?.face)) {
    if (own && run.from === "own") {
      cairo.cairo_set_font_face(cr, own.face.handle);
      cairo.cairo_set_font_matrix(cr, new Float64Array([size, 0, own.leans ? -SLANT * size : 0, size, 0, 0]));
    } else {
      cairo.cairo_select_font_face(cr, run.from === "symbol" ? SYMBOL : mono ? MONO : serif ? SERIF : SANS, italic ? 1 : 0, bold ? 1 : 0);
      cairo.cairo_set_font_size(cr, size);
    }
    use(cstring(run.text));
  }
}

/** Letters keep their exact widths, so that a text is as wide where it's drawn as it was in the layout. */
export function exactText(cairo: Cairo, cr: Pointer): void {
  const options = cairo.cairo_font_options_create() as Pointer;
  cairo.cairo_font_options_set_hint_style(options, OFF);
  cairo.cairo_font_options_set_hint_metrics(options, OFF);
  cairo.cairo_set_font_options(cr, options);
  cairo.cairo_font_options_destroy(options);
}

let shared: { cairo: Cairo; cr: Pointer } | undefined;

/** Cairo with a small surface to measure text on. */
export function readyCairo(): { cairo: Cairo; cr: Pointer } {
  if (shared) return shared;
  const cairo = loadCairo();
  if (!cairo) throw new Error("Text on Linux needs Cairo and a font. Try: apt-get install -y libcairo2 fonts-inter");
  const cr = cairo.cairo_create(cairo.cairo_image_surface_create(ARGB32, 1, 1)) as Pointer;
  exactText(cairo, cr);
  return (shared = { cairo, cr });
}

const [extents, fontExtents] = [new Float64Array(6), new Float64Array(5)];

export function textWidth(text: string, size: number, bold: boolean, mono = false, serif = false, italic = false): number {
  const { cairo, cr } = readyCairo();
  let width = 0;
  eachRun(cairo, cr, text, { size, bold, mono, serif, italic }, (run) => {
    cairo.cairo_text_extents(cr, run, extents);
    width += extents[4]!;
  });
  return width;
}

/** Cairo puts each letter after the one before, so this is the width of the part before it. */
export const widthBefore = (text: string, index: number, ...style: [number, boolean, boolean?, boolean?, boolean?]): number =>
  index <= 0 ? 0 : textWidth(text.slice(0, index), ...style);

const lines = new Map<string, { ascent: number; height: number }>();

function lineOf(size: number, bold: boolean, mono = false, serif = false, italic = false) {
  const key = `${size} ${bold} ${mono} ${serif} ${italic}`;
  let line = lines.get(key);
  if (!line) {
    const { cairo, cr } = readyCairo();
    eachRun(cairo, cr, "x", { size, bold, mono, serif, italic }, () => cairo.cairo_font_extents(cr, fontExtents));
    lines.set(key, (line = { ascent: Math.round(fontExtents[0]!), height: fontExtents[0]! + fontExtents[1]! }));
  }
  return line;
}

export const textHeight = (...style: [number, boolean, boolean?, boolean?, boolean?]): number => lineOf(...style).height;
/** From the top of a text to the line that its letters stand on, in whole pixels. */
export const textAscent = (...style: [number, boolean, boolean?, boolean?, boolean?]): number => lineOf(...style).ascent;
