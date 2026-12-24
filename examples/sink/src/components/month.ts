// A month as shapes. Where a day is, is the same for drawing and for the pointer.
import type { CanvasColor, Drawing } from "doomed";
import { dayNames, formatDate, monthGrid } from "../dates";

export interface MonthPlace { month: string; locale: string; first: number; x: number; y: number; cell: number; row: number; six?: boolean; rtl?: boolean }
export interface DayLook { fill?: CanvasColor; round?: boolean; color?: CanvasColor; bold?: boolean; ring?: boolean }

export function monthShapes({ month, locale, first, x, y, cell, row, six, rtl }: MonthPlace, look: (iso: string, outside: boolean) => DayLook | undefined): Drawing[] {
  const left = (column: number) => x + (rtl ? 6 - column : column) * cell;
  return [
    ...dayNames(locale, first).map((name, i): Drawing => ({ x: left(i) + cell / 2, y, text: name, size: "xs", align: "center", color: "muted" })),
    ...monthGrid(month, first, six).flatMap((iso, i): Drawing[] => {
      const outside = iso.slice(0, 7) !== month.slice(0, 7);
      const day = look(iso, outside);
      if (!day) return [];
      const [px, py] = [left(i % 7), y + 20 + Math.floor(i / 7) * row];
      const size = Math.min(cell, row) - 2;
      return [
        ...(day.fill && !day.round ? [{ box: true as const, x: px, y: py + 1, width: cell + 0.5, height: row - 2, color: day.fill }] : []),
        ...(day.round && day.fill ? [{ box: true as const, x: px + (cell - size) / 2, y: py + (row - size) / 2, width: size, height: size, radius: size / 2, color: day.fill }] : []),
        ...(day.ring ? [{ box: true as const, x: px + (cell - size) / 2, y: py + (row - size) / 2, width: size, height: size, radius: size / 2, border: "accent" as const, borderWidth: 1.5, color: "surfaceHigh" as const, alpha: 0.6 }] : []),
        { x: px + cell / 2, y: py + row / 2 - 9, text: formatDate(iso, locale, { day: "numeric" }).replace(/\D+$/u, (end) => (/\p{N}/u.test(end) ? end : "")), size: "xs", align: "center", bold: day.bold, color: day.color ?? (outside ? "borderStrong" : "text") },
      ];
    }),
  ];
}
export function dayAt({ month, first, x, y, cell, row, six }: MonthPlace, px: number, py: number): string | undefined {
  const [column, line] = [Math.floor((px - x) / cell), Math.floor((py - y - 20) / row)];
  if (column < 0 || column > 6 || line < 0) return;
  const iso = monthGrid(month, first, six)[line * 7 + column];
  return iso?.slice(0, 7) === month.slice(0, 7) ? iso : undefined;
}
