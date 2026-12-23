import { feature, flag, Input, number, optional, Press, record, Stack, Text, text } from "doomed";
import { shopSync } from "./sync";

const Discount = record({
  code: text(),
  percent: number(),
  endsAt: optional(number()),
  left: optional(number()),
});

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Applies synced coupon codes with optional countdown expiry. */
export const Coupons = feature("coupons", {
  sync: shopSync,
  state: {
    typed: text(),
    discount: optional(Discount),
    error: text(),
    ended: flag(),
  },

  actions: {
    type: { input: { code: text() }, run: (s, { code }) => { s.typed = code; } },
    apply: {
      run: (s, _, { db, now }) => {
        const code = s.typed.trim().toUpperCase();
        const coupon = db.coupons.get(code);
        s.ended = false;
        if (!coupon) {
          s.discount = null;
          s.error = "That code isn't valid";
          return;
        }
        s.error = "";
        s.discount = {
          code,
          percent: coupon.percent,
          endsAt: coupon.seconds === null ? null : now + coupon.seconds * 1000,
          left: coupon.seconds,
        };
      },
    },
    clear: {
      run: (s) => {
        s.typed = "";
        s.discount = null;
        s.error = "";
        s.ended = false;
      },
    },
  },

  timers: {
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

export const codeAt = (s: { discount: { code: string; endsAt: number | null } | null }, now: number) =>
  s.discount && (s.discount.endsAt === null || now < s.discount.endsAt) ? s.discount.code : null;
