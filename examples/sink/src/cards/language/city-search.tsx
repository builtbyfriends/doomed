// Search that accepts missing letters and accents, with three ways to match.
import { choice, feature, Input, matchLetters, type MatchMode, matchPieces, matchScore, Meter, number, Press, Scroll, SegmentedControl, Stack, text, Text } from "doomed";
import { Framed } from "../../components/parts";
import { clockIn } from "../../dates";

const CITIES = [["Santiago", "Chile", "America/Santiago"], ["San Juan", "Puerto Rico", "America/Puerto_Rico"], ["Santorini", "Greece", "Europe/Athens"], ["Busan", "South Korea", "Asia/Seoul"], ["Santa Marta", "Colombia", "America/Bogota"], ["Saint Petersburg", "Russia", "Europe/Moscow"], ["Kyoto", "Japan", "Asia/Tokyo"], ["Reykjavík", "Iceland", "Atlantic/Reykjavik"], ["São Paulo", "Brazil", "America/Sao_Paulo"], ["Kraków", "Poland", "Europe/Warsaw"], ["Marrakesh", "Morocco", "Africa/Casablanca"], ["Tbilisi", "Georgia", "Asia/Tbilisi"], ["Vancouver", "Canada", "America/Vancouver"], ["Cape Town", "South Africa", "Africa/Johannesburg"], ["Kathmandu", "Nepal", "Asia/Kathmandu"], ["Hanoi", "Vietnam", "Asia/Ho_Chi_Minh"], ["Auckland", "New Zealand", "Pacific/Auckland"], ["Istanbul", "Türkiye", "Europe/Istanbul"], ["Oaxaca", "Mexico", "America/Mexico_City"], ["Tallinn", "Estonia", "Europe/Tallinn"], ["Zanzibar", "Tanzania", "Africa/Dar_es_Salaam"], ["Muscat", "Oman", "Asia/Muscat"], ["Honolulu", "Hawaii", "Pacific/Honolulu"], ["Montevideo", "Uruguay", "America/Montevideo"]].map(([name, country, zone]) => ({ name: name!, country: country!, zone: zone! }));
const MODES: { value: MatchMode; label: string }[] = [{ value: "fuzzy", label: "Fuzzy" }, { value: "startsWith", label: "Starts with" }, { value: "contains", label: "Contains" }];

function resultsFor(query: string, mode: MatchMode) {
  return CITIES.flatMap((city) => { const found = matchLetters(city.name, query, mode); return found ? [{ ...city, found, score: matchScore(city.name, found) }] : []; })
    .sort((a, b) => b.score - a.score)
    .slice(0, 7);
}

export const CitySearch = feature("language-city-search", {
  state: { query: text("san"), mode: choice(["fuzzy", "startsWith", "contains"]), at: number(0), picked: text("Kyoto"), now: number(0) },
  actions: {
    search: { input: { query: text() }, run: (s, { query }) => { s.query = query; s.at = 0; } },
    match: { input: { mode: choice(["fuzzy", "startsWith", "contains"]) }, run: (s, { mode }) => { s.mode = mode; s.at = 0; } },
    point: { input: { at: number() }, run: (s, { at }) => { s.at = Math.max(0, Math.min(resultsFor(s.query, s.mode).length - 1, at)); } },
    pick: { input: { name: text() }, run: (s, { name }) => { s.picked = name; } },
  },
  timers: { clock: { every: (s) => (s.now ? 5000 : 1), run: (s, { now }) => { s.now = Math.floor(now / 60_000) * 60_000; } } },
  view: (s, a) => {
    const results = resultsFor(s.query, s.mode);
    const next = CITIES.find(({ name }) => name === s.picked)!;
    return (
      <Stack gap="sm">
        <Stack direction="row" gap="sm" align="center" start={<SegmentedControl id="match" label="Match mode" options={MODES} value={s.mode} onChange={(mode) => a.match({ mode })} />} end={<Text size="sm" color="muted" role="status">{`Next stop ${s.picked} ${clockIn(next.zone, s.now).time}`}</Text>} />
        <Framed icon="magnifying-glass" end={<Text size="xs" color="muted">{`${results.length} of ${CITIES.length}`}</Text>}>
          <Input
            id="city"
            label="Search cities"
            variant="plain"
            width="fill"
            value={s.query}
            a11y={{ role: "combobox", expanded: true, controls: "cities", activeDescendant: results[s.at] && `city-${s.at}` }}
            onChange={(query) => a.search({ query })}
            onKey={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") a.point({ at: s.at + (e.key === "ArrowDown" ? 1 : -1) });
              else if (e.key === "Enter" && results[s.at]) a.pick({ name: results[s.at]!.name });
              else return;
              return true;
            }}
          />
        </Framed>
        <Scroll id="cities" label="Cities" a11y={{ role: "listbox" }} maxHeight={330} gap="none">
          {results.map(({ name, country, zone, found, score }, i) => {
            const clock = clockIn(zone, s.now);
            return (
              <Press key={name} id={`city-${i}`} label={name} variant="ghost" width="fill" selected={i === s.at} a11y={{ role: "option", checked: name === s.picked }} onHoverChange={(on) => { if (on) a.point({ at: i }); }} onPress={() => a.pick({ name })}>
                <Stack
                  direction="row"
                  gap="md"
                  align="center"
                  start={
                    <Stack direction="row" gap="sm" align="center">
                      <Stack direction="row" gap="none">{matchPieces(name.replaceAll(" ", "\u00a0"), found).map((piece, key) => <Text key={key} size="sm" weight={piece.hit ? "bold" : "regular"} color={piece.hit ? "accent" : "text"}>{piece.text}</Text>)}</Stack>
                      <Text size="xs" color="muted">{country}</Text>
                    </Stack>
                  }
                  end={<Stack direction="row" gap="md" align="center"><Stack maxWidth={64}><Meter bare id={`score-${i}`} label={`How well ${name} matches`} value={score} min={0} max={1} /></Stack><Text size="xs" mono>{clock.time}</Text><Text size="xs" mono color="muted">{clock.offset}</Text></Stack>}
                />
              </Press>
            );
          })}
          {!results.length && <Text size="sm" color="muted" align="center">{`No city matches “${s.query}”.`}</Text>}
        </Scroll>
      </Stack>
    );
  },
});
