import { feature, flag, map, Press, Stack, Text, text } from "doomed";

/**
 * Which products are favorites. The server keeps them on the products, which Shop reads:
 * what's here overrides them, so a press shows at once without fetching the products again.
 * One request per product is in flight at a time, so replies can't arrive out of order.
 */
export const Favorites = feature("favorites", {
  state: {
    /** What the user last asked for, for products with a request in flight. */
    pending: map(flag()),
    /** What the server last accepted. */
    saved: map(flag()),
    /** The server refused the latest change that got a refusal, and nothing was pressed since. */
    refused: flag(),
    only: flag(),
  },

  writes: {
    save: {
      input: { id: text(), favorite: flag() },
      request: ({ id, favorite }) => ({ post: `/products/${id}/favorite`, body: { favorite } }),
      done: (s, { input: { id, favorite } }, { writes }) => {
        s.saved[id] = favorite;
        const wanted = s.pending[id];
        if (wanted === undefined || wanted === favorite) delete s.pending[id];
        else writes.save({ id, favorite: wanted });
      },
      // Back to what the server has, which also drops presses made while waiting.
      failed: (s, { input: { id } }) => {
        delete s.pending[id];
        s.refused = true;
      },
    },
  },

  actions: {
    set: {
      input: { id: text(), favorite: flag() },
      run: (s, { id, favorite }, { writes }) => {
        const sending = s.pending[id] !== undefined;
        s.pending[id] = favorite;
        s.refused = false;
        if (!sending) writes.save({ id, favorite });
      },
    },
    toggleOnly: { run: (s) => { s.only = !s.only; } },
  },

  view: (s, a) => (
    <Stack gap="sm">
      <Press label="Favorites only" selected={s.only} onPress={() => a.toggleOnly()} />
      {s.refused && <Text role="alert" color="danger">Couldn't change the favorite</Text>}
    </Stack>
  ),
});

/** What to show for a product, given the server's value. */
export const isFavorite = (s: { pending: Record<string, boolean>; saved: Record<string, boolean> }, p: { id: string; favorite: boolean }) =>
  s.pending[p.id] ?? s.saved[p.id] ?? p.favorite;
