// Stars that show the rating you point at.
import { feature, number, optional, Rating as Stars, Stack, Surface, Text } from "doomed";

const WORDS = ["Not rated yet", "Poor", "Fair", "Good", "Great", "Wonderful"];

export const Rating = feature("language-rating", {
  state: { value: number(4), pointed: optional(number()) },
  actions: {
    rate: { input: { value: number() }, run: (s, { value }) => { s.value = value; } },
    point: { input: { at: optional(number()) }, run: (s, { at }) => { s.pointed = at; } },
  },
  view: (s, a) => (
    <Stack gap="md" align="center">
      <Text size="sm">Ryokan Kikuya, Kanazawa</Text>
      <Surface radius="full" padding="xs" border="none" shadow="sm"><Stars id="verdict" label="Rate your stay" size={30} value={s.value} onChange={(value) => a.rate({ value })} onPreview={(at) => a.point({ at })} /></Surface>
      <Text size="lg" serif role="status">{WORDS[s.pointed ?? s.value]!}</Text>
    </Stack>
  ),
});
