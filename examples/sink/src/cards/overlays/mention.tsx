// A name in a message that shows who it is.
import { feature, HoverCard, Press, Stack, Surface, Text } from "doomed";
import { Column, Initials, Labeled, TwoLines } from "../../components/parts";

export const Mention = feature("overlays-mention", {
  state: {},
  actions: {},
  view: () => (
    <Column maxWidth={300}>
      <Surface radius="lg" padding="md" color="surfaceHigh" border="none">
        <Stack gap="sm">
          <Stack direction="row" gap="xs" align="center"><Initials of="Ravi Shah" size={26} /><Text size="sm" weight="bold">Ravi Shah</Text><Text size="xs" color="muted">4m</Text></Stack>
          <Text size="sm">Retry budgets are per tenant now.</Text>
          <Stack direction="row" gap="xs" align="center">
            <HoverCard
              id="mention-lena"
              label="Lena Fischer"
              content={
                <Stack gap="sm">
                  <Stack direction="row" gap="sm" align="center"><Initials of="Lena Fischer" size={40} /><TwoLines title="Lena Fischer" detail="Platform · Berlin" /></Stack>
                  <Labeled icon="clock" size="xs" color="muted">16:42 local time</Labeled>
                  <Text size="xs" color="success">● On call until Friday</Text>
                </Stack>
              }
            >
              <Press id="mention-link" label="@lena" compact radius="sm" selected onPress={() => {}} />
            </HoverCard>
            <Text size="sm">can you sanity-check</Text>
          </Stack>
          <Text size="sm">the alert thresholds?</Text>
        </Stack>
      </Surface>
    </Column>
  ),
});
