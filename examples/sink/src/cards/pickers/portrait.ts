// The portrait of the avatar card: a person at sunset, in a picture of 720 × 480.
import type { CropPicture, Drawing } from "doomed";

const arc = (x: number, y: number, rx: number, ry: number) => Array.from({ length: 41 }, (_, i) => [x + Math.cos((i / 40) * 2 * Math.PI) * rx, y + Math.sin((i / 40) * 2 * Math.PI) * ry]).flat();
const PICTURE: { points: number[]; color: number }[] = [
  { points: arc(520, 150, 64, 64), color: 0xffe2b8 },
  { points: [-400, 380, 100, 330, 300, 370, 480, 320, 760, 360, 1120, 330, 1120, 880, -400, 880], color: 0x7c2d12 },
  // Shoulders, neck, hair, face.
  { points: [210, 480, 225, 400, 270, 365, 330, 350, 390, 365, 440, 400, 455, 480, 455, 880, 210, 880], color: 0x1f3a5f },
  { points: [302, 290, 360, 290, 366, 362, 332, 380, 296, 362], color: 0x9a5b3c },
  { points: arc(331, 205, 84, 92), color: 0x2a1a14 },
  { points: arc(331, 226, 60, 74), color: 0xb87350 },
];

/** The sky is a gradient, which turns with the picture. */
function sky(place: (points: readonly number[]) => number[]): Drawing {
  const [left, top, right, bottom] = place([0, 0, 720, 480]) as [number, number, number, number];
  const [fromX, fromY, toX, toY] = place([0, 0, 0, 480]) as [number, number, number, number];
  return { box: true, x: Math.min(left, right), y: Math.min(top, bottom), width: Math.abs(right - left), height: Math.abs(bottom - top), color: 0xffb99a, gradient: { to: 0xe04a22, angle: (Math.atan2(toX - fromX, fromY - toY) * 180) / Math.PI } };
}

export const PORTRAIT: CropPicture = {
  width: 720,
  height: 480,
  draw: (place) => [sky(place), ...PICTURE.map(({ points, color }) => ({ points: place(points), stroke: 0, color, fill: color }))],
};
