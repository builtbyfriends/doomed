import { app, Stack } from "doomed";
import { Sketch } from "./sketch";
import { Tasks } from "./tasks";

export default app({
  title: "Board",
  features: [Sketch, Tasks],
  view: () => (
    <Stack gap="lg">
      <Sketch />
      <Tasks />
    </Stack>
  ),
});
