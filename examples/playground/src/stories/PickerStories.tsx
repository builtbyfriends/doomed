// Layer 3 Picker & Range Storybook canvases (Radio/Checkbox, Switch/ToggleGroup, Sliders/Rating, Calendar/DatePicker, File/Cropper).
import {
  Calendar,
  Checkbox,
  CheckboxGroup,
  DatePicker,
  Divider,
  FileInput,
  ImageCropper,
  NumberInput,
  Press,
  RadioGroup,
  RangeSlider,
  Rating,
  Slider,
  Stack,
  Switch,
  Text,
  Toggle,
  ToggleGroup,
} from "doomed";
import type { StoryRenderProps } from "./FoundationsStories";

export function PickerStory({ storyId, preset, disabled, multi, orientation, tone, s, a }: StoryRenderProps) {
  if (storyId === "radio-checkbox") {
    const enabledCount = (s.permRead ? 1 : 0) + (s.permWrite ? 1 : 0);
    const parentChecked: boolean | "mixed" = enabledCount === 2 ? true : enabledCount === 0 ? false : "mixed";
    return (
      <Stack gap="md">
        <RadioGroup
          id="sb-radio"
          label="Tier Plan"
          orientation={orientation}
          disabled={disabled}
          value={s.plan}
          options={[
            { value: "free", label: "Starter" },
            { value: "pro", label: "Pro" },
            { value: "legacy", label: "Legacy", disabled: true },
            { value: "ent", label: "Enterprise" },
          ]}
          onChange={(v) => a.setPlan({ v })}
        />
        <Divider />
        <Stack direction="row" gap="lg" align="start">
          <Stack gap="xs">
            <Checkbox id="sb-perm-all" label="Select All Permissions" disabled={disabled} checked={parentChecked} onChange={(v) => a.setAllPerms({ v })} />
            <Stack direction="row" gap="md" align="center" indent="sm">
              <Checkbox id="sb-perm-r" label="Read Access" disabled={disabled} checked={s.permRead} onChange={(v) => a.setPermRead({ v })} />
              <Checkbox id="sb-perm-w" label="Write Access" disabled={disabled} checked={s.permWrite} onChange={(v) => a.setPermWrite({ v })} />
            </Stack>
            <Text size="xs" color="muted">{`${enabledCount} of 2 enabled`}</Text>
          </Stack>
          <CheckboxGroup
            id="sb-cbg"
            label="API Scopes"
            orientation={orientation}
            disabled={disabled}
            values={s.scopes}
            options={[
              { value: "read", label: "Read Scope" },
              { value: "write", label: "Write Scope" },
            ]}
            onChange={(vs) => a.setScopes({ vs })}
          />
        </Stack>
      </Stack>
    );
  }

  if (storyId === "switch-toggle") {
    const tgMode = multi || preset === "Multiple" ? "multiple" : "single";
    return (
      <Stack gap="md">
        <Stack direction="row" gap="lg" align="center">
          <Switch id="sb-switch" label="Airplane Mode" disabled={disabled} checked={s.airplane} onChange={(v) => a.setAirplane({ v })} />
          <Toggle id="sb-toggle" label="Focus Mode" disabled={disabled} checked={s.focusMode} onChange={(v) => a.setFocusMode({ v })} />
        </Stack>
        <Divider />
        <Stack gap="xs">
          <ToggleGroup
            id="sb-togglegroup"
            label="Text Format"
            mode={tgMode}
            orientation={orientation}
            disabled={disabled}
            values={s.styles}
            items={[
              { id: "bold", label: "Bold" },
              { id: "italic", label: "Italic" },
              { id: "mono", label: "Mono" },
            ]}
            onChange={(vs) => a.setStyles({ vs })}
          />
          <Text size="xs" mono color="muted">{`Mode: ${tgMode} · Active: ${s.styles.join(", ") || "none"}`}</Text>
        </Stack>
      </Stack>
    );
  }

  if (storyId === "sliders-rating") {
    return (
      <Stack gap="md">
        <Stack direction="row" gap="lg" align="center">
          <Slider id="sb-slider" label="Master Volume" color={tone} disabled={disabled} value={s.volume} min={0} max={100} step={5} onChange={(v) => a.setVolume({ v })} />
          <RangeSlider id="sb-range" label="Price Band" color={tone} disabled={disabled} value={[s.priceMin, s.priceMax]} min={0} max={100} step={5} onChange={([lo, hi]) => a.setPrice({ lo, hi })} />
        </Stack>
        <Divider />
        <Stack direction="row" gap="lg" align="center">
          <NumberInput id="sb-qty" label="Quantity" disabled={disabled} value={s.qty} min={1} max={20} step={1} onChange={(v) => a.setQty({ v })} />
          <Text size="sm" mono>{`Qty: ${s.qty}`}</Text>
          <Rating id="sb-rating" label="Quality Score" disabled={disabled} value={s.rating} max={5} onChange={(v) => a.setRating({ v })} />
          <Text size="xs" mono color="muted">{`${s.rating}/5 stars`}</Text>
        </Stack>
      </Stack>
    );
  }

  if (storyId === "calendar-datepicker") {
    const mode = preset === "Range" ? "range" : preset === "Multiple" || multi ? "multiple" : "single";
    const activeRange = { start: s.rangeStart || null, end: s.rangeEnd || null };
    return (
      <Stack direction="row" gap="lg" align="start">
        <Calendar
          id="sb-calendar"
          label="Inline Calendar"
          mode={mode}
          value={s.date}
          defaultValue="2026-06-01"
          range={activeRange}
          dates={s.multiDates}
          onChange={(v) => a.setDate({ v })}
          onRangeChange={(r) => a.setRange({ a: r.start ?? "", b: r.end ?? "" })}
          onDatesChange={(ds) => a.setMultiDates({ ds })}
        />
        <Stack gap="sm">
          <DatePicker
            id="sb-datepicker"
            label="Ship Date"
            mode={mode}
            disabled={disabled}
            value={s.date}
            defaultValue="2026-06-01"
            range={activeRange}
            dates={s.multiDates}
            onChange={(v) => a.setDate({ v })}
            onRangeChange={(r) => a.setRange({ a: r.start ?? "", b: r.end ?? "" })}
            onDatesChange={(ds) => a.setMultiDates({ ds })}
          />
          <Text size="xs" mono color="muted">
            {mode === "range"
              ? `Range: ${s.rangeStart || "—"} → ${s.rangeEnd || "—"}`
              : mode === "multiple"
                ? `Dates (${s.multiDates.length}): ${s.multiDates.join(", ")}`
                : `Selected ISO Date: ${s.date}`}
          </Text>
        </Stack>
      </Stack>
    );
  }

  return (
    <Stack direction="row" gap="lg" align="start">
      <Stack gap="sm" width="fill">
        <FileInput
          id="sb-file"
          label="Release Assets"
          accept={[".png", ".pdf"]}
          maxBytes={2048}
          disabled={disabled}
          files={s.files}
          onFilesChange={(files) => a.setFiles({ fs: files.map(({ name, size }) => ({ name, size })) })}
        />
        <Press label="Attach Sample Files" variant="outline" compact disabled={disabled} onPress={() => a.addSampleFile()} />
      </Stack>
      <Stack gap="xs" width="fill">
        <ImageCropper
          id="sb-cropper"
          label="Cover Crop"
          width={260}
          height={130}
          onCropChange={(c) => a.setCrop({ summary: `${c.width}×${c.height} @ ${Math.round(c.zoom * 100)}% (${c.x},${c.y})` })}
        />
        <Text size="xs" mono color="muted">{`Crop: ${s.cropSummary}`}</Text>
      </Stack>
    </Stack>
  );
}
