// Stars that show the rating you point at.
import { Canvas, feature, number, Press, Stack, Text } from "doomed";
import { glyph } from "../../icons";

const WORDS = ["Not rated yet", "Poor", "Fair", "Good", "Great", "Wonderful"];

export const Rating = feature("language-rating", {
  state: { value: number(4), pointed: number(0) },
  actions: {
    rate: { input: { value: number() }, run: (s, { value }) => { s.value = Math.max(1, Math.min(5, value)); } },
    point: { input: { at: number() }, run: (s, { at }) => { s.pointed = at; } },
    leave: { input: { at: number() }, run: (s, { at }) => { if (s.pointed === at) s.pointed = 0; } },
  },
  view: (s, a) => (
    <Stack gap="md" align="center">
      <Text size="sm">Ryokan Kikuya, Kanazawa</Text>
      <Stack direction="row" gap="none" roving="horizontal" active={`verdict-${s.value}`} label="Rate your stay" a11y={{ role: "radiogroup" }}>
        {[1, 2, 3, 4, 5].map((star) => {
          const filled = star <= (s.pointed || s.value);
          return (
            <Press
              key={star}
              id={`verdict-${star}`}
              label={`${star} ${star === 1 ? "star" : "stars"}, ${WORDS[star]}`}
              variant="ghost"
              compact
              a11y={{ role: "radio", checked: star === s.value }}
              onHoverChange={(on) => { if (on) a.point({ at: star }); else a.leave({ at: star }); }}
              onPress={() => a.rate({ value: star })}
              onKey={(e) => { const to = { ArrowRight: star + 1, ArrowUp: star + 1, ArrowLeft: star - 1, ArrowDown: star - 1, Home: 1, End: 5 }[e.key]; if (to === undefined) return; a.rate({ value: to }); return true; }}
            >
              <Canvas plain label="" width={30} height={30} shapes={glyph(filled ? "star-fill" : "star", 0, 0, 30, filled ? "accent" : "borderStrong")} />
            </Press>
          );
        })}
      </Stack>
      <Text size="sm" weight="medium" role="status">{WORDS[s.value]!}</Text>
    </Stack>
  ),
});
