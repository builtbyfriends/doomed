import { app, Stack } from "doomed";
import { Shop } from "./shop";
import { Window } from "./window";

export default app({
  title: "Shop",
  features: [Shop, Window],
  view: () => (
    <Stack gap="md">
      <Shop />
      <Window />
    </Stack>
  ),
});
