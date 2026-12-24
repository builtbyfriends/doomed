import { choice, feature, flag, list, number, Press, record, Stack, Surface, Text } from "doomed";

const PEOPLE = ["Ann", "Bo"] as const;
/** How many beats of the timer a change is on its way. */
const WAY = 3;
const MOST_WAITING = 8;

const mugs = (stock: number) => `${stock} ${stock === 1 ? "mug" : "mugs"}`;

/** Two people and a server, small enough to see. It follows the rules of `defineSync`: show it now, and send it when there is a network. */
export const Sync = feature("sync-model", {
  state: {
    server: number(20),
    /** The last number that each person got from the server. */
    known: record({ Ann: number(20), Bo: number(20) }),
    online: record({ Ann: flag(true), Bo: flag(true) }),
    waiting: list(record({ by: choice(PEOPLE), beats: number(0) })),
  },
  actions: {
    sell: {
      input: { by: choice(PEOPLE) },
      run: (s, { by }) => {
        if (s.known[by] - s.waiting.filter((change) => change.by === by).length <= 0) return;
        if (s.waiting.length < MOST_WAITING) s.waiting.push({ by, beats: WAY });
      },
    },
    toggle: {
      input: { by: choice(PEOPLE) },
      run: (s, { by }) => {
        s.online[by] = !s.online[by];
      },
    },
    restock: {
      run: (s) => {
        Object.assign(s, { server: 20, waiting: [] });
        for (const name of PEOPLE) s.known[name] = 20;
      },
    },
  },
  timers: {
    beat: {
      every: (s) => (s.waiting.some(({ by }) => s.online[by]) || PEOPLE.some((name) => s.online[name] && s.known[name] !== s.server) ? 350 : null),
      run: (s) => {
        // First everyone hears what the server got in the beat before.
        for (const name of PEOPLE) if (s.online[name]) s.known[name] = s.server;
        for (const change of s.waiting) if (s.online[change.by]) change.beats--;
        for (const { by } of s.waiting.filter(({ beats }) => beats <= 0)) {
          if (s.server > 0) s.server--;
          // The one who sent it has the answer in the same beat, so that nothing counts twice.
          s.known[by] = s.server;
        }
        s.waiting = s.waiting.filter(({ beats }) => beats > 0);
      },
    },
  },
  checks: { "Nobody sells what isn't there": (s) => s.server >= 0 },
  view: (s, a) => (
    <Surface label="Two people and a server" color="surfaceLow">
      <Surface label="Server">
        <Stack direction="row" spread align="center">
          <Text size="sm" color="muted">
            Server
          </Text>
          <Text weight="bold">{mugs(s.server)}</Text>
        </Stack>
      </Surface>
      <Stack direction="row" gap="sm" align="start">
        {PEOPLE.map((name) => {
          const mine = s.waiting.filter(({ by }) => by === name).length;
          const isOnline = s.online[name];
          return (
            <Surface key={name} label={`${name}'s app`} width="fill">
              <Text size="sm" color="muted">{`${name}'s app`}</Text>
              <Text size="lg" weight="bold">
                {mugs(Math.max(0, s.known[name] - mine))}
              </Text>
              <Text size="sm" color={mine ? "warning" : "muted"}>
                {mine ? `${mine} ${isOnline ? "on the way" : "waiting"}` : isOnline ? "Nothing waiting" : "Offline"}
              </Text>
              <Press label={`Sell as ${name}`} color="accent" onPress={() => a.sell({ by: name })} />
              <Press label={isOnline ? `Take ${name} offline` : `Put ${name} online`} onPress={() => a.toggle({ by: name })} />
            </Surface>
          );
        })}
      </Stack>
      {s.server === 0 && <Press label="Restock" onPress={() => a.restock()} />}
    </Surface>
  ),
});
