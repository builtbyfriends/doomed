/** The ways to get an order. The first is where the choice starts. */
export const deliveries = ["pickup", "standard", "express"] as const;

export type Delivery = (typeof deliveries)[number];

/** Standard delivery is free from this much, after the discount. */
const FREE_STANDARD = 5000;

/** The fee in cents for a cart that costs `paid` after the discount. The server charges the same. */
export const deliveryFee = (delivery: Delivery, paid: number) => {
  if (delivery === "express") return 1200;
  if (delivery === "standard" && paid < FREE_STANDARD) return 500;
  return 0;
};
