// Moves, zooms and turns a photo behind a round frame.
import { Avatar, Canvas, cropShapes, feature, flag, Grid, IconButton, ImageCropper, number, record, Slider, Stack, Text } from "doomed";
import { Action, TwoLines } from "../../components/parts";
import { PORTRAIT } from "./portrait";

const SIZE = { width: 48, height: 48, size: 48 };
const frame = () => record({ x: number(PORTRAIT.width / 2), y: number(PORTRAIT.height / 2), zoom: number(1), turns: number(0) });

export const AvatarCrop = feature("forms-avatar-crop", {
  state: { at: frame(), saved: frame(), isSaved: flag(false) },
  actions: {
    move: { input: { to: record({ x: number(), y: number(), zoom: number(), turns: number() }) }, run: (s, { to }) => { s.at = to; } },
    save: { run: (s) => { s.saved = { ...s.at }; s.isSaved = true; } },
  },
  view: (s, a) => (
    <Grid columns="auto" minColumnWidth={260} gap="md">
      <ImageCropper id="crop" label="Profile photo" image={PORTRAIT} round bare width={208} height={196} frame={s.at} onFrameChange={(to) => a.move({ to })} />
      <Stack width="fill" gap="md">
        <Stack direction="row" gap="sm" align="center">
          {s.isSaved ? <Canvas label="Your new avatar" plain width={48} height={48} shapes={cropShapes({ picture: PORTRAIT, frame: s.saved, ...SIZE, cover: "surfaceLow" })} /> : <Avatar color="control" name="Maya Okafor" size={48} />}
          <TwoLines title="Maya Okafor" weight="bold" detail={s.isSaved ? "Photo updated" : "No photo yet"} />
        </Stack>
        <Stack gap="none">
          <Text size="xs" color="muted">Zoom</Text>
          <Slider bare id="crop-zoom" label="Zoom" min={1} max={4} step={0.1} width={280} value={s.at.zoom} format={(zoom) => `${zoom.toFixed(1)}×`} onChange={(zoom) => a.move({ to: { ...s.at, zoom } })} />
        </Stack>
        <Stack direction="row" gap="sm" align="center">
          <IconButton id="crop-turn" icon="arrow-clockwise" label="Rotate" variant="outline" onPress={() => a.move({ to: { ...s.at, turns: (s.at.turns + 1) % 4 } })} />
          <Action id="crop-save" wide label="Save photo" onPress={() => a.save()} />
        </Stack>
      </Stack>
    </Grid>
  ),
});
