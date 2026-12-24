// Album art and book covers: a colored block with type, never a photo.
import { Canvas, type Drawing, hsvToRgb } from "doomed";

const tone = (h: number, s: number, v: number) => hsvToRgb({ h: ((h % 360) + 360) % 360, s, v });

/** The shapes of a cover, for a canvas that shows more than one. */
export function coverShapes(hue: number, x: number, y: number, size: number, title?: string): Drawing[] {
  const words = title?.split(" ") ?? [];
  return [
    { box: true, x, y, width: size, height: size, radius: Math.max(3, size * 0.1), color: tone(hue, 0.55, 0.62) },
    { circle: true, x: x + size * 0.68, y: y + size * 0.36, radius: size * 0.24, color: tone(hue + 40, 0.42, 0.88) },
    ...words.map((word, i) => ({ x: x + size * 0.09, y: y + size - 8 - (words.length - i) * 16, text: word, size: "xs" as const, bold: true, color: 0xffffff })),
  ];
}

export function Cover({ hue, size, title }: { key?: string; hue: number; size: number; title?: string }) {
  return <Canvas plain label={title ? `Cover of ${title}` : ""} width={size} height={size} shapes={coverShapes(hue, 0, 0, size, title)} />;
}
