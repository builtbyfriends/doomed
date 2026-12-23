// The page that Electron, Tauri and Electrobun show. It only renders the rows in view, as a real app would.
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { memo, useEffect, useMemo, useRef, useState } from "react";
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

/** For `bun bench:fps`: a heading of only sevens shows moving squares, and each seven doubles how many. */
const squareCount = (echo: string) => (/^7+$/.test(echo) ? 125 * 2 ** echo.length : 0);
const COLORS = ["#3b6bdc", "#ededea", "#a0a09a"];

function Squares({ count }: { count: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current!.getContext("2d")!;
    context.scale(devicePixelRatio, devicePixelRatio);
    let step = 0;
    let request = requestAnimationFrame(function draw() {
      step++;
      context.clearRect(0, 0, 852, 500);
      for (let i = 0; i < count; i++) {
        context.fillStyle = COLORS[i % 3]!;
        context.fillRect((i * 37 + step * (1 + (i % 5))) % 840, (i * 59 + step * (1 + (i % 3))) % 488, 12, 12);
      }
      request = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(request);
  }, [count]);
  return <canvas ref={canvas} width={852 * devicePixelRatio} height={500 * devicePixelRatio} style={{ width: 852, height: 500 }} />;
}

function Bench() {
  const [echo, setEcho] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const rows = useMemo(() => ROWS.filter(({ name }) => name.includes(query)), [query]);
  const virtualizer = useWindowVirtualizer({ count: rows.length, estimateSize: () => ROW_HEIGHT, overscan: 5, scrollMargin: LIST_TOP });
  const count = squareCount(echo);
  return (
    <>
      <h1>{echo || "Bench"}</h1>
      <div className="row">
        <input autoFocus spellCheck={false} placeholder="Echo" value={echo} onChange={(event) => setEcho(event.target.value)} />
        <input spellCheck={false} placeholder="Filter" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <p>{`${count || rows.length} ${count ? "squares" : "rows"}`}</p>
      {count > 0 && <Squares key={count} count={count} />}
      <div hidden={count > 0} style={{ position: "relative", height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map(({ index, start }) => {
          const row = rows[index]!;
          return <Item key={row.id} row={row} top={start - LIST_TOP} picked={row.id === picked} onPick={setPicked} />;
        })}
      </div>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Bench />);
