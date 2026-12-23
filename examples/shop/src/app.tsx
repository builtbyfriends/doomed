import { app, Stack } from "doomed";
import { Coupons } from "./coupons";
import { Favorites } from "./favorites";
import { History } from "./history";
import { Shop } from "./shop";
import { shopSync } from "./sync";

export default app({
  title: "Shop",
  sync: shopSync,
  features: [Coupons, Favorites, Shop, History],
  view: () => (
    <Stack gap="md">
      <Shop />
      <History />
    </Stack>
  ),
});
