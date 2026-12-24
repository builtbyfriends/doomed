// The change that the app reviews.
import type { TreeFile } from "@doomed/code";

interface Change extends TreeFile {
  before: string;
  after: string;
}

const TOTAL = `import { round } from "./math";
import type { Item } from "./types";

/** Prices don't have tax in them. */
export interface Totals {
  items: number;
  tax: number;
  sum: number;
}

export function itemsTotal(items: Item[]): number {
  let sum = 0;
  for (const item of items) sum += item.price * item.count;
  return sum;
}

// What the customer pays.
export function total(items: Item[], coupon?: string): Totals {
  const rate = 0.1;
  const before = itemsTotal(items);
  const tax = before * rate;
  return { items: before, tax, sum: before + tax };
}
`;

export const CHANGES: Change[] = [
  {
    path: "src/cart/total.ts",
    status: "modified",
    before: TOTAL,
    after: TOTAL.replace("// What the customer pays.", "// What the customer pays, with tax.")
      .replace("rate = 0.1", "rate = 0.2")
      .replace("const before = itemsTotal(items);", 'let before = itemsTotal(items);\n  if (coupon === "TEN") before *= 0.9;')
      .replace("tax = before * rate", "tax = round(before * rate, 2)"),
  },
  {
    path: "src/cart/math.ts",
    status: "added",
    before: "",
    after: `/** Rounds to a number of decimals. */
export function round(value: number, decimals = 0): number {
  const scale = 10 ** decimals;
  return Math.round(value * scale) / scale;
}
`,
  },
  {
    path: "config/shop.json",
    status: "modified",
    before: `{\n  "currency": "USD",\n  "coupons": []\n}\n`,
    after: `{\n  "currency": "USD",\n  "coupons": ["TEN"]\n}\n`,
  },
  { path: "src/old/prices.ts", status: "deleted", before: "export const PRICES = { tea: 4, cup: 12 };\n", after: "" },
];

export const FILES: TreeFile[] = [...CHANGES.map(({ path, status }) => ({ path, status })), { path: "src/cart/types.ts" }, { path: "src/app.tsx" }, { path: "README.md" }];
