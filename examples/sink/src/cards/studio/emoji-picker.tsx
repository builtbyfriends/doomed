// Search and a grid for the arrow keys.
import { feature, Grid, Input, number, Press, Scroll, Stack, Surface, Text, text } from "doomed";
import { EMOJI, findEmoji, HIDDEN } from "./emoji";

const COLUMNS = 7;

export const EmojiPicker = feature("studio-emoji", {
  state: { query: text(""), picked: text("🎉"), shown: number(-1) },
  actions: {
    search: { input: { to: text() }, run: (s, { to }) => { s.query = to; s.shown = -1; } },
    pick: { input: { emoji: text() }, run: (s, { emoji }) => { s.picked = emoji; } },
    show: { input: { index: number() }, run: (s, { index }) => { s.shown = index; } },
    hide: { input: { index: number() }, run: (s, { index }) => { if (s.shown === index) s.shown = -1; } },
  },
  view: (s, a) => {
    const found = findEmoji(s.query);
    const shown = found[s.shown];
    const name = [...EMOJI, HIDDEN].find(([picture]) => picture === s.picked)?.[1];
    return (
      <Stack align="center">
        <Stack maxWidth={280} width="fill">
          <Surface radius="lg" padding="xs" shadow="sm">
            <Stack gap="xs">
              <Input id="emoji-search" label="Search emoji" value={s.query} onChange={(to) => a.search({ to })} onSubmit={() => { if (found[0]) a.pick({ emoji: found[0][0] }); }} />
              <Scroll label="Emoji" maxHeight={124}>
                {found.length === 0 ? (
                  <Text size="sm" color="muted" align="center">{`No emoji for “${s.query}”`}</Text>
                ) : (
                  <Grid columns={COLUMNS} gap="none" roving="both" label="Emoji">
                    {found.map(([picture, title], i) => (
                      <Press key={title} id={`emoji-${i}`} label={title} compact variant="ghost" selected={picture === s.picked} onPress={() => a.pick({ emoji: picture })} onHoverChange={(on) => (on ? a.show({ index: i }) : a.hide({ index: i }))}>
                        <Text size="md" align="center">{picture}</Text>
                      </Press>
                    ))}
                  </Grid>
                )}
              </Scroll>
              <Stack direction="row" gap="xs" align="center">
                <Text size="md">{shown ? shown[0] : s.picked}</Text>
                <Text size="xs" color="muted" truncate role="status">{shown ? shown[1] : `Reacted with ${name}`}</Text>
              </Stack>
            </Stack>
          </Surface>
        </Stack>
      </Stack>
    );
  },
});
