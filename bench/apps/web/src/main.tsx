// The page that Electron, Tauri and Electrobun show. It only renders the rows in view, as a real app would.
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { memo, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";

interface Row {
  id: number;
  name: string;
  detail: string;
  price: string;
}

const ROWS: Row[] = Array.from({ length: 5_000 }, (_, id) => ({
  id,
  name: `Item ${id}`,
  detail: `Category ${id % 12}, shelf ${(id * 7) % 90}`,
  price: `$${((id * 37) % 90) + 1}`,
}));
const ROW_HEIGHT = 44;
/** Where the list starts: the padding, heading, inputs and count above it. */
const LIST_TOP = 24 + 49 + 8 + 36 + 8 + 22 + 8;

const Item = memo(({ row, top, picked, onPick }: { row: Row; top: number; picked: boolean; onPick: (id: number) => void }) => (
  <div className="row item" style={{ transform: `translateY(${top}px)` }}>
    <span>{row.name}</span>
    <span className="muted">{row.detail}</span>
    <span>{row.price}</span>
    <button className={picked ? "selected" : ""} onClick={() => onPick(row.id)}>{`Pick ${row.id}`}</button>
  </div>
));

function Bench() {
  const [echo, setEcho] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const rows = useMemo(() => ROWS.filter(({ name }) => name.includes(query)), [query]);
  const virtualizer = useWindowVirtualizer({ count: rows.length, estimateSize: () => ROW_HEIGHT, overscan: 5, scrollMargin: LIST_TOP });
  return (
    <>
      <h1>{echo || "Bench"}</h1>
      <div className="row">
        <input autoFocus spellCheck={false} placeholder="Echo" value={echo} onChange={(event) => setEcho(event.target.value)} />
        <input spellCheck={false} placeholder="Filter" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <p>{`${rows.length} rows`}</p>
      <div style={{ position: "relative", height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map(({ index, start }) => {
          const row = rows[index]!;
          return <Item key={row.id} row={row} top={start - LIST_TOP} picked={row.id === picked} onPick={setPicked} />;
        })}
      </div>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Bench />);
