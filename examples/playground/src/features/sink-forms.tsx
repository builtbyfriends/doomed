// A payment form that checks each field as it's filled, notifications with a parent checkbox, and a dialog that works a while.
import {
  Checkbox, Dialog, feature, Field, flag, Grid, Input, list, number, Press, Progress, RadioGroup, Select, Stack, Text, text,
} from "doomed";
import { SinkCard } from "../stories/SinkCard";

const digits = (v: string, most: number) => v.replace(/\D/g, "").slice(0, most);
const asCard = (v: string) => digits(v, 16).replace(/(.{4})(?=.)/g, "$1 ");
const asExpiry = (v: string) => digits(v, 4).replace(/^(..)(?=.)/, "$1/");

const FIELDS = {
  name: { label: "Name on card", placeholder: "Ada Lovelace", clean: (v: string) => v, wrong: (v: string) => (v.trim() ? "" : "Enter the name on the card") },
  card: { label: "Card number", placeholder: "4242 4242 4242 4242", clean: asCard, wrong: (v: string) => (v.length === 19 ? "" : "A card number has 16 digits") },
  expiry: { label: "Expiry", placeholder: "MM/YY", clean: asExpiry, wrong: (v: string) => (/^(0[1-9]|1[0-2])\/\d\d$/.test(v) ? "" : "Use MM/YY") },
  cvc: { label: "CVC", placeholder: "123", clean: (v: string) => digits(v, 3), wrong: (v: string) => (v.length === 3 ? "" : "3 digits") },
} as const;
type FieldName = keyof typeof FIELDS;
const NAMES = Object.keys(FIELDS) as FieldName[];

const NOTIFY = ["Comments", "Mentions", "Releases"] as const;
const REGIONS = [
  { value: "fra", label: "Frankfurt", meta: "31 ms" },
  { value: "iad", label: "Washington", meta: "84 ms" },
  { value: "syd", label: "Sydney", meta: "212 ms" },
] as const;
const regionName = (value: string) => REGIONS.find((r) => r.value === value)?.label ?? value;

export const SinkForms = feature("sink-forms", {
  state: {
    name: text(),
    card: text(),
    expiry: text(),
    cvc: text(),
    country: text(),
    /** The fields that say what's wrong with them. */
    checked: list(text()),
    /** "form", "processing" or "approved". */
    payment: text("form"),
    notify: { ...list(text()), first: ["Mentions"] },
    region: text("fra"),
    nextRegion: text("fra"),
    regionOpen: flag(false),
    /** Percent, or 0 when nothing moves. */
    moving: number(0),
  },
  actions: {
    fill: {
      input: { field: text(), v: text() },
      run: (s, { field, v }) => {
        const name = field as FieldName;
        if (!FIELDS[name]) return;
        const next = FIELDS[name].clean(v);
        // A field that got shorter, or is full, is worth a check. Before that, it's just unfinished.
        const isWrong = FIELDS[name].wrong(next) !== "";
        if ((!isWrong || next.length < s[name].length) && !s.checked.includes(name)) s.checked.push(name);
        s[name] = next;
      },
    },
    setCountry: { input: { v: text() }, run: (s, { v }) => { s.country = v; } },
    pay: {
      run: (s) => {
        if (s.payment !== "form") return;
        s.checked = [...NAMES, "country"];
        if (s.country && NAMES.every((name) => !FIELDS[name].wrong(s[name]))) s.payment = "processing";
      },
    },
    payAgain: {
      run: (s) => {
        s.payment = "form";
        s.checked = [];
        for (const name of NAMES) s[name] = "";
        s.country = "";
      },
    },
    setNotify: { input: { names: list(text()) }, run: (s, { names }) => { s.notify = names; } },
    openRegion: { input: { open: flag() }, run: (s, { open }) => { s.regionOpen = open; if (open) s.nextRegion = s.region; } },
    pickRegion: { input: { v: text() }, run: (s, { v }) => { s.nextRegion = v; } },
    moveRegion: { run: (s) => { s.regionOpen = false; if (s.nextRegion !== s.region) s.moving = 1; } },
  },
  timers: {
    payment: { every: (s) => (s.payment === "processing" ? 1500 : null), run: (s) => { s.payment = "approved"; } },
    move: {
      every: (s) => (s.moving > 0 ? 60 : null),
      run: (s) => {
        s.moving += 3;
        if (s.moving < 100) return;
        s.moving = 0;
        s.region = s.nextRegion;
      },
    },
  },
  view: (s, a) => {
    const busy = s.payment === "processing";
    const field = (name: FieldName) => {
      const { label, placeholder, wrong } = FIELDS[name];
      return (
        <Field key={name} id={`sink-pay-${name}-field`} label={label} error={(s.checked.includes(name) && wrong(s[name])) || undefined}>
          <Input id={`sink-pay-${name}`} label={label} placeholder={placeholder} value={s[name]} disabled={busy} onChange={(v) => a.fill({ field: name, v })} onSubmit={() => a.pay()} />
        </Field>
      );
    };
    return (
      <Grid columns={2} gap="md" label="Forms">
        <SinkCard label="Take a Payment" title="Take a payment." hint="Each field says what's wrong as soon as it knows." parts={["Field", "Input", "Select"]}>
          {s.payment === "approved" ? (
            <Stack gap="sm">
              <Text size="xl" serif role="status">Payment approved</Text>
              <Text size="sm" color="muted">{`$48.00 on the card that ends in ${s.card.slice(-4)}`}</Text>
              <Press id="sink-pay-again" label="Start over" variant="outline" onPress={() => a.payAgain()} />
            </Stack>
          ) : (
            <Stack gap="sm">
              {field("name")}
              {field("card")}
              <Grid columns={2} gap="sm">
                {field("expiry")}
                {field("cvc")}
              </Grid>
              <Field id="sink-pay-country-field" label="Country" error={s.checked.includes("country") && !s.country ? "Pick a country" : undefined}>
                <Select
                  id="sink-pay-country"
                  label="Country"
                  placeholder="Pick a country"
                  value={s.country}
                  disabled={busy}
                  options={["Canada", "France", "Japan", "United States"].map((label) => ({ value: label, label }))}
                  onChange={(v) => a.setCountry({ v })}
                />
              </Field>
              <Press id="sink-pay" label={busy ? "Processing…" : "Pay $48.00"} color="accent" width="fill" disabled={busy} onPress={() => a.pay()} />
            </Stack>
          )}
        </SinkCard>

        <Stack gap="md">
          <SinkCard label="Notifications" title="Choose what reaches you." hint="The parent follows its children, and changes them all." parts={["Checkbox", "mixed"]}>
            <Stack gap="xs">
              <Checkbox
                id="sink-notify-all"
                label="All notifications"
                checked={s.notify.length === NOTIFY.length ? true : s.notify.length > 0 ? "mixed" : false}
                onChange={() => a.setNotify({ names: s.notify.length === NOTIFY.length ? [] : [...NOTIFY] })}
              />
              <Stack gap="xs" indent="md">
                {NOTIFY.map((name) => (
                  <Checkbox
                    key={name}
                    id={`sink-notify-${name}`}
                    label={name}
                    checked={s.notify.includes(name)}
                    onChange={(on) => a.setNotify({ names: NOTIFY.filter((n) => (n === name ? on : s.notify.includes(n))) })}
                  />
                ))}
              </Stack>
            </Stack>
          </SinkCard>

          <SinkCard label="Move Region" title="Move the region." hint="The dialog keeps the focus and gives it back." parts={["Dialog", "Progress"]}>
            <Stack gap="sm">
              <Text size="xl" serif>{regionName(s.region)}</Text>
              {s.moving > 0 ? (
                <Progress label={`Migrating to ${regionName(s.nextRegion)}…`} value={s.moving} width={200} />
              ) : (
                <Press id="sink-region" label="Move region" variant="outline" onPress={() => a.openRegion({ open: true })} />
              )}
            </Stack>
            <Dialog
              id="sink-region-dialog"
              title="Move region"
              open={s.regionOpen}
              onDismiss={() => a.openRegion({ open: false })}
              footer={
                <Stack direction="row" gap="sm">
                  <Press label="Keep it" variant="outline" onPress={() => a.openRegion({ open: false })} />
                  <Press label="Move it" color="accent" disabled={s.nextRegion === s.region} onPress={() => a.moveRegion()} />
                </Stack>
              }
            >
              <RadioGroup id="sink-region-pick" label="Region" value={s.nextRegion} options={[...REGIONS]} onChange={(v) => a.pickRegion({ v })} />
            </Dialog>
          </SinkCard>
        </Stack>
      </Grid>
    );
  },
});
