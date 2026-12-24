// The contrast of two colors, and a button that fixes it.
import { Canvas, choice, contrast, feature, Icon, Input, lerpColor, parseHex, Stack, Surface, text, Text, toHex } from "doomed";
import { inkOn } from "../../color";
import { Action, Ends } from "../../components/parts";

const LEVELS = [
  { name: "AA Large", min: 3 },
  { name: "AA", min: 4.5 },
  { name: "AAA", min: 7 },
];

/** Moves a text color toward black or white, only as far as needed. */
function lift(ink: number, ground: number, target: number): number {
  let [low, high] = [0, 1];
  for (let step = 0; step < 16; step++) {
    const middle = (low + high) / 2;
    if (contrast(lerpColor(ink, inkOn(ground), middle), ground) >= target) high = middle;
    else low = middle;
  }
  return lerpColor(ink, inkOn(ground), high);
}

export const ContrastCheck = feature("forms-contrast", {
  // `typed` can be half a color. `ink` and `ground` are always the last right ones.
  state: { typedInk: text("#8b8d98"), typedGround: text("#fdfcf9"), ink: text("#8b8d98"), ground: text("#fdfcf9") },
  actions: {
    type: {
      input: { of: choice(["ink", "ground"]), to: text() },
      run: (s, { of, to }) => {
        s[of === "ink" ? "typedInk" : "typedGround"] = to;
        const color = parseHex(to);
        if (color !== undefined) s[of] = toHex(color);
      },
    },
    fix: { run: (s) => { s.ink = s.typedInk = toHex(lift(parseHex(s.ink)!, parseHex(s.ground)!, 4.5)); } },
  },
  checks: { "both are colors": (s) => parseHex(s.ink) !== undefined && parseHex(s.ground) !== undefined },
  view: (s, a) => {
    const [ink, ground] = [parseHex(s.ink)!, parseHex(s.ground)!];
    const ratio = contrast(ink, ground);
    const field = (label: string, of: "ink" | "ground", typed: string) => (
      <Stack gap="xs" width="fill">
        <Text size="xs" color="muted">{label}</Text>
        <Input label={`${label} color`} width="fill" value={typed} onChange={(to) => a.type({ of, to })} />
        {parseHex(typed) === undefined && <Text size="xs" color="danger" role="alert">Not a color</Text>}
      </Stack>
    );
    return (
      <Stack gap="md">
        <Canvas
          plain
          label="Your order is on its way."
          width={302}
          height={104}
          shapes={[
            { box: true, x: 1, y: 1, width: 300, height: 98, radius: 14, color: ground, shadow: "sm" },
            { x: 18, y: 16, text: "Your order is on its way.", size: "md", bold: true, color: ink },
            { x: 18, y: 44, text: "Track it any time from Orders.", size: "sm", color: ink },
            { x: 18, y: 64, text: "We’ll text you when it’s close.", size: "sm", color: ink },
          ]}
        />
        <Stack gap="xs">
          <Stack direction="row" gap="xs" align="end"><Text size="xl" serif role="status">{ratio.toFixed(2)}</Text><Text size="lg" serif color="muted">: 1</Text></Stack>
          <Stack direction="row" gap="xs" label="WCAG levels">
            {LEVELS.map(({ name, min }) => (
              <Surface key={name} radius="full" padding="xs" color={ratio >= min ? "success" : "surfaceLow"}>
                <Stack direction="row" gap="xs" align="center">
                  <Icon name={ratio >= min ? "check" : "x"} size={12} label={ratio >= min ? "Passes" : "Fails"} />
                  <Text size="xs">{name}</Text>
                </Stack>
              </Surface>
            ))}
          </Stack>
        </Stack>
        <Stack direction="row" gap="sm">
          {field("Text", "ink", s.typedInk)}
          {field("Background", "ground", s.typedGround)}
        </Stack>
        <Ends
          start={<Text size="sm" color="muted" role="status">{ratio >= 4.5 ? "Body text reads clearly." : "Too faint for body text."}</Text>}
          end={<Action id="contrast-fix" icon="magic-wand" label="Fix text" disabled={ratio >= 4.5} onPress={() => a.fix()} />}
        />
      </Stack>
    );
  },
});
