// A map to drag and zoom. It can fit everything, or only what is selected.
import { feature, flag, IconButton, list, number, Pad, Press, record, revealView, Stack, Surface, text, Text, wheelView, zoomView, type KeyEvent } from "doomed";
import { Labeled } from "../../components/parts";
import { drawMap, fit, SIGHTS, VIEW, ZOOM } from "./sights";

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
    drop: { input: { sight: text() }, run: (s, { sight }) => { if (sight && !s.moved) toggle(s, sight); } },
    toggle: { input: { sight: text() }, run: (s, { sight }) => toggle(s, sight) },
    /** A sight that gets the focus from a key comes into sight. */
    reveal: { input: { sight: text() }, run: (s, { sight }) => { const { x, y } = SIGHTS.find(({ id }) => id === sight)!; s.to = revealView(s.to, { x: x - 16, y: y - 16, width: 32, height: 48 }, VIEW, 48); } },
    wheel: { input: { x: number(), y: number(), dx: number(), dy: number(), zoom: number() }, run: (s, event) => { s.at = wheelView(s.at, event, ZOOM); s.to = { ...s.at }; } },
    pan: { input: { dx: number(), dy: number() }, run: (s, { dx, dy }) => { s.to.x += dx; s.to.y += dy; } },
    fitAll: { run: (s) => { s.to = { ...ALL }; } },
    fitSelected: { run: (s) => { if (s.selected.length) s.to = fit(s.selected, 88, 1.6); } },
    zoomBy: {
      input: { by: number() },
      run: (s, { by }) => { s.to = zoomView(s.to, by, { x: VIEW.width / 2, y: VIEW.height / 2 }, ZOOM); },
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
      <Surface color="surface" radius="md" padding="none">
        <Surface border="none" padding="sm">
          <Stack
            direction="row"
            align="center"
            start={<Labeled icon="map-trifold-fill" tint="accent" weight="medium">{`Day 3 · ${SIGHTS.length} sights`}</Labeled>}
            end={
              <Stack direction="row" gap="xs">
                <Press id="map-fit" label="Fit all" compact variant="outline" onPress={() => a.fitAll()}><Labeled icon="corners-out">Fit all</Labeled></Press>
                <Press id="map-selection" label="Zoom to the selection" compact variant="outline" disabled={!s.selected.length} onPress={() => a.fitSelected()}>
                  <Labeled icon="crosshair-simple">{s.selected.length ? `Selection ${s.selected.length}` : "Selection"}</Labeled>
                </Press>
              </Stack>
            }
          />
        </Surface>
        <Pad
          id="sight-map"
          label="Sights map"
          {...VIEW}
          shapes={drawMap(s.at, s.selected)}
          parts={SIGHTS.map(({ id, name, kind, x, y }) => ({ id, label: `${name}, ${kind}`, x: s.at.x + x * s.at.zoom - 14, y: s.at.y + y * s.at.zoom - 14, width: 28, height: 28, radius: "full", a11y: { checked: s.selected.includes(id) } }))}
          partKeys="tab"
          tabStop
          onPartFocus={(sight, from) => { if (from === "key") a.reveal({ sight }); }}
          onPartPress={(sight) => a.toggle({ sight })}
          onWheel={(event) => a.wheel(event)}
          onStart={({ x, y }) => a.grab({ x, y })}
          onMove={({ x, y }) => a.drag({ x, y })}
          onEnd={({ part }) => a.drop({ sight: part ?? "" })}
          onKey={onKey}
        />
        <Surface border="none" padding="sm">
          <Stack
            direction="row"
            align="center"
            start={<Text size="xs" color="muted" role="status">{s.selected.length ? `${s.selected.length} selected · Esc clears` : "Click sights to select"}</Text>}
            end={
              <Stack direction="row" gap="xs" align="center">
                <IconButton id="map-out" icon="magnifying-glass-minus" label="Zoom out of the map" onPress={() => a.zoomBy({ by: 0.8 })} />
                <Text size="xs" mono>{`${Math.round(s.at.zoom * 100)}%`}</Text>
                <IconButton id="map-in" icon="magnifying-glass-plus" label="Zoom into the map" onPress={() => a.zoomBy({ by: 1.25 })} />
              </Stack>
            }
          />
        </Surface>
      </Surface>
    );
  },
});

function toggle(s: { selected: string[] }, sight: string): void {
  s.selected = s.selected.includes(sight) ? s.selected.filter((id) => id !== sight) : [...s.selected, sight];
}
