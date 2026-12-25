// Exact W3C APCA (SA98G / 0.0.98G-4g) polarity- and typography-aware lightness contrast model.
// Captures both low-contrast legibility floors AND dark-mode halation ceilings (pure #fff on #000).

const MAIN_TRC = 2.4;
const S_RCO = 0.2126729;
const S_GCO = 0.7151522;
const S_BCO = 0.072175;
const BLK_THRS = 0.022;
const BLK_CLMP = 1.414;
const NORM_BG = 0.56;
const NORM_TXT = 0.57;
const REV_TXT = 0.62;
const REV_BG = 0.65;
const SCALE_BOW = 1.14;
const SCALE_WOB = 1.14;
const LO_BOW_OFFSET = 0.027;
const LO_WOB_OFFSET = 0.027;
const LO_CLIP = 0.1;
const DELTA_Y_MIN = 0.0005;

/** Dark-mode halation threshold: light text on ultra-dark bg above |Lc| 104 blurs for astigmatic readers. */
export const APCA_HALATION_LC = 104;

function apcaLuminance(rgb: number): number {
  const r = (((rgb >> 16) & 0xff) / 255) ** MAIN_TRC;
  const g = (((rgb >> 8) & 0xff) / 255) ** MAIN_TRC;
  const b = ((rgb & 0xff) / 255) ** MAIN_TRC;
  const y = S_RCO * r + S_GCO * g + S_BCO * b;
  return y > BLK_THRS ? y : y + (BLK_THRS - y) ** BLK_CLMP;
}

/**
 * Computes signed APCA Lightness Contrast (`Lc` in roughly `[-108, +106]`):
 * - Positive `Lc`: dark text on light background (BoW)
 * - Negative `Lc`: light text on dark background (WoB)
 */
export function calcAPCA(textRgb: number, bgRgb: number): number {
  const yTxt = apcaLuminance(textRgb);
  const yBg = apcaLuminance(bgRgb);
  if (Math.abs(yBg - yTxt) < DELTA_Y_MIN) return 0;

  let output: number;
  if (yBg > yTxt) {
    const sapc = (yBg ** NORM_BG - yTxt ** NORM_TXT) * SCALE_BOW;
    output = sapc < LO_CLIP ? 0 : sapc - LO_BOW_OFFSET;
  } else {
    const sapc = (yBg ** REV_BG - yTxt ** REV_TXT) * SCALE_WOB;
    output = sapc > -LO_CLIP ? 0 : sapc + LO_WOB_OFFSET;
  }
  return output * 100;
}

/**
 * Minimum required `|Lc|` for legible UI text given rendered font size (px), boldness, and role,
 * derived from the APCA `0.0.98G-4g` lookup table (smaller text always requires higher |Lc|).
 */
export function minApcaLc(fontSizePx: number, bold: boolean, role: "body" | "ui" | "spot" = "ui"): number {
  if (role === "spot") return 45;
  if (role === "body") {
    if (fontSizePx >= 24) return 45;
    if (fontSizePx >= 18) return 52;
    if (fontSizePx >= 15) return bold ? 52 : 58;
    return bold ? 56 : 60;
  }
  if (bold) {
    if (fontSizePx >= 24) return 45;
    if (fontSizePx >= 18) return 48;
    if (fontSizePx >= 14) return 52;
    return 56;
  }
  if (fontSizePx >= 28) return 45;
  if (fontSizePx >= 20) return 50;
  if (fontSizePx >= 15) return 55;
  if (fontSizePx >= 12) return 58;
  return 70;
}

/** Returns true when light-on-dark contrast enters the blinding halation zone (`Lc <= -104`). */
export function isDarkHalation(textRgb: number, bgRgb: number): boolean {
  return calcAPCA(textRgb, bgRgb) <= -APCA_HALATION_LC;
}
