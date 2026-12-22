import { app, Stack } from "doomed";
import { Coupons } from "./coupons";
import { Favorites } from "./favorites";
import { History } from "./history";
import { Orders } from "./orders";
import { Shop } from "./shop";
export default app({
  title: "Shop",
  features: [Coupons, Favorites, Orders, Shop, History],
  view: () => (
    <Stack gap="md">
      <Shop />
      <History />
    </Stack>
  ),
});
