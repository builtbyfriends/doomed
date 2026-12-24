// A color picker, and a small page in the color that it picks.
import { Canvas, ColorPicker, type Drawing, feature, lerpColor, parseHex, Stack, text } from "doomed";
import { inkOn } from "../../color";

const PRESETS = ["#e5484d", "#f76b15", "#ffc53d", "#30a46c", "#12a594", "#0090ff", "#6e56cf", "#d6409f"];

function page(brand: number): Drawing[] {
  const ink = inkOn(brand);
  const tint = lerpColor(brand, 0xffffff, 0.86);
  const deep = lerpColor(brand, 0, 0.25);
  return [
    { box: true, x: 0, y: 0, width: 290, height: 330, radius: 14, color: 0xffffff, border: "border", shadow: "sm" },
    { box: true, x: 20, y: 22, width: 18, height: 18, radius: 6, color: brand },
    { x: 46, y: 22, text: "Fieldnote", size: "sm", bold: true, color: 0x201914 },
    { x: 270, y: 23, text: "Pricing", size: "xs", color: 0x5d534b, align: "end" },
    { box: true, x: 20, y: 84, width: 168, height: 24, radius: 12, color: tint },
    { x: 32, y: 88, text: "New · Shared notebooks", size: "xs", color: deep },
    { x: 20, y: 124, text: "Notes your whole", size: "lg", serif: true, color: 0x201914 },
    { x: 20, y: 152, text: "team can find.", size: "lg", serif: true, color: 0x201914 },
    { box: true, x: 20, y: 204, width: 92, height: 36, radius: 8, color: brand },
    { x: 66, y: 212, text: "Start free", size: "sm", bold: true, color: ink, align: "center" },
    { box: true, x: 122, y: 204, width: 116, height: 36, radius: 8, color: 0xffffff, border: 0xc9c2b8 },
    { x: 180, y: 212, text: "Book a demo", size: "sm", color: 0x201914, align: "center" },
  ];
}

export const BrandColor = feature("forms-brand-color", {
  state: { brand: text("#6e56cf") },
  actions: { pick: { input: { brand: text() }, run: (s, { brand }) => { if (parseHex(brand) !== undefined) s.brand = brand; } } },
  view: (s, a) => (
    <Stack direction="row" gap="md" align="center">
      <Stack width="fill">
        <ColorPicker id="brand" label="Brand color" width={329} presets={PRESETS} value={s.brand} onChange={(brand) => a.pick({ brand })} />
      </Stack>
      <Stack width="fill" align="center">
        <Canvas plain label="A page in the brand color" width={290} height={330} shapes={page(parseHex(s.brand)!)} />
      </Stack>
    </Stack>
  ),
});
