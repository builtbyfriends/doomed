import { Badge, Card, feature, flag, Grid, Input, Press, Stack, Surface, Text, text } from "doomed";

const QUEUE_ITEMS = [
  { id: "q-1", title: "Verify spring damping", tag: "Physics" },
  { id: "q-2", title: "Inspect motion entropy", tag: "Audit" },
  { id: "q-3", title: "Calibrate reduced motion", tag: "A11y" },
  { id: "q-4", title: "Tune Fitts cursor pace", tag: "Pointer" },
];

const CALM_GRID = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta"];
const SCATTERED_GRID = ["Zeta", "Delta", "Beta", "Epsilon", "Alpha", "Gamma"];

export const Choreography = feature("choreography", {
  state: {
    showBanner: flag(false),
    scattered: flag(false),
    query: text(""),
  },
  actions: {
    toggleBanner: {
      run: (s) => {
        s.showBanner = !s.showBanner;
      },
    },
    toggleScatter: {
      run: (s) => {
        s.scattered = !s.scattered;
      },
    },
    setQuery: {
      input: { query: text() },
      run: (s, { query }) => {
        s.query = query;
      },
    },
  },
  checks: {
    "Filter query stays bounded": (s) => s.query.length <= 200,
  },
  view(s, a) {
    const q = s.query.trim().toLowerCase();
    const visibleQueue = QUEUE_ITEMS.filter((item) => !q || item.title.toLowerCase().includes(q));
    const cards = s.scattered ? SCATTERED_GRID : CALM_GRID;

    return (
      <Stack gap="md">
        <Stack direction="row" gap="sm" align="center">
          <Press label={s.showBanner ? "Dismiss Banner" : "Insert Banner"} color="accent" onPress={() => a.toggleBanner()} />
          <Press label={s.scattered ? "Restore Grid" : "Scatter Grid"} onPress={() => a.toggleScatter()} />
          <Badge label={s.scattered ? "Chaotic" : "Coherent"} color={s.scattered ? "warning" : "success"} />
        </Stack>

        <Input label="Filter Queue" placeholder="Type to filter rows cleanly..." value={s.query} onChange={(query) => a.setQuery({ query })} />

        {s.showBanner && (
          <Surface key="priority-banner" motion="spatial" color="info" padding="sm">
            <Text role="status">Priority alert inserted — all rows below glide together in one common-fate group.</Text>
          </Surface>
        )}

        <Surface label="Coherent Queue" padding="sm">
          <Stack gap="xs">
            {visibleQueue.map((item) => (
              <Surface key={item.id} motion="spatial" color="surfaceLow" padding="xs">
                <Stack direction="row" spread align="center">
                  <Text>{item.title}</Text>
                  <Badge label={item.tag} color="info" />
                </Stack>
              </Surface>
            ))}
            {visibleQueue.length === 0 && <Text color="muted">No queue items match that filter.</Text>}
          </Stack>
        </Surface>

        <Card label="Choreography Grid" title="6-Card Spatial Grid">
          <Grid columns={3} gap="sm">
            {cards.map((name) => (
              <Surface key={`card-${name}`} motion="spatial" color={s.scattered ? "surfaceHigh" : "surfaceLow"} padding="md">
                <Text weight="bold">{name}</Text>
              </Surface>
            ))}
          </Grid>
        </Card>
      </Stack>
    );
  },
});
