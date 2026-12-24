// A choice of many that stays when the page changes.
import { feature, list, number, Pagination, Press, Stack, Text } from "doomed";
import { Column, Ends, Mark } from "../../components/parts";

const TITLES = ["The last bookshop in Tromsø", "Ghostwriters, unmasked", "Why paperbacks won", "Marginalia of famous readers", "A year of reading slowly", "The translator’s choice", "Libraries after midnight", "Fan fiction goes to court", "Serial novels, again", "The hardest first line", "Audiobooks and the ear", "Banned in three countries", "The editor’s red pen", "Reading on the night train", "Poetry that sells", "Inside a printing plant", "Short stories, long tails", "The cover redesign wars", "Letters to dead authors", "Bestseller lists, decoded", "The secondhand economy", "Bookbinding by hand", "Unfinished novels", "The reader’s diary"];
const EPISODES = TITLES.map((title, i) => ({ number: 24 - i, title, length: 28 + ((i * 11) % 30) }));
const PER_PAGE = 3;

export const Backlog = feature("collections-backlog", {
  state: { page: number(1), picked: { ...list(number()), first: [24, 22, 17] } },
  actions: {
    go: { input: { page: number() }, run: (s, { page }) => { s.page = page; } },
    pick: { input: { episode: number() }, run: (s, { episode }) => { s.picked = s.picked.includes(episode) ? s.picked.filter((other) => other !== episode) : [...s.picked, episode]; } },
  },
  checks: { "the page exists": (s) => s.page >= 1 && s.page <= EPISODES.length / PER_PAGE },
  view: (s, a) => (
    <Column maxWidth={284}>
      <Ends start={<Text size="sm" weight="bold">The Margin Notes</Text>} end={<Text size="xs" color="muted" role="status">{`${s.picked.length} selected`}</Text>} />
      <Stack gap="none" roving="vertical" label="Episodes to download" a11y={{ role: "listbox" }}>
        {EPISODES.slice((s.page - 1) * PER_PAGE, s.page * PER_PAGE).map(({ number: episode, title, length }) => {
          const on = s.picked.includes(episode);
          return (
            <Press key={episode} id={`episode-${episode}`} label={title} variant="ghost" compact width="fill" a11y={{ role: "option", checked: on }} onPress={() => a.pick({ episode })}>
              <Ends start={<Stack direction="row" gap="xs"><Text size="xs" mono color="muted">{String(episode)}</Text><Text size="sm" truncate>{title}</Text></Stack>} end={<Stack direction="row" gap="xs" align="center"><Text size="xs" color="muted">{`${length}m`}</Text><Mark on={on} /></Stack>} />
            </Press>
          );
        })}
      </Stack>
      <Stack align="center"><Pagination id="episode-pages" label="Episode pages" page={s.page} totalPages={EPISODES.length / PER_PAGE} siblings={0} onPageChange={(page) => a.go({ page })} /></Stack>
    </Column>
  ),
});
