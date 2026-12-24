// Cards of each size in a Bento, with controls in them.
import {
  Avatar,
  Bento,
  BentoCard,
  Checkbox,
  Choice,
  Press,
  RadioGroup,
  ReorderList,
  Slider,
  Stack,
  Switch,
  Text,
} from "doomed";

const COLUMNS: Record<string, number> = { "4 Columns": 4, "3 Columns": 3, "2 Columns": 2 };

export function BentoStory({ preset, disabled, s, a }: { preset: string; disabled: boolean; s: any; a: any }) {
  return (
    <Bento label="Bento Example" columns={COLUMNS[preset] ?? 4} minColumnWidth={200}>
      <BentoCard size="wide" title="Pick a plan." detail="Arrow keys move in the group." tags={["RadioGroup"]}>
        <RadioGroup
          id="bento-plan"
          label="Plan"
          variant="cards"
          orientation="horizontal"
          disabled={disabled}
          value={s.plan}
          options={[
            { value: "free", label: "Free", meta: "$0" },
            { value: "pro", label: "Pro", meta: "$20" },
            { value: "team", label: "Team", meta: "$45" },
          ]}
          onChange={(v) => a.setPlan({ v })}
        />
      </BentoCard>
      <BentoCard color="accent" title="Set the volume." detail="Drag or use the arrow keys." tags={["Slider"]}>
        <Text size="xl" serif align="center">{`${s.volume}%`}</Text>
        <Slider id="bento-volume" label="Volume" disabled={disabled} min={0} max={100} value={s.volume} onChange={(v) => a.setVolume({ v })} />
      </BentoCard>
      <BentoCard size="tall" title="Put it in order." detail="Drag a row." tags={["ReorderList"]}>
        <ReorderList
          id="bento-order"
          label="Layers"
          items={(s.order as string[]).map((name) => ({ id: name, label: name }))}
          onReorder={(next) => a.setOrder({ items: next.map(({ id }) => id) })}
        />
      </BentoCard>
      <BentoCard color="contrast" title="Count it." detail="One press, one step." tags={["Press"]}>
        <Stack align="center" gap="sm">
          <Text size="xl" serif>{String(s.clicks)}</Text>
          <Press label="Add one" variant="outline" disabled={disabled} onPress={() => a.click({ mods: "" })} />
        </Stack>
      </BentoCard>
      <BentoCard color="success" title="Go offline." tags={["Switch", "Checkbox"]}>
        <Switch id="bento-airplane" label="Airplane mode" checked={s.airplane} disabled={disabled} onChange={(v) => a.setAirplane({ v })} />
        <Checkbox id="bento-read" label="Keep a copy" checked={s.permRead} disabled={disabled} onChange={(v) => a.setPermRead({ v })} />
      </BentoCard>
      <BentoCard color="surfaceLow" title="Choose the density." tags={["Choice"]}>
        <Stack align="center">
          <Choice label="Card density" value={s.density} options={["comfortable", "compact"]} disabled={disabled} onChange={(v) => a.setDensity({ v })} />
        </Stack>
      </BentoCard>
      <BentoCard size="full" color="surfaceLow">
        <Stack
          direction="row"
          align="center"
          start={<Text size="sm" color="muted">A full card is only as high as its content.</Text>}
          end={<Avatar name="Ada Lovelace" size={28} />}
        />
      </BentoCard>
    </Bento>
  );
}
