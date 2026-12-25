// A payment form that says what is missing.
import { Checkbox, choice, Divider, feature, flag, Input, secret, Select, Stack, Text, text } from "doomed";
import { Action, Ends, FieldTop, Framed, Panel } from "../../components/parts";

const COUNTRIES = [
  { value: "pt", label: "Portugal" },
  { value: "jp", label: "Japan" },
  { value: "us", label: "United States" },
  { value: "ca", label: "Canada" },
  { value: "de", label: "Germany" },
];

interface Form {
  name: string;
  card: string;
  expiry: string;
  cvc: string;
  country: string;
}
const errorsOf = (s: Form) => ({
  name: s.name.trim() ? "" : "Required",
  card: !s.card ? "Required" : s.card.replace(/\D/g, "").length === 16 ? "" : "Needs 16 digits",
  expiry: /^(0[1-9]|1[0-2]) ?\/ ?\d{2}$/.test(s.expiry) ? "" : "Invalid",
  cvc: /^\d{3,4}$/.test(s.cvc) ? "" : "Invalid",
  country: s.country ? "" : "Required",
});

export const Checkout = feature("forms-checkout", {
  state: { name: text(""), card: secret(), expiry: text(""), cvc: secret(), country: text(""), keep: flag(true), tried: flag(false), phase: choice(["idle", "busy", "paid"]) },
  actions: {
    fill: { input: { field: choice(["name", "expiry", "country"]), to: text() }, run: (s, { field, to }) => { s[field] = field === "expiry" ? to.slice(0, 7) : to; } },
    fillCvc: { input: { to: secret() }, run: (s, { to }) => { s.cvc = to.slice(0, 4); } },
    /** Groups the digits in fours, and takes at most 16. */
    fillCard: { input: { to: secret() }, run: (s, { to }) => { s.card = to.replace(/\D/g, "").slice(0, 16).replace(/(\d{4})(?=\d)/g, "$1 "); } },
    setKeep: { input: { on: flag() }, run: (s, { on }) => { s.keep = on; } },
    pay: {
      run: (s, _, { ui }) => {
        if (s.phase !== "idle") return;
        s.tried = true;
        const missing = Object.entries(errorsOf(s)).find(([, error]) => error)?.[0] as keyof typeof LABELS | undefined;
        if (missing) ui.focus(LABELS[missing]);
        else s.phase = "busy";
      },
    },
  },
  timers: {
    work: { every: (s) => (s.phase === "busy" ? 1200 : null), run: (s) => { s.phase = "paid"; } },
    rest: { every: (s) => (s.phase === "paid" ? 2400 : null), run: (s) => { s.phase = "idle"; s.tried = false; } },
  },
  checks: { "it only pays a complete form": (s) => s.phase !== "busy" || Object.values(errorsOf(s)).every((error) => !error) },
  view: (s, a) => {
    const errors = s.tried ? errorsOf(s) : undefined;
    return (
      <Panel maxWidth={480} padding="lg">
        <Stack gap="md">
          <Ends
            start={<Stack gap="none"><Text size="md" weight="bold">Lisbon → Tokyo</Text><Text size="sm" color="muted">2 travelers · Oct 9 – 23</Text></Stack>}
            end={<Text size="lg" serif>$1,284.60</Text>}
          />
          <Divider />
          <Stack gap="xs">
            <FieldTop label="Name on card" error={errors?.name} />
            <Input label={LABELS.name} placeholder="Maya Okafor" value={s.name} onChange={(to) => a.fill({ field: "name", to })} />
          </Stack>
          <Stack gap="xs">
            <FieldTop label="Card number" error={errors?.card} />
            <Framed icon="credit-card-fill"><Input label={LABELS.card} variant="plain" width="fill" placeholder="1234 1234 1234 1234" value={s.card} onChange={(to) => a.fillCard({ to })} /></Framed>
          </Stack>
          <Stack direction="row" gap="sm">
            <Stack gap="xs" width="fill">
              <FieldTop label="Expires" error={errors?.expiry} />
              <Input label={LABELS.expiry} placeholder="MM / YY" value={s.expiry} onChange={(to) => a.fill({ field: "expiry", to })} />
            </Stack>
            <Stack gap="xs" width="fill">
              <FieldTop label="CVC" error={errors?.cvc} />
              <Input label={LABELS.cvc} placeholder="123" value={s.cvc} onChange={(to) => a.fillCvc({ to })} />
            </Stack>
            <Stack gap="xs" width="fill">
              <FieldTop label="Billing country" error={errors?.country} />
              <Select id="checkout-country" label={LABELS.country} placeholder="Choose" value={s.country} options={COUNTRIES} onChange={(to) => a.fill({ field: "country", to })} />
            </Stack>
          </Stack>
          <Checkbox size="sm" label="Save card for future bookings" checked={s.keep} onChange={(on) => a.setKeep({ on })} />
          <Action wide id="checkout-pay" label="Pay now" says={s.phase === "busy" ? "Processing…" : s.phase === "paid" ? "Payment approved" : "Pay now"} icon={s.phase === "busy" ? "circle-notch" : s.phase === "paid" ? "check" : "lock-simple-fill"} onPress={() => a.pay()} />
        </Stack>
      </Panel>
    );
  },
});

const LABELS = { name: "Name on card", card: "Card number", expiry: "Expires", cvc: "CVC", country: "Billing country" };
