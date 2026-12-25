// Finds rows of texts that should stand below each other as columns, but don't.
import type { Area } from "@doomed/window";
import type { Element } from "../feature";

const MIN_ROWS = 3;
const MIN_COLUMNS = 3;
const TOLERANCE = 2;

export interface RaggedColumn {
  /** The text at the top of the column. */
  text: string;
  /** Counted from 1. */
  column: number;
  /** How many pixels its starts are apart. */
  spread: number;
  rows: number;
  isGrid: boolean;
  area: Area;
}

const childrenOf = (element: Element): Element[] => (Array.isArray(element.props?.children) ? element.props.children : []);

/** The texts of a row, if that is all that it has. */
function cellsOf(row: Element): Element[] | undefined {
  let at = row;
  while (at.type !== "Text" && at.props?.direction !== "row") {
    const inside = childrenOf(at);
    if (inside.length !== 1) return undefined;
    at = inside[0]!;
  }
  const cells = childrenOf(at).map((cell) => {
    while (cell.type === "Stack" && childrenOf(cell).length === 1) cell = childrenOf(cell)[0]!;
    return cell;
  });
  return at.type !== "Text" && cells.length >= MIN_COLUMNS && cells.every(({ type }) => type === "Text") ? cells : undefined;
}

/** The columns whose texts share neither their start, their middle nor their end. */
export function raggedColumns(elements: Element[], areas: ReadonlyMap<Element, Area>): RaggedColumn[] {
  const found: RaggedColumn[] = [];
  const look = (children: Element[], isInGrid: boolean) => {
    const byCount = new Map<number, Element[][]>();
    for (let i = 0; i < children.length; i++) {
      const child = children[i]!;
      if (child.type === "Overlay" && !child.props?.open) continue;
      const cells = cellsOf(child);
      if (!cells) {
        look(childrenOf(child), isInGrid || child.props?.a11y?.role === "grid");
      } else {
        let group = byCount.get(cells.length);
        if (!group) {
          group = [];
          byCount.set(cells.length, group);
        }
        if (group.length < 20) group.push(cells);
      }
    }
    for (const [columns, rows] of byCount) {
      // Enough to see it, also in a list with thousands of rows.
      if (rows.length < MIN_ROWS) continue;
      for (let column = 1; column < columns; column++) {
        let minStart = Infinity;
        let maxStart = -Infinity;
        let minEnd = Infinity;
        let maxEnd = -Infinity;
        let minMid = Infinity;
        let maxMid = -Infinity;
        let firstArea: Area | undefined;
        let missing = false;
        for (let r = 0; r < rows.length; r++) {
          const area = areas.get(rows[r]![column]!);
          if (!area) {
            missing = true;
            break;
          }
          if (r === 0) firstArea = area;
          const start = area.x;
          const end = area.x + area.width;
          const mid = area.x + area.width / 2;
          if (start < minStart) minStart = start;
          if (start > maxStart) maxStart = start;
          if (end < minEnd) minEnd = end;
          if (end > maxEnd) maxEnd = end;
          if (mid < minMid) minMid = mid;
          if (mid > maxMid) maxMid = mid;
        }
        if (missing || !firstArea) continue;
        const spread = maxStart - minStart;
        const endSpread = maxEnd - minEnd;
        const midSpread = maxMid - minMid;
        if (Math.min(spread, endSpread, midSpread) <= TOLERANCE) continue;
        const text = String(childrenOf(rows[0]![column]!)[0]?.props?.value ?? "");
        found.push({ text, column: column + 1, spread: Math.round(spread), rows: rows.length, isGrid: isInGrid, area: firstArea });
        break;
      }
    }
  };
  look(elements, false);
  return found;
}
