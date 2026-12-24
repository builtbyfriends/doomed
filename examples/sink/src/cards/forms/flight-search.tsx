// Two airports that can swap, a kind of trip, and a search.
import { choice, Combobox, feature, flag, Icon, IconButton, SegmentedControl, Stack, Surface, Text, text } from "doomed";
import { Action } from "../../components/parts";

const AIRPORTS = [
  ["SFO", "San Francisco"],
  ["SEA", "Seattle"],
  ["JFK", "New York"],
  ["MEX", "Mexico City"],
  ["CDG", "Paris"],
  ["AMS", "Amsterdam"],
  ["KEF", "Reykjavík"],
  ["CPT", "Cape Town"],
  ["ICN", "Seoul"],
  ["SYD", "Sydney"],
].map(([value, city]) => ({ value: value!, label: `${city} (${value})` }));
const TRIPS = [
  { value: "round", label: "Round trip" },
  { value: "oneway", label: "One way" },
  { value: "multi", label: "Multi-city" },
] as const;
const WAYS = { round: "round-trip", oneway: "one-way", multi: "multi-city" };

export const FlightSearch = feature("forms-flight-search", {
  state: { trip: choice(["round", "oneway", "multi"]), from: text("SFO"), to: text(""), result: text(""), searching: flag(false) },
  actions: {
    setTrip: { input: { to: choice(["round", "oneway", "multi"]) }, run: (s, { to }) => { s.trip = to; } },
    choose: { input: { end: choice(["from", "to"]), airport: text() }, run: (s, { end, airport }) => { s[end] = airport; s.result = ""; } },
    swap: { run: (s) => { [s.from, s.to] = [s.to, s.from]; s.result = ""; } },
    search: {
      run: (s, _, { ui }) => {
        s.result = "";
        if (s.from && s.to) s.searching = true;
        else {
          s.result = "Choose both airports first.";
          ui.focus(s.to ? "From" : "To");
        }
      },
    },
  },
  timers: {
    search: {
      every: (s) => (s.searching ? 1000 : null),
      run: (s) => {
        s.searching = false;
        const seed = [...s.from, ...s.to].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
        s.result = `${(seed % 40) + 14} ${WAYS[s.trip]} fares from $${300 + ((seed * 7) % 520)}`;
      },
    },
  },
  view: (s, a) => (
    <Stack gap="md">
      <Stack direction="row"><SegmentedControl id="trip" label="Trip type" value={s.trip} options={TRIPS} onChange={(to) => a.setTrip({ to: to as typeof s.trip })} /></Stack>
      <Surface border="none" shadow="md" padding="xs">
        <Stack direction="row" gap="xs" align="center">
          <Icon name="airplane-takeoff-fill" size={20} color="muted" />
          <Stack width="fill" gap="none">
            <Text size="xs" color="muted">From</Text>
            <Combobox variant="plain" id="flight-from" label="From" placeholder="City or airport" value={s.from} options={AIRPORTS} empty="No airports match." onChange={(airport) => a.choose({ end: "from", airport })} />
          </Stack>
          <IconButton id="flight-swap" icon="arrows-left-right" variant="outline" round label="Swap origin and destination" onPress={() => a.swap()} />
          <Icon name="airplane-landing-fill" size={20} color="muted" />
          <Stack width="fill" gap="none">
            <Text size="xs" color="muted">To</Text>
            <Combobox variant="plain" id="flight-to" label="To" placeholder="City or airport" value={s.to} options={AIRPORTS} empty="No airports match." onChange={(airport) => a.choose({ end: "to", airport })} />
          </Stack>
          <Action id="flight-search" label="Search flights" says={s.searching ? "Searching" : "Search"} icon={s.searching ? "circle-notch" : "magnifying-glass"} onPress={() => a.search()} />
        </Stack>
      </Surface>
      <Text size="sm" color="muted" role="status">{s.result || " "}</Text>
    </Stack>
  ),
});
