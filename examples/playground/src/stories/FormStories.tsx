// Layer 3 Form & Input Storybook canvases (Select/Combobox, Field/Autocomplete, Otp/Date/Time, Tags/Color).
import {
  Autocomplete,
  ColorPicker,
  Combobox,
  DateInput,
  Divider,
  Field,
  Input,
  OtpInput,
  Select,
  Stack,
  TagsInput,
  Text,
  TimeInput,
} from "doomed";
import type { StoryRenderProps } from "./FoundationsStories";
import { PickerStory } from "./PickerStories";

export function FormStory(props: StoryRenderProps) {
  const { storyId, preset, disabled, multi, s, a } = props;

  if (storyId === "select-combobox") {
    const isMulti = multi || preset === "Multi-Select";
    return (
      <Stack direction="row" gap="lg" align="start">
        <Stack gap="xs">
          <Text size="xs" weight="bold" color="muted">{isMulti ? "MULTI-SELECT DROPDOWN" : "SINGLE SELECT DROPDOWN"}</Text>
          {isMulti ? (
            <Select
              id="sb-regions"
              label="Regions"
              multiple
              disabled={disabled}
              values={s.regions}
              options={[
                { value: "us", label: "US East" },
                { value: "eu", label: "EU West" },
                { value: "ap", label: "Asia Pacific" },
              ]}
              onValuesChange={(vs) => a.setRegions({ vs })}
            />
          ) : (
            <Select
              id="sb-role"
              label="Role"
              disabled={disabled}
              value={s.role}
              options={[
                { value: "engineer", label: "Engineer" },
                { value: "designer", label: "Designer" },
                { value: "pm", label: "Product Manager" },
                { value: "archived", label: "Archived Role", disabled: true },
              ]}
              onChange={(v) => a.setRole({ v })}
            />
          )}
          <Text size="xs" mono color="muted">
            {isMulti ? `Regions: ${s.regions.join(", ") || "none"}` : `Role: ${s.role}`}
          </Text>
        </Stack>

        <Stack gap="xs">
          <Text size="xs" weight="bold" color="muted">FILTERABLE COMBOBOX</Text>
          <Combobox
            id="sb-target"
            label="Runtime Target"
            placeholder="Filter targets..."
            disabled={disabled}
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
    );
  }

  if (storyId === "field-autocomplete") {
    const emailErr = preset === "Error State" || !s.email.includes("@") ? "Enter a valid work email address" : undefined;
    return (
      <Stack direction="row" gap="lg" align="start">
        <Field
          id="sb-field-email"
          label="Work Email"
          description="Receives build alerts and release approvals."
          required
          error={emailErr}
        >
          <Input id="sb-email-in" label="Work Email" disabled={disabled} value={s.email} onChange={(v) => a.setEmail({ v })} />
        </Field>
        <Stack gap="xs">
          <Autocomplete
            id="sb-city"
            label="City"
            disabled={disabled}
            value={s.city}
            suggestions={["Austin", "Amsterdam", "Boston", "Berlin", "Tokyo"]}
            onChange={(v) => a.setCity({ v })}
          />
          <Text size="xs" mono color="muted">{`City value: ${s.city}`}</Text>
        </Stack>
      </Stack>
    );
  }

  if (storyId === "otp-date-time") {
    return (
      <Stack gap="md">
        <Stack direction="row" gap="md" align="center">
          <OtpInput
            id="sb-otp"
            label="Security PIN"
            length={4}
            masked={preset === "Masked PIN"}
            disabled={disabled}
            value={s.otp}
            onChange={(v) => a.setOtp({ v })}
            onComplete={(v) => a.completeOtp({ v })}
          />
          <Text size="xs" mono color={s.otpCompleted ? "success" : "muted"}>
            {s.otpCompleted ? `Verified PIN: ${s.otpCompleted}` : "Type or paste 4 digits"}
          </Text>
        </Stack>
        <Divider />
        <Stack direction="row" gap="lg" align="center">
          <Stack gap="xs">
            <DateInput id="sb-date-in" label="Release Date" disabled={disabled} value={s.birthDate} onChange={(v) => a.setBirthDate({ v })} />
            <Text size="xs" mono color="muted">{`ISO: ${s.birthDate} (ArrowUp/Down on segment)`}</Text>
          </Stack>
          <Stack gap="xs">
            <TimeInput id="sb-time-in" label="Deploy Window" disabled={disabled} value={s.alarmTime} onChange={(v) => a.setAlarmTime({ v })} />
            <Text size="xs" mono color="muted">{`24h: ${s.alarmTime}`}</Text>
          </Stack>
        </Stack>
      </Stack>
    );
  }

  if (storyId === "tags-color") {
    return (
      <Stack direction="row" gap="lg" align="start">
        <Stack gap="xs" width="fill">
          <TagsInput id="sb-tags" label="Keywords" disabled={disabled} values={s.tags} maxTags={6} onChange={(vs) => a.setTags({ vs })} />
          <Text size="xs" mono color="muted">{`Tags (${s.tags.length}): ${s.tags.join(", ")}`}</Text>
        </Stack>
        <Stack gap="xs" width="fill">
          <ColorPicker
            id="sb-color"
            label="Brand Accent"
            disabled={disabled}
            value={s.brandHex}
            presets={["#3b82f6", "#10b981", "#f59e0b", "#ef4444"]}
            onChange={(v) => a.setBrandHex({ v })}
          />
          <Text size="xs" mono color="muted">{`Selected hex: ${s.brandHex}`}</Text>
        </Stack>
      </Stack>
    );
  }

  return <PickerStory {...props} />;
}
