// A name in a message that shows who it is.
import { Avatar, feature, HoverCard, Press, Stack, Surface, Text } from "doomed";
import { Column, Labeled, Sentence, TwoLines } from "../../components/parts";

export const Mention = feature("overlays-mention", {
  state: {},
  actions: {},
  view: () => (
    <Column maxWidth={270}>
      <Surface radius="md" padding="md" border="none" shadow="md">
        <Stack gap="sm">
          <Stack direction="row" gap="xs" align="center"><Avatar color="control" name="Ravi Shah" size={26} /><Stack width="fill"><Text size="sm" weight="bold">Ravi Shah</Text></Stack><Text size="xs" color="muted">4m</Text></Stack>
          <Sentence before="Retry budgets are per tenant now." after="can you sanity-check the alert thresholds?">
            <HoverCard
              id="mention-lena"
              label="Lena Fischer"
              content={
                <Stack gap="sm">
                  <Stack direction="row" gap="sm" align="center"><Avatar color="control" name="Lena Fischer" size={40} /><TwoLines title="Lena Fischer" detail="Platform · Berlin" /></Stack>
                  <Labeled icon="clock" size="xs" color="muted">16:42 local time</Labeled>
                  <Text size="xs" color="success">● On call until Friday</Text>
                </Stack>
              }
            >
              <Press id="mention-link" label="@lena" flush variant="ghost" color="accent" selected onPress={() => { }}><Text size="sm" weight="bold">@lena</Text></Press>
            </HoverCard>
          </Sentence>
        </Stack>
      </Surface>
    </Column>
  ),
});
