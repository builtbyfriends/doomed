import { app, Stack } from "doomed";
import { Agents, Outside, Sharing, Updates, Writing } from "./chapters";
import { Counter, Readers } from "./figures/counter";
import { Rewind } from "./figures/rewind";
import { Sync } from "./figures/sync";
import { Opening } from "./opening";

export default app({
  title: "How Doomed works",
  features: [Counter, Readers, Rewind, Sync],
  view: () => (
    <Stack align="center">
      <Stack gap="lg" width="fill" maxWidth={760}>
        <Opening />
        <Updates />
        <Writing />
        <Agents />
        <Sharing />
        <Outside />
      </Stack>
    </Stack>
  ),
});
