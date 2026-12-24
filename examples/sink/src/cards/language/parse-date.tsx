// The same numbers are another day in another place.
import { feature, Input, SegmentedControl, Stack, Surface, text, Text } from "doomed";
import { Column } from "../../components/parts";
import { datePattern, formatDate, parseDate } from "../../dates";

const PLACES = ["en-US", "de-DE", "fr-FR", "ko-KR"].map((value) => ({ value, label: value }));

export const ParseDate = feature("language-parse-date", {
  state: { place: text("en-US"), typed: text("03.04.2027") },
  actions: {
    choose: { input: { place: text() }, run: (s, { place }) => { s.place = place; } },
    type: { input: { typed: text() }, run: (s, { typed }) => { s.typed = typed; } },
  },
  view: (s, a) => {
    const day = parseDate(s.typed, s.place);
    return (
      <Column maxWidth={270}>
        <SegmentedControl id="date-place" label="Locale of the date" options={PLACES} value={s.place} onChange={(place) => a.choose({ place })} />
        <Stack gap="xs">
          <Text size="sm" weight="medium">Return flight</Text>
          <Input label="Return flight" width="fill" placeholder={datePattern(s.place)} value={s.typed} onChange={(typed) => a.type({ typed })} />
        </Stack>
        <Surface color="surfaceHigh" border="none" radius="md" padding="xs">
          {day ? (
            <Stack direction="row" gap="sm" align="center"><Text size="sm" mono weight="bold">{day}</Text><Text size="xs" color="muted" role="status">{formatDate(day, s.place, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</Text></Stack>
          ) : (
            <Text size="sm" color="danger" role="status">{`Not a date in ${datePattern(s.place)}`}</Text>
          )}
        </Surface>
      </Column>
    );
  },
});
