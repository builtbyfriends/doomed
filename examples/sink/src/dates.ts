// Dates as text, such as "2026-11-12", in the order, the words and the digits of each place.
const DAY = 86_400_000;
const known = new Map<string, Intl.DateTimeFormat>();
const formatter = (locale: string, options: Intl.DateTimeFormatOptions) => {
  const key = locale + JSON.stringify(options);
  let made = known.get(key);
  if (!made) known.set(key, (made = new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options })));
  return made;
};
const parts = (iso: string) => iso.split("-").map(Number) as [number, number, number];
export const timeOf = (iso: string) => { const [y, m, d] = parts(iso); return Date.UTC(y, m - 1, d); };
export const isoOf = (time: number) => formatter("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(time);
export const addDays = (iso: string, days: number) => isoOf(timeOf(iso) + days * DAY);
export const daysBetween = (from: string, to: string) => Math.round((timeOf(to) - timeOf(from)) / DAY);
export const startOfMonth = (iso: string) => `${iso.slice(0, 7)}-01`;
/** The first day of a month that is some months later. */
export const monthsLater = (iso: string, by: number) => { const [y, m] = parts(iso); return isoOf(Date.UTC(y, m - 1 + by, 1)); };
export const endOfMonth = (iso: string) => addDays(monthsLater(iso, 1), -1);
/** 0 is Sunday. */
export const weekday = (iso: string) => (((timeOf(iso) / DAY + 4) % 7) + 7) % 7;
export const startOfWeek = (iso: string, first: number) => addDays(iso, -((weekday(iso) - first + 7) % 7));

/** The day a week starts with: Sunday in the US, Saturday in Egypt, and Monday in most of Europe. */
export const firstDayOf = (locale: string) => (/-(US|JP|KR|IN|BR|IL)$/.test(locale) ? 0 : /-EG$/.test(locale) ? 6 : 1);
export const formatDate = (iso: string, locale: string, options: Intl.DateTimeFormatOptions) => formatter(locale, options).format(timeOf(iso));
export const formatRange = (from: string, to: string, locale: string, options: Intl.DateTimeFormatOptions) => formatter(locale, options).formatRange(timeOf(from), timeOf(to));
/** The names of the days, from the first day of the week. The 1st of November 2026 is a Sunday. */
export const dayNames = (locale: string, first: number, weekday: "narrow" | "long" = "narrow") => Array.from({ length: 7 }, (_, i) => formatDate(addDays("2026-11-01", (first + i) % 7), locale, { weekday }));
/** The weeks of a month, with the days of the months around it. */
export function monthGrid(month: string, first: number, six = false): string[] {
  const start = startOfWeek(startOfMonth(month), first);
  const days = daysBetween(start, endOfMonth(month)) + 1;
  return Array.from({ length: six ? 42 : Math.ceil(days / 7) * 7 }, (_, i) => addDays(start, i));
}

/** How a place writes a date, such as "DD.MM.YYYY". */
export const datePattern = (locale: string) =>
  formatter(locale, { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(timeOf("2026-11-22")).map(({ type, value }) => ({ year: "YYYY", month: "MM", day: "DD" })[type as "year"] ?? value).join("");
/** Reads a date that someone typed in the order of a place. Without a year, it's this year. */
export function parseDate(text: string, locale: string, today = "2026-11-02"): string | undefined {
  const numbers = text.match(/\d+/g);
  const order = datePattern(locale).match(/YYYY|MM|DD/g)!;
  if (!numbers || numbers.length < 2 || numbers.length > 3 || /[a-z]/i.test(text)) return;
  const names = numbers.length === 3 ? order : order.filter((name) => name !== "YYYY");
  const of = (name: string) => numbers[names.indexOf(name)];
  const year = of("YYYY") ?? today.slice(0, 4);
  if (year.length !== 4 && year.length !== 2) return;
  const iso = `${year.length === 2 ? `20${year}` : year}-${of("MM")!.padStart(2, "0")}-${of("DD")!.padStart(2, "0")}`;
  return /^\d{4}-\d\d-\d\d$/.test(iso) && isoOf(timeOf(iso)) === iso ? iso : undefined;
}

/** The time in another place, and how far it is from Greenwich. */
export function clockIn(zone: string, now: number, locale = "en-GB"): { time: string; offset: string } {
  if (!now) return { time: "--:--", offset: "" };
  const all = formatter(locale, { timeZone: zone, hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset" }).formatToParts(now);
  return { time: all.filter(({ type }) => type !== "timeZoneName").map(({ value }) => value).join("").trim(), offset: all.find(({ type }) => type === "timeZoneName")?.value ?? "" };
}
