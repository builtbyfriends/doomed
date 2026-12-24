import { app, Stack } from "doomed";
import { Broken, Difference, History, Processes, Way } from "./chapters/updates";
import { Back, Labels, Limits, Render, Shared, State } from "./chapters/writing";
import { Counter, Readers } from "./figures/counter";
import { Rewind } from "./figures/rewind";
import { Opening } from "./opening";

export default app({
  title: "Doomed, visualized",
  features: [Counter, Readers, Rewind],
  view: () => (
    <Stack align="center">
      <Stack gap="xl" width="fill" maxWidth={736}>
        <Opening />
        <History />
        <Way />
        <Processes />
        <Difference />
        <Broken />
        <State />
        <Render />
        <Back />
        <Shared />
        <Labels />
        <Limits />
      </Stack>
    </Stack>
  ),
});
