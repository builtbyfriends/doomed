// A phrase in five languages. In those that go from right to left, the arrows do too.
import { feature, IconButton, number, Press, Stack, Text } from "doomed";
import { Column } from "../../components/parts";
import { money } from "../../numbers";

const PHRASES = [
  { tag: "ar_EG", name: "العربية", text: "أين المحطة؟", rtl: true, currency: "EGP", fare: 30 },
  { tag: "pt_BR", name: "Português", text: "Onde fica a estação?", rtl: false, currency: "BRL", fare: 5.2 },
  { tag: "he_IL", name: "עברית", text: "איפה התחנה?", rtl: true, currency: "ILS", fare: 8.5 },
  { tag: "ja_JP", name: "日本語", text: "駅はどこですか？", rtl: false, currency: "JPY", fare: 210 },
  { tag: "en_GB", name: "English", text: "Where is the station?", rtl: false, currency: "GBP", fare: 2.8 },
];

export const Phrasebook = feature("language-phrasebook", {
  state: { at: number(0) },
  actions: { go: { input: { by: number() }, run: (s, { by }) => { s.at = (s.at + by + 5) % 5; } } },
  view: (s, a) => {
    const { tag, name, text, rtl, currency, fare } = PHRASES[s.at]!;
    const locale = tag.replace("_", "-");
    const align = rtl ? "end" : "start";
    return (
      <Column maxWidth={270}>
        <Press id="phrase" label={`Phrase ${s.at + 1} of 5: ${text}`} variant="outline" radius="md" width="fill" onPress={() => a.go({ by: 1 })} onKey={(e) => { const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by) return; a.go({ by: rtl ? -by : by }); return true; }}>
          <Stack gap="xs">
            <Text size="xs" color="muted" align={align}>{name}</Text>
            <Text size="lg" weight="medium" align={align}>{text}</Text>
            <Text size="sm" color="muted" align={align}>{money(fare, locale, currency)}</Text>
          </Stack>
        </Press>
        <Stack direction="row" align="center" gap="xs" start={<IconButton icon="caret-left" round variant="outline" label="Previous phrase" onPress={() => a.go({ by: -1 })} />} end={<IconButton icon="caret-right" round variant="outline" label="Next phrase" onPress={() => a.go({ by: 1 })} />}>
          <Stack width="fill"><Text size="xs" mono align="center">{`${tag} → ${locale} · ${rtl ? "RTL" : "LTR"}`}</Text></Stack>
        </Stack>
      </Column>
    );
  },
});
