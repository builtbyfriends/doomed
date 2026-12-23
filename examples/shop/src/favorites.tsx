import { feature, flag, Press, Stack, text } from "doomed";
import { shopSync } from "./sync";

/** Toggling favorites mutates the synced `products` collection optimistically at 0ms latency. */
export const Favorites = feature("favorites", {
  sync: shopSync,
  state: { only: flag() },

  actions: {
    set: {
      input: { id: text(), favorite: flag() },
      run: (_s, { id, favorite }, { mutate }) => {
        mutate.setFavorite({ id, favorite });
      },
    },
    toggleOnly: {
      run: (s) => {
        s.only = !s.only;
      },
    },
  },

  view: (s, a) => (
    <Stack gap="sm">
      <Press label="Favorites only" selected={s.only} onPress={() => a.toggleOnly()} />
    </Stack>
  ),
});
