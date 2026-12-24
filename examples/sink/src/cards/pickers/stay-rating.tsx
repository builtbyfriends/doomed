// A rating in half stars, and two smaller ones in whole stars.
import { Divider, feature, number, Rating, Stack, Text } from "doomed";
import { Column, Ends } from "../../components/parts";

const WORDS = ["", "Poor", "Fair", "Good", "Very good", "Superb"];

export const StayRating = feature("forms-stay-rating", {
  state: { overall: number(4.5), clean: number(4), location: number(5) },
  actions: {
    rate: { input: { overall: number() }, run: (s, { overall }) => { s.overall = overall; } },
    rateClean: { input: { to: number() }, run: (s, { to }) => { s.clean = to; } },
    rateLocation: { input: { to: number() }, run: (s, { to }) => { s.location = to; } },
  },
  view: (s, a) => (
    <Column maxWidth={256}>
      <Stack gap="xs">
        <Ends start={<Text size="sm" weight="medium">Overall</Text>} end={<Text size="lg" serif role="status">{s.overall ? WORDS[Math.max(1, Math.floor(s.overall))]! : "Not rated"}</Text>} />
        <Rating id="rate-overall" label="Overall" size={28} step={0.5} value={s.overall} onChange={(overall) => a.rate({ overall })} />
      </Stack>
      <Divider />
      <Stack gap="none">
        <Ends start={<Text size="sm" color="muted">Cleanliness</Text>} end={<Rating id="rate-clean" label="Cleanliness" size={16} value={s.clean} onChange={(to) => a.rateClean({ to })} />} />
        <Ends start={<Text size="sm" color="muted">Location</Text>} end={<Rating id="rate-location" label="Location" size={16} value={s.location} onChange={(to) => a.rateLocation({ to })} />} />
      </Stack>
    </Column>
  ),
});
