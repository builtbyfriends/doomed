// A choice that has to be made before the form goes on.
import { choice, feature, flag, Press, Stack, Surface, Text, text } from "doomed";
import { Action, Column, Ends, Labeled, Mark } from "../../components/parts";

const METHODS = [
  { id: "card", label: "Card ending 4417", detail: "Exp 08/28", icon: "credit-card-fill" },
  { id: "credit", label: "Travel credit", detail: "$120 left", icon: "coins-fill" },
  { id: "bank", label: "Bank transfer", detail: "2–3 days", icon: "bank-fill" },
] as const;

export const PaymentMethod = feature("forms-payment-method", {
  state: { method: text(""), tried: flag(false), phase: choice(["idle", "busy", "done"]) },
  actions: {
    choose: { input: { to: text() }, run: (s, { to }) => { s.method = to; s.phase = "idle"; } },
    go: { run: (s) => { s.tried = true; if (s.method) s.phase = "busy"; } },
  },
  timers: { work: { every: (s) => (s.phase === "busy" ? 900 : null), run: (s) => { s.phase = "done"; } } },
  checks: { "it needs a method": (s) => s.phase === "idle" || s.method !== "" },
  view: (s, a) => (
    <Column maxWidth={270}>
      <Text size="sm" weight="medium">Pay with</Text>
      <Surface padding="none">
        <Stack gap="none" divided roving="vertical" label="Pay with" a11y={{ role: "radiogroup" }}>
          {METHODS.map(({ id, label, detail, icon }) => (
            <Press key={id} id={`pay-${id}`} label={label} variant="ghost" radius="none" width="fill" selected={s.method === id} a11y={{ role: "radio", checked: s.method === id }} onPress={() => a.choose({ to: id })}>
              <Ends start={<Labeled icon={icon}>{label}</Labeled>} end={<Stack direction="row" gap="xs" align="center"><Text size="xs" color="muted">{detail}</Text><Mark round on={s.method === id} /></Stack>} />
            </Press>
          ))}
        </Stack>
      </Surface>
      <Ends
        start={<Text size="xs" color="danger" role="alert">{s.tried && !s.method ? "Choose how to pay" : ""}</Text>}
        end={<Action id="pay-go" label="Continue" says={s.phase === "busy" ? "…" : s.phase === "done" ? "Confirmed" : "Continue"} icon={s.phase === "done" ? "check" : undefined} onPress={() => a.go()} />}
      />
    </Column>
  ),
});
