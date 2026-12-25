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

const spreadOf = (values: number[]) => Math.max(...values) - Math.min(...values);

/** The columns whose texts share neither their start, their middle nor their end. */
export function raggedColumns(elements: Element[], areaOf: (element: Element) => Area): RaggedColumn[] {
  const found: RaggedColumn[] = [];
  const look = (children: Element[], isInGrid: boolean) => {
    const byCount = new Map<number, Element[][]>();
    for (const child of children) {
      if (child.type === "Overlay" && !child.props?.open) continue;
      const cells = cellsOf(child);
      if (!cells) look(childrenOf(child), isInGrid || child.props?.a11y?.role === "grid");
      else byCount.set(cells.length, [...(byCount.get(cells.length) ?? []), cells]);
    }
    for (const [columns, all] of byCount) {
      // Enough to see it, also in a list with thousands of rows.
      const rows = all.slice(0, 20);
      if (rows.length < MIN_ROWS) continue;
      for (let column = 1; column < columns; column++) {
        const areas = rows.map((cells) => areaOf(cells[column]!));
        const spread = spreadOf(areas.map(({ x }) => x));
        if (Math.min(spread, spreadOf(areas.map(({ x, width }) => x + width)), spreadOf(areas.map(({ x, width }) => x + width / 2))) <= TOLERANCE) continue;
        const text = String(childrenOf(rows[0]![column]!)[0]?.props?.value ?? "");
        found.push({ text, column: column + 1, spread: Math.round(spread), rows: rows.length, isGrid: isInGrid, area: areas[0]! });
        break;
      }
    }
  };
  look(elements, false);
  return found;
}
