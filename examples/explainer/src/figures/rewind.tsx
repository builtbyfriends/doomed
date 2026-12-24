import { choice, feature, list, number, Press, record, Slider, Stack, Surface, Text, text } from "doomed";

const PRICES: Record<string, number> = { Mug: 12, Lamp: 40, Chair: 85 };
const MOST = 12;
const KINDS = ["add", "remove"] as const;

interface Step {
  kind: (typeof KINDS)[number];
  name: string;
}

const START: readonly Step[] = [
  { kind: "add", name: "Mug" },
  { kind: "add", name: "Lamp" },
  { kind: "remove", name: "Mug" },
  { kind: "add", name: "Chair" },
];
const logOf = (s: { log: readonly Step[] }) => (s.log.length ? s.log : START);

/** The cart after some steps. The same steps always give the same cart. */
function replay(log: readonly Step[]): string[] {
  const cart: string[] = [];
  for (const { kind, name } of log) {
    if (kind === "add") cart.push(name);
    else cart.splice(cart.lastIndexOf(name), 1);
  }
  return cart;
}

/** A small shop that keeps its log, so that people can go back in it. */
export const Rewind = feature("rewind", {
  state: {
    /** Empty until someone adds or removes something. Before that, the log is `START`. */
    log: list(record({ kind: choice(KINDS), name: text() })),
    at: number(START.length),
  },
  actions: {
    step: {
      input: { kind: choice(KINDS), name: text() },
      run: (s, { kind, name }) => {
        const before = logOf(s).slice(0, s.at);
        if (s.at >= MOST || (kind === "remove" && !replay(before).includes(name))) return;
        s.log = [...before, { kind, name }];
        s.at = s.log.length;
      },
    },
    go: {
      input: { at: number() },
      run: (s, { at }) => {
        s.at = Math.max(0, Math.min(logOf(s).length, Math.round(at)));
      },
    },
  },
  checks: { "The cart is a step of the log": (s) => s.at >= 0 && s.at <= logOf(s).length },
  view: (s, a) => {
    const cart = replay(logOf(s).slice(0, s.at));
    const sum = cart.reduce((total, name) => total + (PRICES[name] ?? 0), 0);
    return (
      <Surface label="Go back in a log" color="surfaceLow">
        <Stack direction="row" gap="sm">
          {Object.entries(PRICES).map(([name, price]) => (
            <Press key={name} label={`Add ${name}, $${price}`} disabled={s.at >= MOST} onPress={() => a.step({ kind: "add", name })} />
          ))}
        </Stack>
        <Slider id="rewind" label="Step" value={s.at} min={0} max={Math.max(1, logOf(s).length)} step={1} onChange={(at: number) => a.go({ at })} />
        <Stack gap="none" label="Log">
          {logOf(s).map(({ kind, name }, index) => (
            <Text key={index} mono size="sm" color={index === s.at - 1 ? "accent" : "muted"} line={index >= s.at ? "through" : undefined}>
              {`#${index + 1} shop.${kind} ${name}`}
            </Text>
          ))}
        </Stack>
        <Surface padding="sm">
          <Text weight="bold">{`Cart: $${sum}`}</Text>
          <Stack direction="row" gap="sm">
            {cart.length === 0 && (
              <Text size="sm" color="muted">
                Empty
              </Text>
            )}
            {cart.map((name, index) => (
              <Press key={index} label={`Remove ${name} ${index + 1}`} disabled={s.at >= MOST} onPress={() => a.step({ kind: "remove", name })} />
            ))}
          </Stack>
        </Surface>
      </Surface>
    );
  },
});
