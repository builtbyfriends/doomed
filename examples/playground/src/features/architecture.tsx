// Layers 4 & 5 shared shell + architecture feature (theme, ⌘K CommandPalette, route guard auth state, invariant checks).
import { Badge, Card, feature, flag, number, Press, Stack, Switch, Text, text } from "doomed";

const THEMES = ["system", "light", "dark"] as const;

export const Architecture = feature("architecture", {
  state: {
    theme: text("system"),
    paletteOpen: flag(false),
    signedIn: flag(false),
    counter: number(0),
    copiedNote: text(""),
  },
  actions: {
    cycleTheme: {
      run: (s, _, { ui }) => {
        const idx = THEMES.indexOf(s.theme as (typeof THEMES)[number]);
        const next = THEMES[(idx + 1) % THEMES.length]!;
        s.theme = next;
        ui.setTheme(next);
      },
    },
    openPalette: { run: (s) => { s.paletteOpen = true; } },
    closePalette: { run: (s) => { s.paletteOpen = false; } },
    togglePalette: { run: (s) => { s.paletteOpen = !s.paletteOpen; } },
    setSignedIn: { input: { v: flag() }, run: (s, { v }) => { s.signedIn = v; } },
    bumpCounter: { run: (s) => { s.counter++; } },
    resetCounter: { run: (s) => { s.counter = 0; } },
    copySummary: {
      run: (s, _, { ui }) => {
        ui.copy(`Doomed Playground counter=${s.counter}`);
        s.copiedNote = `Copied counter=${s.counter} to clipboard`;
      },
    },
  },
  shortcuts: {
    "mod+k": (_s, a) => a.togglePalette(),
  },
  checks: {
    "counter is non-negative": (s) => s.counter >= 0,
    "theme is a valid mode": (s) => s.theme === "system" || s.theme === "light" || s.theme === "dark",
  },
  view: (s, a) => (
    <Card title="Layer 4: Feature State, Invariant Checks & context.ui" subtitle="Synchronous actions, verified invariants, clipboard copy, and runtime theme toggle">
      <Stack direction="row" gap="sm" align="center">
        <Press label="Bump Counter" color="accent" onPress={() => a.bumpCounter()} />
        <Press label="Reset Counter" variant="outline" onPress={() => a.resetCounter()} />
        <Press label="Copy State" variant="ghost" onPress={() => a.copySummary()} />
        <Badge label={`count = ${s.counter}`} color="info" />
        {s.copiedNote && <Text size="xs" color="success">{s.copiedNote}</Text>}
      </Stack>
      <Stack direction="row" gap="md" align="center">
        <Switch
          id="arch-auth-switch"
          label="Signed In (Unlocks /protected guard)"
          checked={s.signedIn}
          onChange={(v) => a.setSignedIn({ v })}
        />
        <Badge label={s.signedIn ? "Authenticated" : "Guest"} color={s.signedIn ? "success" : "warning"} />
      </Stack>
    </Card>
  ),
});

export const AuthPrompt = feature("auth-prompt", {
  uses: { arch: Architecture },
  state: {},
  actions: {},
  view: (_s, _a, _db, { arch }) => (
    <Stack direction="row" gap="sm" align="center">
      <Press
        label={arch.state.signedIn ? "Signed In (Click to Sign Out)" : "Sign In as Demo User"}
        color={arch.state.signedIn ? "success" : "accent"}
        onPress={() => arch.actions.setSignedIn({ v: !arch.state.signedIn })}
      />
      <Text size="sm" color="muted">
        {arch.state.signedIn ? "Guard satisfied — you can now open /protected." : "Guard blocks /protected until signed in."}
      </Text>
    </Stack>
  ),
});
