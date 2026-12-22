import { feature, flag, Input, number, optional, Press, record, Stack, Text, text } from "doomed";

/** A code that works. `endsAt` and `left` are null for a code that doesn't end. */
const Discount = record({
  code: text(),
  percent: number(),
  /** When the code ends, in the time of `now`. */
  endsAt: optional(number()),
  /** Whole seconds until then, for the screen. The countdown timer keeps it. */
  left: optional(number()),
});

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The coupon: checking a code with the server, and ending codes that have a time limit. Shop takes the discount off. */
export const Coupons = feature("coupons", {
  state: {
    /** What the Coupon input says. */
    typed: text(),
    discount: optional(Discount),
    error: text(),
    /** The discount's time ran out, and no code was applied since. */
    ended: flag(),
  },

  writes: {
    check: {
      input: { code: text() },
      /** `seconds` is only there for a code that ends. */
      result: record({ code: text(), percent: number(), seconds: optional(number()) }),
      latest: true,
      request: ({ code }) => ({ post: "/coupon", body: { code } }),
      done: (s, { result: { code, percent, seconds } }, { now }) => {
        s.discount = { code, percent, endsAt: seconds === null ? null : now + seconds * 1000, left: seconds };
        s.error = "";
        s.ended = false;
      },
      failed: (s, { error }) => {
        s.discount = null;
        s.error = error;
      },
    },
  },

  actions: {
    type: { input: { code: text() }, run: (s, { code }) => { s.typed = code; } },
    apply: {
      run: (s, _, { writes }) => {
        s.error = "";
        s.ended = false;
        writes.check({ code: s.typed.trim() });
      },
    },
    /** After an order. */
    clear: {
      run: (s, _, { ignore }) => {
        ignore("check");
        s.typed = "";
        s.discount = null;
        s.error = "";
        s.ended = false;
      },
    },
  },

  timers: {
    // Compares times rather than counting ticks, which can be late.
    countdown: {
      every: (s) => (s.discount && s.discount.endsAt !== null ? 100 : null),
      run: (s, { now }) => {
        if (!s.discount || s.discount.endsAt === null) return;
        const left = Math.ceil((s.discount.endsAt - now) / 1000);
        if (left > 0) s.discount.left = left;
        else {
          s.discount = null;
          s.ended = true;
        }
      },
    },
  },

  checks: {
    "A coupon error means there is no discount": (s) => !s.error || s.discount === null,
    "An ended code gives no discount": (s) => !s.ended || s.discount === null,
    "A code with a countdown has time left": (s) => !s.discount || s.discount.left === null || s.discount.left > 0,
  },

  view: (s, a) => (
    <Stack gap="sm">
      <Stack direction="row">
        <Input label="Coupon" value={s.typed} onChange={(code) => a.type({ code })} onSubmit={() => a.apply()} />
        <Press label="Apply" onPress={() => a.apply()} />
      </Stack>
      {s.error && <Text role="alert" color="danger">{s.error}</Text>}
      {s.ended && <Text role="alert" color="danger">The code has ended</Text>}
      {s.discount && s.discount.left !== null && <Text color="muted">{`Code ends in ${clock(s.discount.left)}`}</Text>}
    </Stack>
  ),
});

/** The code an order placed now gets: none if its time is over, even if the countdown hasn't noticed yet. */
export const codeAt = (s: { discount: { code: string; endsAt: number | null } | null }, now: number) =>
  s.discount && (s.discount.endsAt === null || now < s.discount.endsAt) ? s.discount.code : null;
