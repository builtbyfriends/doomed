// Layer 3A feature: Display kit + Inputs & Controls (Toggle, Switch, Checkbox, Slider, NumberInput, Select, Combobox, Calendar, DatePicker).
import {
  Badge,
  Banner,
  Calendar,
  Card,
  Checkbox,
  Combobox,
  DatePicker,
  EmptyState,
  feature,
  FieldRow,
  flag,
  NumberInput,
  Progress,
  Section,
  Select,
  Slider,
  Stack,
  Switch,
  Text,
  text,
  Toggle,
  number,
} from "doomed";

export const Controls = feature("controls", {
  state: {
    airplane: flag(false),
    focusMode: flag(true),
    permRead: flag(true),
    permWrite: flag(false),
    qty: number(3),
    volume: number(65),
    role: text("engineer"),
    target: text("macos"),
    date: text("2026-06-15"),
    bannerAck: flag(false),
  },
  actions: {
    setAirplane: { input: { v: flag() }, run: (s, { v }) => { s.airplane = v; } },
    setFocusMode: { input: { v: flag() }, run: (s, { v }) => { s.focusMode = v; } },
    setPermRead: { input: { v: flag() }, run: (s, { v }) => { s.permRead = v; } },
    setPermWrite: { input: { v: flag() }, run: (s, { v }) => { s.permWrite = v; } },
    setAllPerms: {
      input: { v: flag() },
      run: (s, { v }) => {
        s.permRead = v;
        s.permWrite = v;
      },
    },
    setQty: { input: { v: number() }, run: (s, { v }) => { s.qty = Math.max(1, Math.min(20, v)); } },
    setVolume: { input: { v: number() }, run: (s, { v }) => { s.volume = Math.max(0, Math.min(100, v)); } },
    setRole: { input: { v: text() }, run: (s, { v }) => { s.role = v; } },
    setTarget: { input: { v: text() }, run: (s, { v }) => { s.target = v; } },
    setDate: { input: { v: text() }, run: (s, { v }) => { s.date = v; } },
    ackBanner: { run: (s) => { s.bannerAck = !s.bannerAck; } },
  },
  checks: {
    "quantity within 1..20": (s) => s.qty >= 1 && s.qty <= 20,
    "volume within 0..100": (s) => s.volume >= 0 && s.volume <= 100,
  },
  view: (s, a) => {
    const enabledCount = (s.permRead ? 1 : 0) + (s.permWrite ? 1 : 0);
    const parentChecked: boolean | "mixed" = enabledCount === 2 ? true : enabledCount === 0 ? false : "mixed";

    return (
      <Stack gap="md" label="Layer 3A Controls">
        <Section title="Display Kit" subtitle="Badge, Banner, Progress, FieldRow, and EmptyState">
          <Stack direction="row" gap="xs">
            <Badge label="accent" color="accent" />
            <Badge label="info" color="info" />
            <Badge label="success" color="success" />
            <Badge label="warning" color="warning" />
            <Badge label="danger" color="danger" />
          </Stack>
          <Banner
            title="Live Token Banner"
            message={s.bannerAck ? "Acknowledged! Click again to reset." : "Inherits WCAG AA contrast automatically."}
            color={s.bannerAck ? "success" : "info"}
            action={{ label: s.bannerAck ? "Reset Banner" : "Acknowledge", onPress: () => a.ackBanner() }}
          />
          <Progress label="Build Progress" value={s.volume} max={100} width={320} color="accent" />
          <FieldRow label="Active Role" value={s.role} />
          <EmptyState title="EmptyState Preview" detail="Use for zero-data screens with a clear primary action." />
        </Section>

        <Card title="Switch, Toggle & Tri-State Checkbox" subtitle="Boolean and mixed indeterminate ARIA controls">
          <Stack gap="sm">
            <Stack direction="row" gap="md" align="center">
              <Switch id="pg-switch" label="Airplane Mode" checked={s.airplane} onChange={(v) => a.setAirplane({ v })} />
              <Toggle id="pg-toggle" label="Focus Mode" checked={s.focusMode} onChange={(v) => a.setFocusMode({ v })} />
            </Stack>
            <Checkbox
              id="pg-perm-all"
              label="Select All Permissions"
              checked={parentChecked}
              onChange={(v) => a.setAllPerms({ v })}
            />
            <Stack direction="row" gap="md" align="center" indent="sm">
              <Checkbox id="pg-perm-r" label="Read Access" checked={s.permRead} onChange={(v) => a.setPermRead({ v })} />
              <Checkbox id="pg-perm-w" label="Write Access" checked={s.permWrite} onChange={(v) => a.setPermWrite({ v })} />
              <Text size="xs" color="muted">{`${enabledCount} of 2 enabled`}</Text>
            </Stack>
          </Stack>
        </Card>

        <Card title="Slider, NumberInput, Select & Combobox" subtitle="Range scrubbing, clamped steppers, anchored dropdown, and filterable search">
          <Stack gap="sm">
            <Stack direction="row" gap="md" align="center">
              <Slider
                id="pg-slider"
                label="Master Volume"
                value={s.volume}
                min={0}
                max={100}
                step={5}
                onChange={(v) => a.setVolume({ v })}
              />
              <NumberInput
                id="pg-qty"
                label="Quantity"
                value={s.qty}
                min={1}
                max={20}
                step={1}
                onChange={(v) => a.setQty({ v })}
              />
              <Text size="sm" mono>{`Qty: ${s.qty}`}</Text>
            </Stack>

            <Stack direction="row" gap="md" align="center">
              <Select
                id="pg-role"
                label="Role"
                value={s.role}
                options={[
                  { value: "engineer", label: "Engineer" },
                  { value: "designer", label: "Designer" },
                  { value: "pm", label: "Product Manager" },
                  { value: "archived", label: "Archived Role", disabled: true },
                ]}
                onChange={(v) => a.setRole({ v })}
              />
              <Text size="xs" mono color="muted">{`Role: ${s.role}`}</Text>

              <Combobox
                id="pg-target"
                label="Runtime Target"
                placeholder="Filter targets..."
                value={s.target}
                options={[
                  { value: "macos", label: "macOS Native" },
                  { value: "web", label: "Browser Web" },
                  { value: "linux", label: "Linux X11" },
                  { value: "windows", label: "Windows Direct2D" },
                ]}
                onChange={(v) => a.setTarget({ v })}
              />
              <Text size="xs" mono color="muted">{`Target: ${s.target}`}</Text>
            </Stack>
          </Stack>
        </Card>

        <Card title="Calendar & DatePicker" subtitle="Deterministic zero-Date Gregorian grid + anchored popover date picker">
          <Stack direction="row" gap="md" align="start">
            <Calendar id="pg-calendar" label="Inline Calendar" value={s.date} onChange={(v) => a.setDate({ v })} />
            <Stack gap="sm">
              <DatePicker id="pg-datepicker" label="Ship Date" value={s.date} onChange={(v) => a.setDate({ v })} />
              <Text size="sm" mono>{`Selected ISO Date: ${s.date}`}</Text>
            </Stack>
          </Stack>
        </Card>
      </Stack>
    );
  },
});
