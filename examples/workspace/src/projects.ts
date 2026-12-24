export const PROJECTS = [
  { id: "runtime", name: "Runtime" },
  { id: "components", name: "Components" },
  { id: "docs", name: "Docs" },
] as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-06-12" as people say it. */
export function shortDate(date: string): string {
  const [, month, day] = date.split("-").map(Number);
  return `${MONTHS[month! - 1]} ${day}`;
}

export const capital = (word: string): string => word.slice(0, 1).toUpperCase() + word.slice(1);
