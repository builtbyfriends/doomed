// Shortcuts as each platform writes them. They work while a row has the focus.
import { choice, feature, Kbd, type KeyEvent, Press, SegmentedControl, Stack, text, Text } from "doomed";
import { Column, Ends } from "../../components/parts";

const SHORTCUTS = [{ key: "d", label: "Fill down", mac: ["⌘", "D"], windows: ["Ctrl", "D"] }, { key: ";", label: "Insert today", mac: ["⌘", ";"], windows: ["Ctrl", ";"] }, { key: "l", shift: true, label: "Toggle filters", mac: ["⇧", "⌘", "L"], windows: ["Ctrl", "Shift", "L"] }];

export const Shortcuts = feature("language-shortcuts", {
  state: { platform: choice(["mac", "windows"]), hit: text("") },
  actions: {
    choose: { input: { platform: choice(["mac", "windows"]) }, run: (s, { platform }) => { s.platform = platform; } },
    flash: { input: { label: text() }, run: (s, { label }) => { s.hit = label; } },
  },
  timers: { clear: { every: (s) => (s.hit ? 900 : null), run: (s) => { s.hit = ""; } } },
  view: (s, a) => {
    const onKey = (e: KeyEvent) => {
      const match = (e.mod || e.control) && SHORTCUTS.find(({ key, shift = false }) => e.key.toLowerCase() === key && e.shift === shift);
      if (!match) return;
      a.flash({ label: match.label });
      return true;
    };
    return (
      <Column maxWidth={270}>
        <Stack align="center"><SegmentedControl id="platform" label="Platform" options={[{ value: "mac", label: "Mac" }, { value: "windows", label: "Windows" }]} value={s.platform} onChange={(platform) => a.choose({ platform })} /></Stack>
        <Stack gap="xs">
          {SHORTCUTS.map((each) => (
            <Press key={each.label} label={each.label} variant="outline" width="fill" selected={s.hit === each.label} onKey={onKey} onPress={() => a.flash({ label: each.label })}>
              <Ends start={<Text size="sm" weight="medium">{each.label}</Text>} end={<Stack direction="row" gap="xs">{each[s.platform].map((cap) => <Kbd key={cap}>{cap}</Kbd>)}</Stack>} />
            </Press>
          ))}
        </Stack>
        <Text size="xs" color="muted" align="center" role="status">{s.hit ? `${s.hit} matched` : "Focus a row, then press its keys"}</Text>
      </Column>
    );
  },
});
