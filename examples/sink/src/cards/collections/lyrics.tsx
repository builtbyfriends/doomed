// Lyrics. The line in the middle is the one to sing.
import { feature, number, Scroll, Stack, Text } from "doomed";
import { Labeled } from "../../components/parts";

const VERSES = [
  ["The freight yard hums in a minor key", "Sodium light on the overpass", "You fold the map the wrong way round", "And we laugh till the windows fog"],
  ["Four in the morning, northbound", "Every town just a name and a bell", "Keep the radio low, keep the heater on", "We’ll be home before the gulls"],
  ["Somewhere a baker lifts the shutters", "Somewhere a ferry starts its turn", "I count the poles like rosary beads", "You sleep with your boots still on"],
  ["Four in the morning, northbound", "Nothing ahead but the long white line", "If the road runs out, we’ll walk it", "We’ll be home before the gulls"],
];
const LINE = 26;
const LINES = VERSES.flatMap((verse, i) => (i ? ["", ...verse] : verse));

export const Lyrics = feature("collections-lyrics", {
  state: { top: number(0) },
  actions: { scroll: { input: { top: number() }, run: (s, { top }) => { s.top = top; } } },
  view: (s, a) => {
    const now = Math.round(s.top / LINE) + 2;
    return (
      <Stack gap="sm">
        <Labeled icon="music-note" size="xs" color="muted">Four in the Morning, Northbound</Labeled>
        <Scroll label="Lyrics" maxHeight={150} gap="none" onScroll={(top) => a.scroll({ top })}>
          {LINES.map((line, i) => <Stack key={i} gap="none"><Text size="md" serif color={i === now ? "text" : "muted"} weight={i === now ? "bold" : "regular"}>{line || " "}</Text></Stack>)}
        </Scroll>
      </Stack>
    );
  },
});
