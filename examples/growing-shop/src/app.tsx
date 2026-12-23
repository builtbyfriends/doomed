import { app, Stack } from "doomed";
import { shopSync } from "../../shop/src/sync";
import { Shop } from "./shop";
import { Window } from "./window";

export default app({
  title: "Shop",
  sync: shopSync,
  features: [Shop, Window],
  view: () => (
    <Stack gap="md">
      <Shop />
      <Window />
    </Stack>
  ),
});
