// Where the cards of a bento go. The window and the web page both use this, so that they show the same layout.

/** How much of a bento a card takes: `small` 1×1, `wide` 2×1, `tall` 1×2, `large` 2×2 (columns × rows), `full` the whole width. */
export type TileSize = "small" | "wide" | "tall" | "large" | "full";

export interface Cell {
  column: number;
  row: number;
  columns: number;
  rows: number;
}

export interface Packed {
  /** One for each card, in the order of the cards. */
  cells: Cell[];
  /** For each row, if it has the same height as the others. A row with only one card is as high as that card. */
  evenRows: boolean[];
}

export const BENTO_COLUMNS = 4;
export const BENTO_MIN_COLUMN = 240;

/** How many columns fit, but not more than `most`. */
export const columnsThatFit = (width: number, gap: number, narrowest: number, most = Infinity): number =>
  Math.max(1, Math.min(Math.max(1, Math.floor(most)), Math.floor((width + gap) / (narrowest + gap))));

const SPANS: Record<TileSize, [columns: number, rows: number]> = {
  small: [1, 1],
  wide: [2, 1],
  tall: [1, 2],
  large: [2, 2],
  full: [Infinity, 1],
};

/**
 * Puts each card in the first place where it fits, then makes cards larger until there are no gaps.
 * If a card that is already high would have to grow, some of the last small cards are placed after the others, so that they fill the end.
 * Of the ways to do that, the first one without a very wide card is used.
 */
export function packBento(sizes: readonly (TileSize | undefined)[], columns: number): Packed {
  const packed = pack(sizes, columns);
  if (!packed.stretchedHigh) return packed;
  const small = sizes.flatMap((size, index) => ((size ?? "small") === "small" ? [index] : []));
  let first: Packed | undefined;
  for (let count = 1; count <= Math.min(small.length, 2 * columns); count++) {
    const next = pack(sizes, columns, new Set(small.slice(-count)));
    if (next.stretchedHigh) continue;
    if (small.every((index) => next.cells[index]!.columns <= 2)) return next;
    first ??= next;
  }
  return first ?? packed;
}

function pack(sizes: readonly (TileSize | undefined)[], columns: number, last: ReadonlySet<number> = new Set()): Packed & { stretchedHigh: boolean } {
  const grid: (Cell | undefined)[][] = [];
  const at = (row: number, column: number) => (grid[row] ??= new Array<Cell | undefined>(columns).fill(undefined))[column];
  const occupy = (cell: Cell, owner: Cell | undefined) => {
    for (let r = cell.row; r < cell.row + cell.rows; r++) {
      for (let c = cell.column; c < cell.column + cell.columns; c++) {
        at(r, c);
        grid[r]![c] = owner;
      }
    }
  };
  const isFree = (row: number, column: number, width: number, rows: number): boolean => {
    if (column < 0 || column + width > columns) return false;
    for (let r = row; r < row + rows; r++) for (let c = column; c < column + width; c++) if (at(r, c)) return false;
    return true;
  };

  let firstOpen = 0;
  const put = (size: TileSize | undefined): Cell => {
    const [wanted, high] = SPANS[size ?? "small"];
    const width = Math.min(wanted, columns);
    const cell: Cell = { column: 0, row: firstOpen, columns: width, rows: width === columns ? 1 : high };
    while (!isFree(cell.row, cell.column, width, cell.rows)) {
      if (++cell.column + width > columns) {
        cell.column = 0;
        cell.row++;
      }
    }
    occupy(cell, cell);
    while (grid[firstOpen]?.every(Boolean)) firstOpen++;
    return cell;
  };
  const staged: (Cell | undefined)[] = [];
  for (let index = 0; index < sizes.length; index++) {
    staged.push(last.has(index) ? undefined : put(sizes[index]));
  }
  const cells: Cell[] = [];
  for (let index = 0; index < sizes.length; index++) {
    cells.push(staged[index] ?? put(sizes[index]));
  }

  const height = cells.reduce((most, { row, rows }) => Math.max(most, row + rows), 0);
  shareLastRow();
  const area = ({ columns: width, rows }: Cell) => width * rows;
  const areas = cells.map((cell) => (cell.rows > 1 ? area(cell) : Infinity));
  for (let row = 0; row < height; row++) {
    for (let start = 0; start < columns; start++) {
      if ((at(row, start)?.rows ?? 1) > 1) continue;
      let end = start;
      while (end < columns && (at(row, end)?.rows ?? 1) === 1) end++;
      widen(row, start, end);
      start = end;
    }
  }
  // What is still free is next to a card that is more than one row high.
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i]!;
      if (cell.row + cell.rows > height) continue;
      const rightCol = cell.column + cell.columns;
      if (isFree(cell.row, rightCol, 1, cell.rows)) {
        cell.columns++;
        occupy(cell, cell);
        changed = true;
      }
      const leftCol = cell.column - 1;
      if (isFree(cell.row, leftCol, 1, cell.rows)) {
        cell.column = leftCol;
        cell.columns++;
        occupy(cell, cell);
        changed = true;
      }
    }
  }

  /** Moves cards from the row above to the last one, so that no card there is much wider than the others. */
  function shareLastRow(): void {
    if (height < 2) return;
    const [above, end] = [grid[height - 2]!, grid[height - 1]!].map((row) => [...new Set(row)].filter((cell) => cell !== undefined)) as [Cell[], Cell[]];
    if (![...above, ...end].every((cell) => cell.columns === 1 && cell.rows === 1) || above.length < columns) return;
    while (above.length > end.length + 1) end.unshift(above.pop()!);
    for (const [row, inside] of [[height - 2, above], [height - 1, end]] as const) {
      grid[row]!.fill(undefined);
      inside.forEach((cell, column) => {
        cell.row = row;
        cell.column = column;
        occupy(cell, cell);
      });
    }
  }

  /** Shares the free room between `start` and `end` over the cards there, or gives it to the cards above. */
  function widen(row: number, start: number, end: number): void {
    const inside = [...new Set(grid[row]!.slice(start, end).filter((cell) => cell !== undefined))];
    let free = end - start - inside.reduce((sum, cell) => sum + cell.columns, 0);
    if (free === 0) return;
    if (inside.length === 0) {
      for (const above of new Set(row > 0 ? grid[row - 1]!.slice(start, end) : [])) {
        if (!above || above.column < start || above.column + above.columns > end) continue;
        above.rows++;
        occupy(above, above);
      }
      return;
    }
    for (; free > 0; free--) inside.reduce((least, cell) => (cell.columns < least.columns ? cell : least)).columns++;
    let column = start;
    for (const cell of inside) {
      cell.column = column;
      column += cell.columns;
      occupy(cell, cell);
    }
  }

  // A few orders leave a gap that no card can grow into. A flatter card next to it always solves that.
  for (let row = 0; row < height; row++) {
    const gap = grid[row]!.indexOf(undefined);
    if (gap < 0) continue;
    const beside = cells.findIndex((cell, index) => cell.row <= row && row < cell.row + cell.rows && SPANS[sizes[index] ?? "small"][1] > 1);
    return pack(sizes.map((size, index) => (index === beside ? "wide" : size)), columns, last);
  }

  const evenRows = Array.from({ length: height }, (_, row) => at(row, 0)?.columns !== columns);
  return { cells, evenRows, stretchedHigh: cells.some((cell, index) => area(cell) > areas[index]!) };
}
