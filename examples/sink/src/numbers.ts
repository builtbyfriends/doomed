// Numbers as each place writes them.
export const formatNumber = (value: number, locale: string, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, options).format(value);
export const money = (value: number, locale: string, currency: string, digits?: number) => formatNumber(value, locale, { style: "currency", currency, maximumFractionDigits: digits });

/** What a place puts between thousands, and before the decimals. */
export function separators(locale: string): { group: string; decimal: string } {
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567.5);
  const of = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { group: of("group"), decimal: of("decimal") };
}
/** Whether a text can still become a number in this place. */
export function isPartial(text: string, locale: string): boolean {
  const { group, decimal } = separators(locale);
  const rest = [...text].filter((char) => !/\d/.test(char) && char !== group && !(/\s/.test(char) && !group.trim()));
  return rest.length === 0 || (rest.length === 1 && rest[0] === decimal);
}
export function parseNumber(text: string, locale: string): number | undefined {
  const { group, decimal } = separators(locale);
  const plain = text.replaceAll(group, "").replace(/\s/g, "").replace(decimal, ".");
  return /^(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : undefined;
}
