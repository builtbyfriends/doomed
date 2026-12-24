// A map to drag and zoom. It can fit everything, or only what is selected.
import { feature, flag, type KeyEvent, list, number, Pad, Press, record, Stack, text, Text } from "doomed";
import { Labeled, Tool } from "../../components/parts";
import { drawMap, fit, SIGHTS, sightAt, VIEW, ZOOM } from "./sights";

const ALL = fit(SIGHTS.map(({ id }) => id), 50, 1);
const PANS: Record<string, [number, number]> = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] };
const camera = () => record({ x: number(ALL.x), y: number(ALL.y), zoom: number(ALL.zoom) });

export const SightMap = feature("studio-map", {
  state: { at: camera(), to: camera(), selected: { ...list(text()), first: ["gion", "kiyomizu"] }, grabX: number(0), grabY: number(0), moved: flag(false) },
  actions: {
    grab: { input: { x: number(), y: number() }, run: (s, { x, y }) => { s.grabX = x; s.grabY = y; s.moved = false; } },
    drag: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        if (!s.moved && Math.hypot(x - s.grabX, y - s.grabY) < 4) return;
        s.moved = true;
        s.at.x += x - s.grabX;
        s.at.y += y - s.grabY;
        s.to = { ...s.at };
        s.grabX = x;
        s.grabY = y;
      },
    },
    /** A press without a drag selects the sight there. */
    drop: {
      run: (s) => {
        const hit = s.moved ? undefined : sightAt(s.at, s.grabX, s.grabY);
        if (hit) s.selected = s.selected.includes(hit.id) ? s.selected.filter((id) => id !== hit.id) : [...s.selected, hit.id];
      },
    },
    pan: { input: { dx: number(), dy: number() }, run: (s, { dx, dy }) => { s.to.x += dx; s.to.y += dy; } },
    fitAll: { run: (s) => { s.to = { ...ALL }; } },
    fitSelected: { run: (s) => { if (s.selected.length) s.to = fit(s.selected, 88, 1.6); } },
    zoomBy: {
      input: { by: number() },
      run: (s, { by }) => {
        const zoom = Math.max(ZOOM.min, Math.min(ZOOM.max, s.to.zoom * by));
        const [midX, midY] = [VIEW.width / 2, VIEW.height / 2];
        s.to = { zoom, x: midX - ((midX - s.to.x) / s.to.zoom) * zoom, y: midY - ((midY - s.to.y) / s.to.zoom) * zoom };
      },
    },
    clear: { run: (s) => { s.selected = []; } },
  },
  timers: {
    glide: {
      every: (s) => (s.at.x !== s.to.x || s.at.y !== s.to.y || s.at.zoom !== s.to.zoom ? "frame" : null),
      run: (s) => {
        const near = Math.abs(s.at.x - s.to.x) + Math.abs(s.at.y - s.to.y) < 1 && Math.abs(s.at.zoom - s.to.zoom) < 0.002;
        if (near) s.at = { ...s.to };
        else for (const key of ["x", "y", "zoom"] as const) s.at[key] += (s.to[key] - s.at[key]) * 0.18;
      },
    },
  },
  checks: { "the zoom has limits": (s) => s.to.zoom >= ZOOM.min && s.to.zoom <= ZOOM.max },
  view: (s, a) => {
    const onKey = (e: KeyEvent) => {
      if (e.shift && (e.key === "1" || e.key === "!")) a.fitAll();
      else if (e.shift && (e.key === "2" || e.key === "@")) a.fitSelected();
      else if (e.key === "Escape" && s.selected.length) a.clear();
      else if (e.key === "+" || e.key === "=") a.zoomBy({ by: 1.25 });
      else if (e.key === "-") a.zoomBy({ by: 0.8 });
      else if (e.key === "0") a.fitAll();
      else if (PANS[e.key]) a.pan({ dx: PANS[e.key]![0], dy: PANS[e.key]![1] });
      else return;
      return true;
    };
    return (
      <Stack gap="xs">
        <Stack
          direction="row"
          align="center"
          start={<Labeled icon="map-trifold" weight="medium">{`Day 3 · ${SIGHTS.length} sights`}</Labeled>}
          end={
            <Stack direction="row" gap="xs">
              <Press id="map-fit" label="Fit all" compact variant="outline" onPress={() => a.fitAll()}><Labeled icon="corners-out">Fit all</Labeled></Press>
              <Press id="map-selection" label="Zoom to the selection" compact variant="outline" disabled={!s.selected.length} onPress={() => a.fitSelected()}>
                <Labeled icon="crosshair-simple">{s.selected.length ? `Selection ${s.selected.length}` : "Selection"}</Labeled>
              </Press>
            </Stack>
          }
        />
        <Pad
          id="sight-map"
          label="Sights map"
          framed
          {...VIEW}
          shapes={drawMap(s.at, s.selected)}
          onStart={({ x, y }) => a.grab({ x, y })}
          onMove={({ x, y }) => a.drag({ x, y })}
          onEnd={() => a.drop()}
          onKey={onKey}
        />
        <Stack
          direction="row"
          align="center"
          start={<Text size="xs" color="muted" role="status">{s.selected.length ? `${s.selected.length} selected · Esc clears` : "Click sights to select"}</Text>}
          end={
            <Stack direction="row" gap="xs" align="center">
              <Tool id="map-out" icon="magnifying-glass-minus" label="Zoom out of the map" onPress={() => a.zoomBy({ by: 0.8 })} />
              <Text size="xs" mono>{`${Math.round(s.at.zoom * 100)}%`}</Text>
              <Tool id="map-in" icon="magnifying-glass-plus" label="Zoom into the map" onPress={() => a.zoomBy({ by: 1.25 })} />
            </Stack>
          }
        />
      </Stack>
    );
  },
});
