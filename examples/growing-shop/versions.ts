// Makes the code of each version of the shop from the last one, `src/shop.tsx`.

/** What each version adds. */
export const features = [
  "Products",
  "Add to cart",
  "Cart and total",
  "Search",
  "Categories",
  "Favorites",
  "Coupons",
  "Delivery",
  "Checkout",
  "Order history",
];

/** `// +4` or a JSX comment at the end of a line is about that line. With `{` and `}` it's about all lines between. */
const MARK = /\s*(?:\/\/|\{\/\*) \+(\d+)(?: ([{}]))?(?: \*\/\})?$/;

export function codeOf(version: number, last: string): string {
  const lines: string[] = [];
  let left = 0;
  for (const line of last.split("\n")) {
    const mark = line.match(MARK);
    if (mark?.[2]) {
      if (Number(mark[1]) > version) left += mark[2] === "{" ? 1 : -1;
    } else if (left === 0 && Number(mark?.[1] ?? 0) <= version) lines.push(line.replace(MARK, ""));
  }
  return lines.join("\n").replace(/^\/\/.*\n/, "").replace(/VERSION = \d+/, `VERSION = ${version}`);
}
