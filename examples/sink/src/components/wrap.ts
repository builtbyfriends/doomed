/** The next place in a list that starts again after its end. */
export const wrap = (at: number, by: number, count: number) => (count ? (at + by + count) % count : 0);
