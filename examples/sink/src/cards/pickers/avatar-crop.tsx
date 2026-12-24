// Moves, zooms and turns a photo behind a round frame.
import { Canvas, cropShapes, feature, flag, Grid, ImageCropper, number, optional, record, Stack } from "doomed";
import { Action, Initials, TwoLines } from "../../components/parts";
import { PORTRAIT } from "./portrait";

const SIZE = { width: 48, height: 48, size: 48 };
const frame = () => optional(record({ x: number(), y: number(), zoom: number(), turns: number() }));

export const AvatarCrop = feature("forms-avatar-crop", {
  state: { at: frame(), saved: frame(), isSaved: flag(false) },
  actions: {
    move: { input: { to: record({ x: number(), y: number(), zoom: number(), turns: number() }) }, run: (s, { to }) => { s.at = to; } },
    save: { run: (s) => { s.saved = s.at && { ...s.at }; s.isSaved = true; } },
  },
  view: (s, a) => (
    <Grid columns="auto" minColumnWidth={260} gap="md">
      <ImageCropper id="crop" label="Profile photo" image={PORTRAIT} round frame={s.at} onFrameChange={(to) => a.move({ to })} />
      <Stack gap="md">
        <Stack direction="row" gap="sm" align="center">
          {s.isSaved ? <Canvas label="Your new avatar" plain width={48} height={48} shapes={cropShapes({ picture: PORTRAIT, frame: s.saved, ...SIZE })} /> : <Initials of="Maya Okafor" size={48} />}
          <TwoLines title="Maya Okafor" detail={s.isSaved ? "Photo updated" : "No photo yet"} />
        </Stack>
        <Action id="crop-save" label="Save photo" onPress={() => a.save()} />
      </Stack>
    </Grid>
  ),
});
