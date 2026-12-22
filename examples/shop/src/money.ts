/** Shows an amount in cents as a price, such as $12.50. */
export const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
