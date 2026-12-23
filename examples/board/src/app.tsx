import { app, Stack } from "doomed";
import { Sketch } from "./sketch";
import { boardSync } from "./sync";
import { Tasks } from "./tasks";

export default app({
  title: "Board",
  sync: boardSync,
  features: [Sketch, Tasks],
  view: () => (
    <Stack gap="lg">
      <Sketch />
      <Tasks />
    </Stack>
  ),
});
