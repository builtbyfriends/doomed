// Two airports that can swap, a kind of trip, and a search.
import { choice, Combobox, feature, flag, Stack, Text, text, ToggleGroup } from "doomed";
import { Action, Labeled, Tool } from "../../components/parts";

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
  { id: "round", label: "Round trip" },
  { id: "oneway", label: "One way" },
  { id: "multi", label: "Multi-city" },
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
      <ToggleGroup id="trip" label="Trip type" value={s.trip} items={TRIPS} onChange={([to]) => a.setTrip({ to: (to ?? s.trip) as typeof s.trip })} />
      <Stack direction="row" gap="xs" align="end">
        <Stack width="fill" gap="xs">
          <Labeled icon="airplane-takeoff" size="xs" color="muted">From</Labeled>
          <Combobox id="flight-from" label="From" placeholder="City or airport" value={s.from} options={AIRPORTS} onChange={(airport) => a.choose({ end: "from", airport })} />
        </Stack>
        <Tool id="flight-swap" icon="arrows-left-right" label="Swap origin and destination" onPress={() => a.swap()} />
        <Stack width="fill" gap="xs">
          <Labeled icon="airplane-landing" size="xs" color="muted">To</Labeled>
          <Combobox id="flight-to" label="To" placeholder="City or airport" value={s.to} options={AIRPORTS} onChange={(airport) => a.choose({ end: "to", airport })} />
        </Stack>
        <Action id="flight-search" label="Search flights" says={s.searching ? "Searching" : "Search"} icon={s.searching ? "circle-notch" : "magnifying-glass"} onPress={() => a.search()} />
      </Stack>
      <Text size="sm" color="muted" role="status">{s.result || " "}</Text>
    </Stack>
  ),
});
