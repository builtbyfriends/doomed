// A code that is checked somewhere else, so its answer takes a moment.
import { choice, feature, IconButton, Input, Stack, Text, text } from "doomed";
import { Action, Column, FieldTop, Framed } from "../../components/parts";

export const Promo = feature("forms-promo", {
  state: { code: text("SPRING10"), error: text(""), phase: choice(["idle", "busy", "applied"]) },
  actions: {
    type: { input: { to: text() }, run: (s, { to }) => { s.code = to.toUpperCase(); s.error = ""; s.phase = "idle"; } },
    clear: { run: (s, _, { ui }) => { s.code = ""; s.error = ""; s.phase = "idle"; ui.focus("Promo code"); } },
    apply: { run: (s) => { if (s.code) s.phase = "busy"; else s.error = "Enter a code"; } },
  },
  timers: {
    check: {
      every: (s) => (s.phase === "busy" ? 900 : null),
      run: (s) => {
        s.phase = s.code === "WANDER15" ? "applied" : "idle";
        if (s.phase === "idle") s.error = s.code === "SPRING10" ? "Expired Apr 30" : "Not a valid code";
      },
    },
  },
  checks: { "only one code works": (s) => s.phase !== "applied" || s.code === "WANDER15" },
  view: (s, a) => (
    <Column maxWidth={280}>
      <FieldTop label="Promo code" error={s.error} />
      <Stack direction="row" gap="xs" align="center">
        <Stack width="fill">
          <Framed icon="ticket-fill" end={s.code ? <IconButton id="promo-clear" icon="x" label="Clear code" onPress={() => a.clear()} /> : undefined}>
            <Input label="Promo code" variant="plain" width="fill" placeholder="CODE" value={s.code} onChange={(to) => a.type({ to })} onSubmit={() => a.apply()} />
          </Framed>
        </Stack>
        <Action id="promo-apply" label="Apply" says={s.phase === "busy" ? "…" : "Apply"} onPress={() => a.apply()} />
      </Stack>
      <Text size="sm" color={s.phase === "applied" ? "success" : "muted"} role="status">{s.phase === "applied" ? "✓ 15% off · −$63.30" : "Try WANDER15"}</Text>
    </Column>
  ),
});
