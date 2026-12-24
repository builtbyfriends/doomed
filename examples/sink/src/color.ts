// Contrast between two colors.
const brightness = (rgb: number) => {
  const [r, g, b] = [16, 8, 0].map((bits) => ((rgb >> bits) & 255) / 255).map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** From 1 to 21, as in the WCAG. */
export function contrast(a: number, b: number): number {
  const [low, high] = [brightness(a), brightness(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}
/** White or black, whichever is easier to read on this color. */
export const inkOn = (rgb: number) => (contrast(rgb, 0xffffff) >= contrast(rgb, 0) ? 0xffffff : 0);
