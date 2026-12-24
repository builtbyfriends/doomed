// The portrait of the avatar card: a person at sunset, in a picture of 720 × 480.
import type { CropPicture } from "doomed";

const SKY = [0xffb38a, 0xffa57a, 0xff976b, 0xff895f, 0xff7a59, 0xf06a45, 0xdc5830, 0xc2410c];
const arc = (x: number, y: number, rx: number, ry: number) => Array.from({ length: 41 }, (_, i) => [x + Math.cos((i / 40) * 2 * Math.PI) * rx, y + Math.sin((i / 40) * 2 * Math.PI) * ry]).flat();
const PICTURE: { points: number[]; color: number }[] = [
  ...SKY.map((color, i) => ({ points: [-400, i * 60 - (i ? 0 : 400), 1120, i * 60 - (i ? 0 : 400), 1120, i === 7 ? 880 : i * 60 + 61, -400, i === 7 ? 880 : i * 60 + 61], color })),
  { points: arc(520, 150, 64, 64), color: 0xffe2b8 },
  { points: [-400, 380, 100, 330, 300, 370, 480, 320, 760, 360, 1120, 330, 1120, 880, -400, 880], color: 0x7c2d12 },
  // Shoulders, neck, hair, face.
  { points: [210, 480, 225, 400, 270, 365, 330, 350, 390, 365, 440, 400, 455, 480, 455, 880, 210, 880], color: 0x1f3a5f },
  { points: [302, 290, 360, 290, 366, 362, 332, 380, 296, 362], color: 0x9a5b3c },
  { points: arc(331, 205, 84, 92), color: 0x2a1a14 },
  { points: arc(331, 226, 60, 74), color: 0xb87350 },
];

export const PORTRAIT: CropPicture = {
  width: 720,
  height: 480,
  draw: (place) => PICTURE.map(({ points, color }) => ({ points: place(points), stroke: 0, color, fill: color })),
};
