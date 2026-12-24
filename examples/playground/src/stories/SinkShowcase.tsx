// Editorial Bento Showcase ("Sink") inspired by ui-sdk.dev/sink — composed purely from Doomed primitives.
import { Grid, Kbd, Stack, Text } from "doomed";
import { CabinAndTeamRow, VirtualTracksAndLayers } from "./SinkBentoCards";
import { CoveSurveyCard, TypeaheadAndNotesCard } from "./SinkEditorialCards";
import { NowPlayingCard, WireFlowCard } from "./SinkMediaCards";

export function SinkShowcase({
  sink,
  sinkActions,
  storyState,
  storyActions,
}: {
  sink: any;
  sinkActions: any;
  storyState: any;
  storyActions: any;
}) {
  return (
    <Stack gap="lg" label="Doomed UI Showcase">
      <Stack
        direction="row"
        align="end"
        start={
          <Stack gap="xs">
            <Text size="xs" mono color="accent">DOOMED UI · NATIVE MACOS & WEB</Text>
            <Text size="xl" serif>Kitchen Sink</Text>
            <Text size="sm" color="muted">
              Real vector controls, editorial serif typography, soft elevation, and 50+ accessible primitives — zero ASCII art.
            </Text>
          </Stack>
        }
        end={
          <Stack direction="row" gap="xs" align="center">
            <Kbd>⌘K</Kbd>
            <Text size="xs" color="muted">Quick jump</Text>
          </Stack>
        }
      />

      <Grid columns={2} gap="md" label="Showcase Grid">
        <NowPlayingCard s={sink} a={sinkActions} />
        <WireFlowCard s={sink} a={sinkActions} />
        <CabinAndTeamRow s={sink} a={sinkActions} />
        <VirtualTracksAndLayers s={sink} a={sinkActions} />
        <CoveSurveyCard s={sink} a={sinkActions} />
        <TypeaheadAndNotesCard s={sink} a={sinkActions} st={storyState} sta={storyActions} />
      </Grid>
    </Stack>
  );
}
