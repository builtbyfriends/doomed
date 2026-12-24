// Shortcuts that work anywhere in the window.
import { feature, number, Press, Stack, Text } from "doomed";
import { Column, Ends, Keycap } from "../../components/parts";

const KEYS = [
  { keys: ["⌥", "⌘", "N"], label: "New branch", result: "Created feat/usage-caps" },
  { keys: ["⌥", "⌘", "P"], label: "Deploy preview", result: "Preview queued for pr-318" },
  { keys: ["⌥", "⇧", "I"], label: "Invite teammate", result: "Invite link ready to paste" },
];

export const QuickKeys = feature("overlays-quick-keys", {
  state: { last: number(-1), flashes: number(-1) },
  actions: { run: { input: { index: number() }, run: (s, { index }) => { s.last = s.flashes = index; } } },
  timers: { flash: { every: (s) => (s.flashes >= 0 ? 650 : null), run: (s) => { s.flashes = -1; } } },
  shortcuts: {
    "mod+alt+n": (_, a) => a.run({ index: 0 }),
    "mod+alt+p": (_, a) => a.run({ index: 1 }),
    "alt+shift+i": (_, a) => a.run({ index: 2 }),
  },
  view: (s, a) => (
    <Column maxWidth={270} gap="xs">
      {KEYS.map(({ keys, label }, i) => (
        <Press key={label} id={`quick-${i}`} label={label} width="fill" variant={s.flashes === i ? "solid" : "default"} onPress={() => a.run({ index: i })}>
          <Ends start={<Text size="sm" weight="medium">{label}</Text>} end={<Stack direction="row" gap="xs">{keys.map((key) => <Keycap key={key} color="control" border="borderStrong">{key}</Keycap>)}</Stack>} />
        </Press>
      ))}
      <Text size="sm" color="muted" role="status">{KEYS[s.last]?.result ?? "Works from anywhere on the page"}</Text>
    </Column>
  ),
});
