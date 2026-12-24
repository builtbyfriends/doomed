// A color picker, and a small page in the color that it picks.
import { Canvas, ColorPicker, type Drawing, feature, lerpColor, parseHex, Stack, text } from "doomed";
import { inkOn } from "../../color";
import { colors } from "../../colors";

const PRESETS = ["#e5484d", "#f76b15", "#ffc53d", "#30a46c", "#12a594", "#0090ff", "#6e56cf", "#d6409f"];

function page(brand: number): Drawing[] {
  const ink = inkOn(brand);
  const tint = lerpColor(brand, 0xffffff, 0.86);
  const deep = lerpColor(brand, 0, 0.25);
  return [
    { box: true, x: 4, y: 2, width: 282, height: 212, radius: 14, color: 0xffffff, border: "border", shadow: "md" },
    { box: true, x: 22, y: 18, width: 18, height: 18, radius: 6, color: brand },
    { x: 48, y: 18, text: "Fieldnote", size: "sm", bold: true, color: colors.ink },
    { x: 268, y: 19, text: "Pricing", size: "xs", color: 0x5d534b, align: "end" },
    { box: true, x: 5, y: 50, width: 280, height: 1, color: "border" },
    { box: true, x: 22, y: 62, width: 152, height: 22, radius: 11, color: tint },
    { x: 33, y: 65, text: "New · Shared notebooks", size: "xs", color: deep },
    { x: 22, y: 92, text: "Notes your whole", size: "lg", serif: true, color: colors.ink },
    { x: 22, y: 121, text: "team can find.", size: "lg", serif: true, color: colors.ink },
    { box: true, x: 22, y: 166, width: 86, height: 32, radius: 9, color: brand },
    { x: 65, y: 173, text: "Start free", size: "sm", bold: "medium", color: ink, align: "center" },
    { box: true, x: 116, y: 166, width: 106, height: 32, radius: 9, color: 0xffffff, border: "border" },
    { x: 169, y: 173, text: "Book a demo", size: "sm", bold: "medium", color: colors.ink, align: "center" },
  ];
}

export const BrandColor = feature("forms-brand-color", {
  state: { brand: text("#6e56cf") },
  actions: { pick: { input: { brand: text() }, run: (s, { brand }) => { if (parseHex(brand) !== undefined) s.brand = brand; } } },
  view: (s, a) => (
    <Stack direction="row" gap="lg" align="center">
      <Stack width="fill" align="end">
        <ColorPicker id="brand" label="Brand color" width={290} presets={PRESETS} value={s.brand} onChange={(brand) => a.pick({ brand })} />
      </Stack>
      <Stack width="fill">
        <Canvas plain label="A page in the brand color" width={290} height={226} shapes={page(parseHex(s.brand)!)} />
      </Stack>
    </Stack>
  ),
});
