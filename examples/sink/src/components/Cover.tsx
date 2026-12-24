// Album art and book covers: a colored block with type, never a photo.
import { Canvas, type Drawing, hsvToRgb } from "doomed";

const tone = (h: number, s: number, v: number) => hsvToRgb({ h: ((h % 360) + 360) % 360, s, v });

/** The shapes of a cover, for a canvas that shows more than one. */
export function coverShapes(hue: number, x: number, y: number, size: number, title?: string): Drawing[] {
  const words = title?.split(" ") ?? [];
  const radius = Math.max(4, size * 0.1);
  return [
    { box: true, x, y, width: size, height: size, radius, color: tone(hue - 25, 0.62, 0.86), gradient: { to: tone(hue + 35, 0.7, 0.55), angle: 160 } },
    { box: true, x, y, width: size, height: size, radius, color: 0xffffff, alpha: 0.28, gradient: { to: 0xffffff, toAlpha: 0, angle: 125 } },
    ...words.map((word, i) => ({ x: x + size * 0.09, y: y + size - 10 - (words.length - i) * 18, text: word, size: "md" as const, serif: true, color: 0xffffff })),
  ];
}

export function Cover({ hue, size, title }: { key?: string; hue: number; size: number; title?: string }) {
  return <Canvas plain label={title ? `Cover of ${title}` : ""} width={size} height={size} shapes={coverShapes(hue, 0, 0, size, title)} />;
}
