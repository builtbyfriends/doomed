// Editorial Bento Showcase ("Sink") inspired by ui-sdk.dev/sink — composed purely from Doomed primitives.
import { Bento, Kbd, Stack, Text } from "doomed";
import { SinkCells } from "../features/sink-cells";
import { SinkFlow } from "../features/sink-flow";
import { SinkForms } from "../features/sink-forms";
import { SinkPlay } from "../features/sink-play";
import { SinkPlayer } from "../features/sink-player";
import { CabinAndTeamCards, TracksAndLayersCards } from "./SinkBentoCards";
import { CoveSurveyCard, NotesAndControlsCards } from "./SinkEditorialCards";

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

      <Bento label="Showcase">
        <SinkPlayer />
        <SinkFlow />
        <SinkCells />
        <CabinAndTeamCards s={sink} a={sinkActions} />
        <SinkPlay />
        <TracksAndLayersCards s={sink} a={sinkActions} />
        <CoveSurveyCard s={sink} a={sinkActions} />
        <NotesAndControlsCards s={sink} a={sinkActions} st={storyState} sta={storyActions} />
        <SinkForms />
      </Bento>
    </Stack>
  );
}
