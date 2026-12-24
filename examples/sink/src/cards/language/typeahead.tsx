// A list that goes to what you type.
import { feature, Kbd, Press, Scroll, Stack, Surface, Text, text, typeaheadFields, typeaheadKey } from "doomed";
import { Column, Ends } from "../../components/parts";

const CURRENCIES = [["Argentine peso", "ARS"], ["Bulgarian lev", "BGN"], ["Danish krone", "DKK"], ["Hungarian forint", "HUF"], ["Indian rupee", "INR"], ["Japanese yen", "JPY"], ["Korean won", "KRW"], ["Norwegian krone", "NOK"], ["Polish złoty", "PLN"], ["Singapore dollar", "SGD"], ["Swedish krona", "SEK"], ["Swiss franc", "CHF"], ["Thai baht", "THB"], ["Turkish lira", "TRY"]].map(([label, id]) => ({ id: id!, label: label! }));

export const Typeahead = feature("language-typeahead", {
  state: { active: text("ARS"), chosen: text(""), ...typeaheadFields() },
  actions: {
    go: { input: { code: text() }, run: (s, { code }) => { s.active = code; } },
    choose: { input: { code: text() }, run: (s, { code }) => { s.active = s.chosen = code; } },
    type: {
      input: { char: text() },
      run: (s, { char }, { now }) => {
        const result = typeaheadKey(s, char, CURRENCIES, now, { activeId: s.active, timeoutMs: 750 });
        if (!result) return;
        Object.assign(s, { buffer: result.buffer, lastAt: result.lastAt, active: result.matchedId ?? s.active });
      },
    },
  },
  view: (s, a) => (
    <Column maxWidth={260}>
      <Surface radius="md" padding="xs" border="none" shadow="md">
        <Scroll id="currencies" label="Currencies" a11y={{ role: "listbox" }} maxHeight={140} gap="none" roving="vertical" active={`currency-${s.active}`}>
          {CURRENCIES.map(({ id, label }) => (
            <Press
              key={id}
              id={`currency-${id}`}
              label={label}
              variant="ghost"
              compact
              width="fill"
              selected={s.chosen === id}
              a11y={{ role: "option", checked: s.chosen === id }}
              onPress={() => a.choose({ code: id })}
              onKey={(e) => { if (e.text.length !== 1 || e.mod || e.alt || e.text === " ") return; a.type({ char: e.text }); return true; }}
            >
              <Ends start={<Text size="sm" weight="medium">{label}</Text>} end={<Text size="xs" mono color="muted">{id}</Text>} />
            </Press>
          ))}
        </Scroll>
      </Surface>
      <Stack align="center"><Stack direction="row" gap="xs" align="center"><Text size="xs" color="muted">Focus the list, type</Text><Kbd>S</Kbd><Kbd>W</Kbd><Kbd>I</Kbd></Stack></Stack>
    </Column>
  ),
});
