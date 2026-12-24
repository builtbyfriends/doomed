// One month in three places: another first day, other names and other digits.
import { Canvas, feature, SegmentedControl, Stack, text, Text } from "doomed";
import { monthShapes } from "../../components/month";
import { Column } from "../../components/parts";
import { dayNames, firstDayOf, formatDate } from "../../dates";

const PLACES = [{ value: "en-US", label: "New York" }, { value: "de-DE", label: "Berlin" }, { value: "ar-EG", label: "Cairo" }];
const MONTH = "2026-12-01";

export const Weeks = feature("language-weeks", {
  state: { place: text("de-DE") },
  actions: { choose: { input: { place: text() }, run: (s, { place }) => { s.place = place; } } },
  view: (s, a) => {
    const first = firstDayOf(s.place);
    const rtl = s.place.startsWith("ar");
    const title = <Text size="sm" weight="bold">{`${formatDate(MONTH, s.place, { month: "long" })} ${formatDate(MONTH, s.place, { year: "numeric" })}`}</Text>;
    const starts = <Text size="xs" color="muted">{`Starts ${dayNames("en-US", 0, "long")[first]!}`}</Text>;
    return (
      <Column maxWidth={250} gap="xs">
        <SegmentedControl id="week-place" label="Place" options={PLACES} value={s.place} onChange={(place) => a.choose({ place })} />
        <Stack direction="row" align="center" start={rtl ? starts : title} end={rtl ? title : starts} />
        <Canvas plain label="December 2026" width={250} height={132} shapes={monthShapes({ month: MONTH, locale: s.place, first, x: 0, y: 0, cell: 35.7, row: 22, rtl }, () => ({}))} />
      </Column>
    );
  },
});
