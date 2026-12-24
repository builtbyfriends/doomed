// Each conversion is also said to a screen reader. The card shows what it hears.
import { feature, flag, IconButton, list, number, Press, record, Stack, Text, text } from "doomed";
import { Action, Column, Ends } from "../../components/parts";
import { money } from "../../numbers";

const RATE = 10.38;
const show = (value: number, currency: string) => money(value, "en-GB", currency, 0);
const convert = (value: number, pounds: boolean) => (pounds ? value * RATE : value / RATE);

export const Announce = feature("language-announce", {
  state: { pounds: flag(true), amount: number(100), said: list(record({ id: number(), text: text() })), count: number(0) },
  actions: {
    choose: { input: { amount: number() }, run: (s, { amount }) => { s.amount = amount; say(s); } },
    turn: { run: (s) => { s.pounds = !s.pounds; say(s); } },
    clear: { run: (s) => { s.said = []; } },
  },
  view: (s, a) => {
    const [from, to] = s.pounds ? ["GBP", "HKD"] : ["HKD", "GBP"];
    return (
      <Column maxWidth={264}>
        <Stack gap="none"><Text size="xl" serif>{show(convert(s.amount, s.pounds), to!)}</Text><Text size="xs" color="muted">{`from ${show(s.amount, from!)}`}</Text></Stack>
        <Stack direction="row" gap="xs">
          {[50, 100, 250].map((amount) => <Press key={amount} label={show(amount, from!)} compact variant={amount === s.amount ? "solid" : "outline"} a11y={{ checked: amount === s.amount }} onPress={() => a.choose({ amount })} />)}
          <IconButton icon="arrows-left-right" variant="solid" color="accent" label={`Convert from ${to} instead`} onPress={() => a.turn()} />
        </Stack>
        <Stack>
          <Stack gap="xs">
            <Ends start={<Text size="xs" weight="bold" color="muted">Screen reader hears</Text>} end={s.said.length ? <Action compact variant="ghost" label="Clear" onPress={() => a.clear()} /> : undefined} />
            {s.said.map(({ id, text }, i) => <Stack key={id} motion="gentle"><Text size="xs" role={i === s.said.length - 1 ? "status" : undefined}>{text}</Text></Stack>)}
            {!s.said.length && <Text size="xs" color="muted">Press an amount to hear it</Text>}
          </Stack>
        </Stack>
      </Column>
    );
  },
});

function say(s: { pounds: boolean; amount: number; said: { id: number; text: string }[]; count: number }): void {
  const [from, to] = s.pounds ? ["GBP", "HKD"] : ["HKD", "GBP"];
  s.said = [...s.said, { id: ++s.count, text: `${show(s.amount, from!)} is about ${show(convert(s.amount, s.pounds), to!)}` }].slice(-2);
}
