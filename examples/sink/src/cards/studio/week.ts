// The week of the calendar card: where plans are, and how they're drawn.
import type { Drawing } from "doomed";

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];
export const LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
export const START = 8 * 60;
export const END = 18 * 60;
export const STEP = 15;
export const LENGTH = { min: 30, first: 60, max: 240 };
export const WIDTH = 630;
const PIXELS = 36 / 60;
export const HOURS = 44;
const COLUMN = (WIDTH - HOURS) / DAYS.length;
export const HEIGHT = (END - START) * PIXELS;

export interface Plan {
  id: string;
  title: string;
  day: number;
  start: number;
  end: number;
  color: number;
}

export const PLANS: Plan[] = [
  { id: "yoga", title: "Yoga", day: 0, start: 540, end: 600, color: 0x2f8f5b },
  { id: "sync", title: "Sync", day: 0, start: 570, end: 660, color: 0x3f72c9 },
  { id: "ramen", title: "Ramen", day: 1, start: 720, end: 780, color: 0xc06a1c },
  { id: "folio", title: "Folio review", day: 2, start: 600, end: 690, color: 0x9250b8 },
  { id: "dentist", title: "Dentist", day: 3, start: 555, end: 600, color: 0x1b8a94 },
  { id: "demo", title: "Demo day", day: 4, start: 630, end: 720, color: 0xc24a34 },
];

export const clock = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const dayAt = (x: number) => clamp(Math.floor((x - HOURS) / COLUMN), 0, DAYS.length - 1);
export const dayX = (day: number) => HOURS + day * COLUMN + 7;
export const timeAt = (y: number) => clamp(START + Math.round(y / PIXELS / STEP) * STEP, START, END);

/** Plans at the same time are next to each other. */
export function boxOf(plan: Plan, plans: readonly Plan[]) {
  const group = plans.filter((p) => p.day === plan.day && (p.id === plan.id || (p.start < plan.end && p.end > plan.start))).sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1));
  const width = (COLUMN - 6) / group.length;
  return { x: HOURS + plan.day * COLUMN + 3 + group.findIndex(({ id }) => id === plan.id) * width, y: (plan.start - START) * PIXELS + 1, width: width - 2, height: (plan.end - plan.start) * PIXELS - 2 };
}

/** The plan at a point, and whether its start or its end is there. */
export function planAt(plans: readonly Plan[], x: number, y: number): { plan: Plan; part: "start" | "end" | "all" } | undefined {
  for (const plan of plans.toReversed()) {
    const box = boxOf(plan, plans);
    if (x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height) continue;
    return { plan, part: y - box.y < 5 ? "start" : box.y + box.height - y < 5 ? "end" : "all" };
  }
  return undefined;
}

export function drawWeek(plans: readonly Plan[], picked: string, ghost: { day: number; start: number } | null): Drawing[] {
  const shapes: Drawing[] = [];
  for (let hour = 9; hour < 18; hour++) {
    const y = (hour * 60 - START) * PIXELS;
    shapes.push({ x: HOURS - 8, y: y - 8, text: `${hour}:00`, size: "xs", color: "muted", align: "end" }, { points: [HOURS, y, WIDTH, y], stroke: 1, color: "border" });
  }
  for (let day = 0; day < DAYS.length; day++) shapes.push({ points: [HOURS + day * COLUMN, 0, HOURS + day * COLUMN, HEIGHT], stroke: 1, color: "border" });
  if (ghost) {
    const box = { x: HOURS + ghost.day * COLUMN + 3, y: (ghost.start - START) * PIXELS + 1 };
    shapes.push({ box: true, ...box, width: COLUMN - 8, height: LENGTH.first * PIXELS - 2, radius: 6, color: "control", border: "borderStrong", alpha: 0.7 }, { x: box.x + 7, y: box.y + 3, text: clock(ghost.start), size: "xs", color: "muted" });
  }
  for (const plan of plans) {
    const box = boxOf(plan, plans);
    shapes.push(
      { box: true, x: box.x, y: box.y, width: box.width, height: box.height, radius: 6, color: "surface", shadow: plan.id === picked ? "md" : undefined },
      { box: true, x: box.x, y: box.y, width: box.width, height: box.height, radius: 6, color: plan.color, alpha: 0.16 },
      { box: true, x: box.x, y: box.y, width: 3, height: box.height, radius: 1.5, color: plan.color },
    );
    if (plan.id === picked) shapes.push({ points: [box.x + 1, box.y + 1, box.x + box.width - 1, box.y + 1, box.x + box.width - 1, box.y + box.height - 1, box.x + 1, box.y + box.height - 1, box.x + 1, box.y + 1], stroke: 1.5, color: plan.color });
    shapes.push({ x: box.x + 9, y: box.y + 3, text: plan.title.length * 7 > box.width - 8 ? `${plan.title.slice(0, Math.floor(box.width / 7) - 2)}…` : plan.title, size: "xs", bold: true, color: "text" });
    if (box.height > 36 && box.width > 82) shapes.push({ x: box.x + 9, y: box.y + 19, text: `${clock(plan.start)}–${clock(plan.end)}`, size: "xs", mono: true, color: "muted" });
  }
  return shapes;
}
