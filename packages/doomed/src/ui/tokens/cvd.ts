// Color-vision deficiency (CVD) simulation using Machado, Oliveira & Fernandes (2009, IEEE TVCG)
// linear-RGB matrices paired with OKLab perceptual distance (Delta-E) collision detection.
import { linearSrgbToOklab, linearToRgb, rgbToLinear } from "./color-math";

export type CvdKind = "protanopia" | "deuteranopia" | "tritanopia";

type Mat3 = readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
];

// Official Machado et al. (2009) severity 1.0 linear-sRGB matrices.
const MACHADO_10: Record<CvdKind, Mat3> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

/** Simulates how `rgb` (`0xRRGGBB`) appears under `kind` at `severity` in `[0, 1]`. */
export function simulateCvd(rgb: number, kind: CvdKind, severity = 1): number {
  const s = Math.max(0, Math.min(1, severity));
  const [r, g, b] = rgbToLinear(rgb);
  const m = MACHADO_10[kind];
  const lerpRow = (row: readonly [number, number, number], id: [number, number, number]) =>
    (id[0] + (row[0] - id[0]) * s) * r +
    (id[1] + (row[1] - id[1]) * s) * g +
    (id[2] + (row[2] - id[2]) * s) * b;
  return linearToRgb(
    lerpRow(m[0], [1, 0, 0]),
    lerpRow(m[1], [0, 1, 0]),
    lerpRow(m[2], [0, 0, 1]),
  );
}

/** Fast Euclidean perceptual color distance in OKLab (JND ~ 0.02; clearly distinct >= 0.08). */
export function oklabDeltaE(rgbA: number, rgbB: number): number {
  const [rA, gA, bA] = rgbToLinear(rgbA);
  const [rB, gB, bB] = rgbToLinear(rgbB);
  const [lA, aA, obA] = linearSrgbToOklab(rA, gA, bA);
  const [lB, aB, obB] = linearSrgbToOklab(rB, gB, bB);
  return Math.hypot(lA - lB, aA - aB, obA - obB);
}

export interface CvdCollision {
  pair: [string, string];
  kind: CvdKind;
  deltaE: number;
}

const CVD_KINDS: readonly CvdKind[] = ["protanopia", "deuteranopia", "tritanopia"];

/**
 * Checks a set of named semantic colors (e.g. `success`, `danger`, `warning`, `info`) for pairwise
 * indistinguishability under Machado (2009) CVD simulation.
 */
export function findCvdCollisions(
  namedColors: readonly [string, number][],
  minDeltaE = 0.065,
): CvdCollision[] {
  const out: CvdCollision[] = [];
  for (let i = 0; i < namedColors.length; i++) {
    const [nameA, rgbA] = namedColors[i]!;
    for (let j = i + 1; j < namedColors.length; j++) {
      const [nameB, rgbB] = namedColors[j]!;
      // Only flag pairs that are intentionally distinct in normal vision.
      if (oklabDeltaE(rgbA, rgbB) < minDeltaE * 1.4) continue;
      let worst: CvdCollision | undefined;
      for (const kind of CVD_KINDS) {
        const de = oklabDeltaE(simulateCvd(rgbA, kind), simulateCvd(rgbB, kind));
        if (de < minDeltaE && (!worst || de < worst.deltaE)) {
          worst = { pair: [nameA, nameB], kind, deltaE: de };
        }
      }
      if (worst) out.push(worst);
    }
  }
  return out;
}
